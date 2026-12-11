import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { reply } from './reply.mjs';

const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.gz': 'application/gzip', '.txt': 'text/plain; charset=utf-8',
};

export async function serveStatic(req, res, pathname, distDir) {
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
