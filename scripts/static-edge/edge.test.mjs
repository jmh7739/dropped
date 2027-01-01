import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = readFileSync(new URL('./edge.mjs', import.meta.url), 'utf8')
  .replace('import app from "./index.js";', '')
  .replace('export default {', 'globalThis.edge = {');

function fixture() {
  const entries = new Map();
  let renders = 0;
  const app = { fetch: async () => {
    renders++;
    return new Response('<html>fresh price</html>', { headers: { 'Content-Type': 'text/html' } });
  } };
  const caches = { default: {
    match: async (request) => entries.get(request.url)?.clone(),
    put: async (request, response) => { entries.set(request.url, response.clone()); },
  } };
  const context = { app, caches, crypto: webcrypto, Response, Request, Headers, URL,
    URLSearchParams, TextEncoder, console };
  runInNewContext(source, context);
  const env = { ASSETS: { fetch: async () => new Response('<html>old price</html>') } };
  const jobs = [];
  const ctx = { waitUntil: promise => jobs.push(promise) };
  return { edge: context.edge, env, ctx, jobs, get renders() { return renders; } };
}

test('retail listing refreshes the stored page and keeps preview noindex', async () => {
  const f = fixture();
  const request = new Request('https://preview.workers.dev/store-deals?brand=lotte');
  const first = await f.edge.fetch(request, f.env, f.ctx);
  assert.equal(first.headers.get('X-Dropped-Refreshing'), '1');
  assert.equal(first.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.match(await first.text(), /old price/);
  await Promise.all(f.jobs);
  assert.equal(f.renders, 1);
  const second = await f.edge.fetch(request, f.env, f.ctx);
  assert.equal(second.headers.get('X-Dropped-Live'), '1');
  assert.equal(second.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.match(await second.text(), /fresh price/);
  assert.equal(f.renders, 1);
});

test('Supabase-heavy homepage and editorial pages remain stored', async () => {
  const f = fixture();
  const home = await f.edge.fetch(new Request('https://preview.workers.dev/'), f.env, f.ctx);
  assert.equal(home.headers.get('X-Dropped-Refreshing'), null);
  const about = await f.edge.fetch(new Request('https://preview.workers.dev/about'), f.env, f.ctx);
  assert.equal(about.headers.get('X-Dropped-Static'), '1');
  assert.equal(about.headers.get('X-Dropped-Refreshing'), null);
  await Promise.all(f.jobs);
});

test('retail details and calendar also refresh', async () => {
  for (const path of ['/store-deals/sample', '/store-deals/calendar']) {
    const f = fixture();
    const response = await f.edge.fetch(new Request(`https://preview.workers.dev${path}`), f.env, f.ctx);
    assert.equal(response.headers.get('X-Dropped-Refreshing'), '1', path);
    await Promise.all(f.jobs);
  }
});

test('known price page without a readable record answers 503 with Retry-After', async () => {
  const source = readFileSync(new URL('./edge.mjs', import.meta.url), 'utf8')
    .replace('import app from "./index.js";', '')
    .replace('export default {', 'globalThis.edge = {');
  const app = { fetch: async (req) => new Response(new URL(req.url).pathname === '/price/5'
    ? '<html><div data-price-unavailable="1">지연</div></html>' : '<html>ok</html>', { headers: { 'Content-Type': 'text/html' } }) };
  const context = { app, caches: { default: { match: async () => undefined, put: async () => {} } }, crypto: webcrypto, Response, Request, Headers, URL, URLSearchParams, TextEncoder, console };
  runInNewContext(source, context);
  const env = { ASSETS: { fetch: async () => new Response('missing', { status: 404 }) } };
  const ctx = { waitUntil: () => {} };
  const res = await context.edge.fetch(new Request('https://dropped.kr/price/5'), env, ctx);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Retry-After'), '3600');
  const ok = await context.edge.fetch(new Request('https://dropped.kr/price/6'), env, ctx);
  assert.equal(ok.status, 200);
});

test('a page without a stored copy renders live once and is then served from the edge cache', async () => {
  const f = fixture();
  f.env.ASSETS.fetch = async () => new Response('missing', { status: 404 });
  const request = new Request('https://dropped.kr/?q=%EC%83%9D%EC%88%98');
  const first = await f.edge.fetch(request, f.env, f.ctx);
  assert.equal(first.status, 200);
  assert.match(first.headers.get('Cache-Control'), /max-age=300/);
  await Promise.all(f.jobs);
  const second = await f.edge.fetch(request, f.env, f.ctx);
  assert.match(await second.text(), /fresh price/);
  assert.equal(f.renders, 1, 'the second view must not render (and read the database) again');
});

async function storedPath(path) {
  const digest = new Uint8Array(await webcrypto.subtle.digest('SHA-1', new TextEncoder().encode(path)));
  return `/__static/${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}.html`;
}

function onlyBareStored(f, bare) {
  f.env.ASSETS.fetch = async (url) => (new URL(url).pathname === bare
    ? new Response('<html>stored home</html>')
    : new Response('missing', { status: 404 }));
}

test('crawlers on unstored filter addresses get the stored bare page without a database render', async () => {
  const f = fixture();
  onlyBareStored(f, await storedPath('/'));
  const request = new Request('https://dropped.kr/?hx=1&tt=2&sec=price', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
  const response = await f.edge.fetch(request, f.env, f.ctx);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Dropped-Fallback'), '1');
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, follow');
  assert.match(await response.text(), /stored home/);
  assert.equal(f.renders, 0);
});

test('people on unstored filter addresses still get the live page', async () => {
  const f = fixture();
  onlyBareStored(f, await storedPath('/'));
  const request = new Request('https://dropped.kr/?hx=1', { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/131 Safari/537.36' } });
  const response = await f.edge.fetch(request, f.env, f.ctx);
  assert.match(await response.text(), /fresh price/);
  assert.equal(f.renders, 1);
});

test('tracking tags are ignored when looking for the stored page', async () => {
  const f = fixture();
  onlyBareStored(f, await storedPath('/'));
  const request = new Request('https://dropped.kr/?utm_source=x&fbclid=abc', { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/131' } });
  const response = await f.edge.fetch(request, f.env, f.ctx);
  assert.equal(response.headers.get('X-Dropped-Static'), '1');
  assert.match(await response.text(), /stored home/);
  assert.equal(f.renders, 0);
});

test('a page cached by one build is not reused after the next deploy', async () => {
  for (const url of ['https://dropped.kr/store-deals', 'https://dropped.kr/?q=water']) {
    const f = fixture();
    if (url.includes('?q=')) f.env.ASSETS.fetch = async () => new Response('missing', { status: 404 });
    f.env.BUILD_ID = 'one';
    await f.edge.fetch(new Request(url), f.env, f.ctx);
    await Promise.all(f.jobs);
    await f.edge.fetch(new Request(url), f.env, f.ctx);
    assert.equal(f.renders, 1, url);
    f.env.BUILD_ID = 'two';
    await f.edge.fetch(new Request(url), f.env, f.ctx);
    await Promise.all(f.jobs);
    assert.equal(f.renders, 2, url);
  }
});
