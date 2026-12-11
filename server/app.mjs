import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeWithDeepSeek } from './deepseek/analyze.mjs';

const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.gz': 'application/gzip', '.txt': 'text/plain; charset=utf-8',
};

function reply(res, status, body) {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}

function readMessage(req) {
  return new Promise((resolveBody, reject) => {
    let bytes = 0;
    const chunks = [];
    const clean = () => {
      req.off('data', data); req.off('end', end); req.off('aborted', aborted); req.off('error', aborted);
    };
    const fail = (status) => { clean(); req.resume(); reject(Object.assign(new Error(), { status })); };
    const data = (chunk) => {
      bytes += chunk.length;
      if (bytes > 40 * 1024) fail(413);
      else chunks.push(chunk);
    };
    const aborted = () => fail(400);
    const end = () => {
      clean();
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
            || typeof body.message !== 'string' || !body.message.trim()) return reject(Object.assign(new Error(), { status: 400 }));
        if (body.message.length > 8000) return reject(Object.assign(new Error(), { status: 413 }));
        resolveBody(body.message);
      } catch { reject(Object.assign(new Error(), { status: 400 })); }
    };
    req.on('data', data); req.on('end', end); req.on('aborted', aborted); req.on('error', aborted);
  });
}

async function serveStatic(req, res, pathname, distDir) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return reply(res, 400, { error: 'Invalid path.' }); }
  if (decoded.split(/[\\/]/).some((part) => part.startsWith('.'))) return reply(res, 403, { error: 'Path unavailable.' });
  const root = await realpath(distDir);
  let target = resolve(root, `.${decoded}`);
  const inside = (path) => !relative(root, path).startsWith(`..${sep}`) && relative(root, path) !== '..';
  if (!inside(target)) return reply(res, 403, { error: 'Path unavailable.' });
  try {
    if (!(await stat(target)).isFile()) throw new Error();
  } catch {
    if (extname(decoded)) return reply(res, 404, { error: 'File unavailable.' });
    target = resolve(root, 'index.html');
  }
  target = await realpath(target);
  if (!inside(target)) return reply(res, 403, { error: 'Path unavailable.' });
  const data = await readFile(target);
  res.writeHead(200, { 'Content-Type': contentTypes[extname(target)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': extname(target) === '.html' ? 'no-store' : 'public, max-age=3600' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function createAppServer({
  apiKey = '', providerFetch = fetch, providerTimeoutMs = 20_000, now = Date.now,
  distDir = fileURLToPath(new URL('../dist', import.meta.url)), devMiddleware,
} = {}) {
  let active = false;
  let windowStart = now();
  let requests = 0;
  const server = createServer(async (req, res) => {
    try {
      const host = `127.0.0.1:${server.address().port}`;
      if (req.headers.host !== host || (req.headers.origin !== undefined && req.headers.origin !== `http://${host}`)
          || (req.headers['sec-fetch-site'] !== undefined && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))) {
        return reply(res, 403, { error: 'Use the local ScamLens page.' });
      }
      let url;
      try { url = new URL(req.url, `http://${host}`); } catch { return reply(res, 400, { error: 'Invalid request.' }); }
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname !== '/api/analyze' || url.search) return reply(res, 404, { error: 'Endpoint unavailable.' });
        if (req.method !== 'POST') return reply(res, 405, { error: 'Use POST for analysis.' });
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(res, 415, { error: 'Send a JSON message.' });
        const message = await readMessage(req);
        if (!apiKey.trim()) return reply(res, 503, { error: 'Cloud analysis is not configured. Local checks are available.' });
        if (active) return reply(res, 429, { error: 'Another cloud check is running. Try again shortly.' });
        const time = now();
        if (time - windowStart >= 60_000) { windowStart = time; requests = 0; }
        if (requests >= 10) return reply(res, 429, { error: 'Cloud check limit reached. Try again in a minute.' });
        requests++;
        active = true;
        const controller = new AbortController();
        let timedOut = false;
        const disconnect = () => { if (!res.writableEnded) controller.abort(); };
        req.once('aborted', disconnect);
        res.once('close', disconnect);
        const timer = setTimeout(() => { timedOut = true; controller.abort(); }, providerTimeoutMs);
        const aborted = new Promise((_, reject) => {
          controller.signal.addEventListener('abort', () => reject(new Error('Analysis stopped.')), { once: true });
        });
        try {
          const result = await Promise.race([
            analyzeWithDeepSeek(message, { apiKey, providerFetch, signal: controller.signal }), aborted,
          ]);
          reply(res, 200, result);
        } catch {
          reply(res, timedOut ? 504 : 502, { error: timedOut ? 'Cloud analysis timed out. Local checks are available.' : 'Cloud analysis could not finish. Local checks are available.' });
        } finally {
          clearTimeout(timer);
          req.off('aborted', disconnect); res.off('close', disconnect);
          controller.abort();
          active = false;
        }
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, { error: 'Method unavailable.' });
      if (devMiddleware) return devMiddleware(req, res);
      await serveStatic(req, res, url.pathname, distDir);
    } catch (error) {
      reply(res, error?.status ?? 500, { error: error?.status === 413 ? 'Cloud checks support up to 8,000 characters and a 40 KiB request.' : 'The request could not be completed. Local checks are available.' });
    }
  });
  server.prependListener('upgrade', (req, socket) => {
    const host = `127.0.0.1:${server.address().port}`;
    if (req.headers.host !== host || req.headers.origin !== `http://${host}`) socket.destroy();
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}
