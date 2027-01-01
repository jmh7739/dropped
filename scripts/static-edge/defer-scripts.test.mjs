import test from "node:test";
import assert from "node:assert/strict";
import { deferScripts } from "./defer-scripts.mjs";

const page = '<html><head><link rel="stylesheet" href="/_next/a.css"/><link rel="modulepreload" href="/_next/x.js" crossorigin=""/><script src="/_next/f.js" type="module" async=""></script><script src="https://ads.example/a.js" async=""></script></head><body><h1>글</h1><script>push("</script>'.replace('push("', 'push(1)') + '<script type="module" src="/_next/i.js" id="_R_" async=""></script></body></html>';

test("framework scripts move behind the first paint and everything else stays", () => {
  const out = deferScripts(page);
  assert.ok(!out.includes('<script src="/_next/f.js"') && !out.includes('rel="modulepreload" href'));
  for (const kept of ['<link rel="stylesheet" href="/_next/a.css"/>', "https://ads.example/a.js", "push(1)", "<h1>글</h1>"]) assert.ok(out.includes(kept), kept);
  assert.match(out, /\[\["\/_next\/x\.js"\],\[\["\/_next\/f\.js",""\],\["\/_next\/i\.js","_R_"\]\]\]/);
  assert.equal(deferScripts(out), out, "running twice changes nothing");
});

test("a page without framework scripts is left alone", () => {
  assert.equal(deferScripts("<html><body>x</body></html>"), "<html><body>x</body></html>");
});
