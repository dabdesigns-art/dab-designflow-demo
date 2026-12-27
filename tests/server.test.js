import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createPreviewServer, settings } from '../server.js';
import { contactMarkup } from '../apps/web/lead-pages.js';

const hostname = 'synthetic-r4.onrender.com';
const render = { RENDER: 'true', RENDER_EXTERNAL_HOSTNAME: hostname, NODE_ENV: 'production', PORT: '12345' };

async function fixture(t, env) {
  const server = createPreviewServer(settings(env));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  return (path, method = 'GET', host = env.RENDER_EXTERNAL_HOSTNAME || '127.0.0.1:' + port) =>
    new Promise((resolve, reject) => {
      request({ hostname: '127.0.0.1', port, path, method, headers: { host } }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject).end();
    });
}

test('local and Render settings require explicit host and valid port', () => {
  assert.deepEqual(settings(render), { hosted: true, hostname, port: 12345, bind: '0.0.0.0' });
  assert.equal(settings({ ...render, PORT: undefined }).port, 10000);
  assert.equal(settings({}).port, 4175);
  assert.equal(settings({ PORT: '4100' }).bind, '127.0.0.1');
  for (const PORT of ['0', '65536', '22x', '-1', '']) assert.throws(() => settings({ PORT }));
  assert.throws(() => settings({ NODE_ENV: 'production' }));
  for (const name of [undefined, 'other.test', 'invalid.onrender.com.example.test']) {
    assert.throws(() => settings({ ...render, RENDER_EXTERNAL_HOSTNAME: name }));
  }
});

test('local launcher isolates the loopback origin', async t => {
  const get = await fixture(t, {});
  assert.equal((await get('/designflow')).code, 200);
  assert.equal((await get('/healthz', 'GET', hostname)).code, 403);
});

test('Render health probe, landing, contact, headers and restricted access', async t => {
  const get = await fixture(t, render);
  const root = await get('/');
  assert.equal(root.code, 302);
  assert.equal(root.headers.location, '/designflow');
  const health = await get('/healthz');
  assert.equal(health.code, 200);
  assert.equal(health.body.toString(), 'ok\n');
  const head = await get('/healthz', 'HEAD');
  assert.equal(head.code, 200);
  assert.equal(head.body.length, 0);
  for (const path of ['/designflow', '/contact?service=interiors']) {
    const res = await get(path);
    assert.equal(res.code, 200);
    assert.match(res.body.toString(), /Synthetic demo/);
    assert.match(res.headers['content-security-policy'], /connect-src 'none'.*frame-ancestors 'none'.*form-action 'none'/);
    assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(res.headers['set-cookie'], undefined);
  }
  assert.equal((await get('/healthz', 'GET', 'other.onrender.com')).code, 403);
  assert.equal((await get('/contact', 'POST')).code, 405);
  for (const path of ['/server.js', '/README.md', '/.env', '/.git/config', '/package.json', '/api', '/public-files.txt']) {
    assert.equal((await get(path)).code, 404);
  }
});

test('all manifest files match HTTP bytes and local module, font and page references resolve', async t => {
  const get = await fixture(t, render);
  const repo = new URL('../', import.meta.url);
  const manifest = await readFile(new URL('public-files.txt', repo), 'utf8');
  const paths = new Set(manifest.trim().split(/\r?\n/).map(name => '/' + name));
  for (const path of paths) {
    const res = await get(path);
    assert.equal(res.code, 200, path);
    assert.deepEqual(res.body, await readFile(new URL(path.slice(1), repo)), path);
    if (path.endsWith('.ttf')) continue;
    const text = res.body.toString();
    const links = path.endsWith('.js') ? /(?:\bfrom\s+|\bimport(?:\s+|\s*\(\s*))['"]([^'"]+)['"]/g
      : path.endsWith('.css') ? /url\(["']?([^"')]+)/g : /(?:src|href)="(\/[^"]+)"/g;
    for (const [, link] of text.matchAll(links)) {
      const url = new URL(link, 'https://' + hostname + path);
      assert.equal(url.host, hostname);
      assert.ok(paths.has(url.pathname) || url.pathname === '/designflow', path + ' -> ' + link);
    }
  }
});

test('competition contact page is confined to synthetic enquiries', () => {
  const page = contactMarkup(new URLSearchParams('service=interiors'));
  assert.match(page, /value="interiors" selected/);
  assert.match(page, /Record demo enquiry/);
  assert.doesNotMatch(page, /mailto:|https?:|Send enquiry/);
});
