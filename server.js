// Synthetic competition demo. Every HTTP resource is public and read-only.
import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const types = { js: 'text/javascript', css: 'text/css', ttf: 'font/ttf', html: 'text/html' };
const files = new Map();
const manifest = await readFile(new URL('./public-files.txt', import.meta.url), 'utf8');
for (const name of manifest.trim().split(/\r?\n/)) {
  const valid = /^(?:apps\/web\/(?:index\.html|[a-z-]+\.(?:js|css)|assets\/fonts\/(?:Montserrat|CormorantGaramond)-Variable\.ttf)|src\/estimation\/[a-z-]+\.js)$/;
  const path = '/' + name;
  if (!valid.test(name) || files.has(path)) throw Error('Invalid public manifest');
  const file = new URL(name, import.meta.url);
  if (await realpath(file) !== fileURLToPath(file)) throw Error('Invalid asset location');
  files.set(path, { type: types[name.split('.').pop()], bytes: await readFile(file) });
}
if (!files.has('/apps/web/index.html') || !files.has('/apps/web/main.js')) throw Error('Incomplete demo');

export function settings(env) {
  const hosted = env.RENDER === 'true';
  const hostname = hosted ? env.RENDER_EXTERNAL_HOSTNAME : '127.0.0.1';
  if (hosted && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com$/.test(hostname)) {
    throw Error('Expected the assigned Render hostname');
  }
  if (!hosted && env.NODE_ENV === 'production') throw Error('Public mode requires Render settings');
  const port = env.PORT ?? (hosted ? '10000' : '4175');
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Invalid port');
  return { hostname, port: Number(port), bind: hosted ? '0.0.0.0' : '127.0.0.1', hosted };
}

export function createPreviewServer(config = settings(process.env)) {
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
    const host = req.headers.host?.toLowerCase();
    const { hosted, hostname, port } = config;
    const permitted = hosted
      ? [hostname, hostname + ':443', hostname + ':' + port]
      : ['127.0.0.1:' + req.socket.localPort];
    if (!permitted.includes(host)) return res.writeHead(403).end();
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    const path = req.url.split('?')[0];
    if (path === '/healthz') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok\n');
    if (path === '/') return res.writeHead(302, { Location: '/designflow' }).end();
    if (path === '/favicon.ico') return res.writeHead(204).end();
    const asset = files.get(['/designflow', '/contact'].includes(path) ? '/apps/web/index.html' : path);
    if (!asset) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.bytes.length });
    res.end(req.method === 'HEAD' ? undefined : asset.bytes);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = settings(process.env);
  createPreviewServer(config).listen(config.port, config.bind, () => {
    const origin = config.hosted ? 'https://' + config.hostname : 'http://127.0.0.1:' + config.port;
    console.log('DAB DesignFlow synthetic demo ' + origin + '/designflow');
  });
}
