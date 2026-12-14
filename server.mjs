import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankingsFeed, sourceConfig } from './pto-import.mjs';

const root = fileURLToPath(new URL('./public', import.meta.url)).replace(/[\\/]$/, '');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const port = Number(process.env.PORT || 4173);
let ptoCache;
let ptoFetch;

async function servePtoRankings(response) {
  try {
    if (!ptoCache || Date.now() >= ptoCache.until) {
      ptoFetch ??= sourceConfig().then(sources => rankingsFeed(sources)).then(feed => {
        ptoCache = { feed, until: Date.now() + 30000 };
      }).finally(() => { ptoFetch = undefined; });
      await ptoFetch;
    }
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(ptoCache.feed));
  } catch (error) {
    response.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ error: error.message === 'fetch failed' ? 'The server could not reach PTO Rankings.' : error.message }));
  }
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/pto-rankings' && request.method === 'GET') {
      await servePtoRankings(response);
      return;
    }
    const route = { '/': '/index.html', '/owner-console': '/owner-console.html' };
    const pathname = route[url.pathname] ?? url.pathname;
    const path = resolve(root, '.' + decodeURIComponent(pathname));
    if (!path.startsWith(root + sep) || !types[extname(path)]) {
      response.writeHead(404).end();
      return;
    }
    const file = await readFile(path);
    response.writeHead(200, {
      'Content-Type': types[extname(path)],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(pathname === '/owner-console.html' ? { 'X-Robots-Tag': 'noindex, nofollow' } : {})
    }).end(request.method === 'HEAD' ? undefined : file);
  } catch {
    response.writeHead(404).end('Page unavailable');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Triathlon Fantasy is running at http://127.0.0.1:${port}`);
});
