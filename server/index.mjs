import { createAppServer } from './app.mjs';

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
const dev = process.argv.includes('--dev');
let vite;
const server = createAppServer({
  apiKey: process.env.DEEPSEEK_API_KEY ?? '',
  devMiddleware: dev ? (req, res) => vite.middlewares(req, res) : undefined,
});
if (dev) {
  const { createServer } = await import('vite');
  vite = await createServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
}
server.on('error', () => {
  console.error('ScamLens could not start. Check that PORT is available.');
  process.exitCode = 1;
  void vite?.close();
});
server.listen(port, '127.0.0.1', () => console.log(`ScamLens: http://127.0.0.1:${port}/`));
for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => {
  server.close();
  server.closeAllConnections();
  void vite?.close();
});
