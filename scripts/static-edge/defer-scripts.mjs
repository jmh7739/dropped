// Lets the first screen paint before the page's JavaScript downloads.
// The framework emits async module scripts and modulepreload links in <head>; on a phone they
// share the connection with the stylesheet and push the first paint back by 1-2 seconds.
// The same files are requested right after the first frame instead (or on the first touch/key,
// or after 2.5 s when the tab is in the background and draws no frame).
// Usage: node defer-scripts.mjs <dir with stored .html files>
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1];

export function deferScripts(html) {
  if (html.includes("data-deferred-scripts")) return html;
  const preloads = new Set(), scripts = [];
  let crossOrigin = false;
  let out = html.replace(/<link\b[^>]*\brel="modulepreload"[^>]*>/gi, (tag) => {
    const href = attr(tag, "href");
    if (!href?.startsWith("/_next/")) return tag;
    preloads.add(href);
    return "";
  });
  out = out.replace(/<script\b([^>]*)><\/script>/gi, (tag) => {
    const src = attr(tag, "src");
    if (!src?.startsWith("/_next/") || attr(tag, "type") !== "module" || !/\sasync\b/i.test(tag)) return tag;
    if (/\scrossorigin\b/i.test(tag)) crossOrigin = true;
    scripts.push([src, attr(tag, "id") ?? ""]);
    return "";
  });
  if (!scripts.length) return html;
  const list = JSON.stringify([[...preloads].filter((p) => !scripts.some(([s]) => s === p)), scripts]).replace(/</g, "\\u003c");
  const loader = `<script data-deferred-scripts>(function(l,c,n){function g(){if(n++)return;var h=document.head;`
    + `l[0].forEach(function(u){var e=document.createElement("link");e.rel="modulepreload";if(c)e.crossOrigin="";e.href=u;h.appendChild(e)});`
    + `l[1].forEach(function(s){var e=document.createElement("script");e.type="module";e.async=true;if(c)e.crossOrigin="";if(s[1])e.id=s[1];e.src=s[0];h.appendChild(e)})}`
    + `requestAnimationFrame(function(){setTimeout(g,0)});setTimeout(g,2500);["pointerdown","keydown"].forEach(function(t){addEventListener(t,g,{once:true,passive:true})})`
    + `})(${list},${crossOrigin},0)</script>`;
  const at = out.lastIndexOf("</body>");
  return at < 0 ? html : out.slice(0, at) + loader + out.slice(at);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dir = process.argv[2];
  let changed = 0, total = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".html")) continue;
    total += 1;
    const file = path.join(dir, name), html = fs.readFileSync(file, "utf8"), next = deferScripts(html);
    if (next !== html) { fs.writeFileSync(file, next); changed += 1; }
  }
  console.log(JSON.stringify({ deferredScripts: changed, pages: total }));
  if (total && !changed) console.warn("::warning::no page had framework scripts to defer; check the markup");
}
