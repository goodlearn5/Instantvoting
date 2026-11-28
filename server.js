import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ElectionAggregator } from './lib/aggregator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'docs');
const PORT = Number(process.env.PORT) || 3888;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const aggregator = new ElectionAggregator();
aggregator.start();

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, safePath);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const content = await fs.readFile(resolved);
    const ext = path.extname(resolved);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not Found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (pathname === '/api/votes' && req.method === 'GET') {
    if (!aggregator.snapshot) {
      await aggregator.pollFast();
    }
    sendJson(res, 200, aggregator.snapshot);
    return;
  }

  if (pathname.startsWith('/api/votes/') && req.method === 'GET') {
    const cityId = decodeURIComponent(pathname.slice('/api/votes/'.length));
    if (!aggregator.snapshot) {
      await aggregator.pollFast();
    }
    const detail = aggregator.getCityDetail(cityId);
    if (!detail) {
      sendJson(res, 404, { error: 'City not found' });
      return;
    }
    sendJson(res, 200, detail);
    return;
  }

  if (pathname === '/api/councilors' && req.method === 'GET') {
    if (!aggregator.councilorSnapshot) {
      await aggregator.pollCouncilors();
    }
    sendJson(res, 200, aggregator.councilorSnapshot);
    return;
  }

  if (pathname.startsWith('/api/councilors/') && req.method === 'GET') {
    const cityId = decodeURIComponent(pathname.slice('/api/councilors/'.length));
    if (!aggregator.councilorSnapshot) {
      await aggregator.pollCouncilors();
    }
    const detail = aggregator.getCouncilorCity(cityId);
    if (!detail) {
      sendJson(res, 404, { error: 'City not found' });
      return;
    }
    sendJson(res, 200, detail);
    return;
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      updatedAt: aggregator.snapshot?.updatedAt || null,
      councilorUpdatedAt: aggregator.councilorSnapshot?.updatedAt || null,
      sources: Object.values(aggregator.health),
      councilorSources: Object.values(aggregator.councilorHealth),
    });
    return;
  }

  if (pathname === '/api/refresh' && req.method === 'POST') {
    const result = await aggregator.refreshAll();
    sendJson(res, 200, result.mayors);
    return;
  }

  if (pathname === '/api/stream' && req.method === 'GET') {
    res.writeHead(200, {
      ...CORS_HEADERS,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const pushEvent = (event, payload) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    if (aggregator.snapshot) {
      pushEvent('update', aggregator.snapshot);
    }
    if (aggregator.councilorSnapshot) {
      pushEvent('councilors', aggregator.councilorSnapshot);
    }

    const unsubscribe = aggregator.subscribe(pushEvent);
    const heartbeat = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
    return;
  }

  await serveStatic(pathname, res);
});

server.listen(PORT, () => {
  console.log(`2026 即時開票整合系統已啟動: http://localhost:${PORT}`);
});
