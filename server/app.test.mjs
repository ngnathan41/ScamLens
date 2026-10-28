import { afterEach, describe, expect, it, vi } from 'vitest';
import { request } from 'node:http';
import { mkdtemp, writeFile, mkdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from './app.mjs';

const analysis = { warnings: [{ category: 'credentials', quote: 'password', occurrence: 0, explanation: 'This asks for your password.' }], nextAction: 'protect_credentials' };
const providerResponse = () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(analysis) }] }] });
const servers = [];
const folders = [];
async function start(options = {}) {
  const server = createAppServer({ apiKey: 'fake-unit-key', providerFetch: async () => providerResponse(), ...options });
  servers.push(server);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (message = 'Send password', headers = {}) => fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify({ message }) });
  return { server, base, post };
}
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); })));
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});

describe('local analysis HTTP boundary', () => {
  it('completes normal POST without treating its body-end as disconnection', async () => {
    let signal;
    const { post } = await start({ providerFetch: async (_, options) => {
      signal = options.signal;
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(signal.aborted).toBe(false);
      return providerResponse();
    } });
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await response.json()).warnings[0].matchedText).toBe('password');
  });
  it('never calls provider without a configured key', async () => {
    const providerFetch = vi.fn();
    const { post } = await start({ apiKey: '', providerFetch });
    expect((await post()).status).toBe(503);
    expect(providerFetch).not.toHaveBeenCalled();
  });
  it('rejects bad Host and foreign or null Origin without billing', async () => {
    const providerFetch = vi.fn();
    const { post, base } = await start({ providerFetch });
    // Native fetch may replace Host; use HTTP directly to exercise the actual wire header.
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = request(`${base}/api/analyze`, { method: 'POST', headers: { Host: 'attacker.example', 'Content-Type': 'application/json' } }, (res) => {
        res.resume(); resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end(JSON.stringify({ message: 'password' }));
    });
    expect(badHostStatus).toBe(403);
    expect((await post('password', { Origin: 'https://attacker.example' })).status).toBe(403);
    expect((await post('password', { Origin: 'null' })).status).toBe(403);
    expect(providerFetch).not.toHaveBeenCalled();
  });
  it('protects development middleware from cross-origin and same-site other-port scripts', async () => {
    const middleware = vi.fn((_, res) => res.end('dev'));
    const { base } = await start({ devMiddleware: middleware });
    expect((await fetch(`${base}/@vite/client`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    expect((await fetch(`${base}/@vite/client`, { headers: { 'Sec-Fetch-Site': 'same-site' } })).status).toBe(403);
    expect((await fetch(`${base}/@vite/client`, { headers: { Origin: 'https://attacker.example' } })).status).toBe(403);
    expect(middleware).not.toHaveBeenCalled();
  });
  it('rejects wrong method, media type, malformed JSON and unsupported fields', async () => {
    const { base, post } = await start();
    expect((await fetch(`${base}/api/analyze`)).status).toBe(405);
    expect((await post('password', { 'Content-Type': 'text/plain' })).status).toBe(415);
    for (const body of ['not json', '{"message":" "}', '{"message":3}', '{"message":"password","url":"other"}']) {
      expect((await fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status).toBe(400);
    }
    expect((await fetch(`${base}/api/other`)).status).toBe(404);
    expect((await fetch(`${base}/api/analyze?other=1`)).status).toBe(404);
  });
  it('rejects overlong text and oversized bodies before provider traffic', async () => {
    const providerFetch = vi.fn();
    const { post, base } = await start({ providerFetch });
    expect((await post('a'.repeat(8001))).status).toBe(413);
    expect((await fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(41 * 1024) })).status).toBe(413);
    expect(providerFetch).not.toHaveBeenCalled();
  });
  it('does not expose provider errors, keys or input content', async () => {
    const { post } = await start({ providerFetch: async () => { throw new Error('fake-unit-key Send password provider internals'); } });
    const response = await post();
    expect(response.status).toBe(502);
    const body = await response.text();
    expect(body).not.toContain('fake-unit-key');
    expect(body).not.toContain('Send password');
    expect(body).not.toContain('internals');
  });
  it('times out even when a provider hangs and releases concurrency', async () => {
    let signal;
    const providerFetch = vi.fn(async (_, options) => {
      signal = options.signal;
      if (providerFetch.mock.calls.length === 1) return new Promise(() => {});
      return providerResponse();
    });
    const { post } = await start({ providerFetch, providerTimeoutMs: 20 });
    expect((await post()).status).toBe(504);
    expect(signal.aborted).toBe(true);
    expect((await post()).status).toBe(200);
  });
  it('times out during provider response-body read', async () => {
    let signal;
    const { post } = await start({ providerTimeoutMs: 20, providerFetch: async (_, options) => {
      signal = options.signal;
      return new Response(new ReadableStream({ start() {} }));
    } });
    expect((await post()).status).toBe(504);
    expect(signal.aborted).toBe(true);
  });
  it('aborts upstream on real client disconnect and allows retry', async () => {
    let firstSignal;
    let entered;
    const ready = new Promise((resolve) => { entered = resolve; });
    const providerFetch = vi.fn(async (_, options) => {
      if (providerFetch.mock.calls.length === 1) { firstSignal = options.signal; entered(); return new Promise(() => {}); }
      return providerResponse();
    });
    const { base, post } = await start({ providerFetch });
    const req = request(`${base}/api/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    req.on('error', () => {});
    req.end(JSON.stringify({ message: 'Send password' }));
    await ready;
    req.destroy();
    await vi.waitFor(() => expect(firstSignal.aborted).toBe(true));
    expect((await post()).status).toBe(200);
  });
  it('blocks concurrent calls, then allows a completed check', async () => {
    let release;
    let entered;
    const ready = new Promise((resolve) => { entered = resolve; });
    const { post } = await start({ providerFetch: async () => { entered(); return new Promise((resolve) => { release = () => resolve(providerResponse()); }); } });
    const pending = post(); await ready;
    expect((await post()).status).toBe(429);
    release(); expect((await pending).status).toBe(200);
  });
  it('limits accepted calls to ten per fixed minute', async () => {
    let time = 0;
    const { post } = await start({ now: () => time });
    for (let index = 0; index < 10; index++) expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(429);
    time = 60_000;
    expect((await post()).status).toBe(200);
  });
  it('serves SPA and OCR assets only from dist, rejecting dotfiles and symlink escape', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'scamlens-http-')); folders.push(folder);
    const distDir = join(folder, 'dist'); await mkdir(join(distDir, 'ocr'), { recursive: true });
    await writeFile(join(distDir, 'index.html'), '<main>ScamLens</main>');
    await writeFile(join(distDir, 'ocr', 'engine.wasm'), 'wasm');
    await writeFile(join(folder, 'secret'), 'private');
    await symlink(join(folder, 'secret'), join(distDir, 'escape.txt'));
    const { base } = await start({ distDir });
    expect(await (await fetch(`${base}/some-route`)).text()).toContain('ScamLens');
    const wasm = await fetch(`${base}/ocr/engine.wasm`);
    expect(wasm.headers.get('content-type')).toBe('application/wasm');
    expect(await wasm.text()).toBe('wasm');
    expect((await fetch(`${base}/.env`)).status).toBe(403);
    expect((await fetch(`${base}/%2e%2e%2fsecret`)).status).toBe(403);
    expect((await fetch(`${base}/escape.txt`)).status).toBe(403);
    expect((await fetch(`${base}/missing.js`)).status).toBe(404);
  });
});
