import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdminStore } from './lib/admin-store.js';
import { ElectionAggregator } from './lib/aggregator.js';
import { NationalElectionEngine } from './lib/national-election.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'docs');
const DATA_OUT_DIR = path.join(PUBLIC_DIR, 'data');
const PORT = Number(process.env.PORT) || 3888;
const STARTED_AT = Date.now();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
};

const adminStore = new AdminStore();
await adminStore.init();

const aggregator = new ElectionAggregator(adminStore);
const sseClients = new Set();

function broadcastEvent(event, payload) {
  if (!payload) return;
  const chunk = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(chunk);
    } catch {
      sseClients.delete(res);
    }
  }
}

const nationalEngine = new NationalElectionEngine(adminStore, (snap) => {
  broadcastEvent('national', snap);
});
nationalEngine.rebuild();

adminStore.subscribe((cfg) => {
  broadcastEvent('config', cfg);
  aggregator.applyPollingConfig();
});

aggregator.subscribe((event, payload) => {
  broadcastEvent(event, payload);
});
aggregator.start();

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

async function publishStaticSnapshots() {
  if (!aggregator.snapshot || !aggregator.councilorSnapshot) {
    await aggregator.refreshAll();
  }
  const mayors = aggregator.snapshot;
  const councilors = aggregator.councilorSnapshot;
  const national = nationalEngine.getSnapshot();
  const config = adminStore.getPublicConfig();

  await fs.mkdir(DATA_OUT_DIR, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(DATA_OUT_DIR, 'snapshot.json'), JSON.stringify(mayors, null, 2), 'utf8'),
    fs.writeFile(
      path.join(DATA_OUT_DIR, 'councilors.json'),
      JSON.stringify(councilors, null, 2),
      'utf8'
    ),
    fs.writeFile(
      path.join(DATA_OUT_DIR, 'national.json'),
      JSON.stringify(national, null, 2),
      'utf8'
    ),
    fs.writeFile(
      path.join(DATA_OUT_DIR, 'public-config.json'),
      JSON.stringify(config, null, 2),
      'utf8'
    ),
  ]);

  return {
    publishedAt: Date.now(),
    mayorCities: mayors?.cities?.length || 0,
    councilorDistricts: (councilors?.cities || []).reduce((a, c) => a + c.districtCount, 0),
    nationalDistricts: national?.legislative?.districtCount || 0,
  };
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

  // Public Config & National Election APIs
  if (pathname === '/api/config' && req.method === 'GET') {
    sendJson(res, 200, {
      ...adminStore.getPublicConfig(),
      simulator: nationalEngine.getSimulatorStatus(),
    });
    return;
  }

  if (pathname === '/api/national' && req.method === 'GET') {
    sendJson(res, 200, nationalEngine.getSnapshot());
    return;
  }

  // 2026 Local Election APIs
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
      nationalUpdatedAt: nationalEngine.getSnapshot()?.updatedAt || null,
      sseClients: sseClients.size,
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

    sseClients.add(res);
    const sendInit = (event, payload) => {
      if (payload) res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    sendInit('config', {
      ...adminStore.getPublicConfig(),
      simulator: nationalEngine.getSimulatorStatus(),
    });
    sendInit('update', aggregator.snapshot);
    sendInit('councilors', aggregator.councilorSnapshot);
    sendInit('national', nationalEngine.getSnapshot());

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
    return;
  }

  // Admin Login
  if (pathname === '/api/admin/login' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (!adminStore.verifyPassword(body.password)) {
        sendJson(res, 401, { error: '密碼錯誤' });
        return;
      }
      const token = adminStore.createSession();
      adminStore.logAudit('login', '管理員登入成功');
      await adminStore.save();
      sendJson(res, 200, { token, expiresInHours: 24 });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  // Protected Admin Routes
  if (pathname.startsWith('/api/admin/')) {
    if (!adminStore.verifyToken(req)) {
      sendJson(res, 401, { error: '未授權或登入已逾時' });
      return;
    }

    try {
      if (pathname === '/api/admin/state' && req.method === 'GET') {
        sendJson(res, 200, {
          state: adminStore.getSafeState(),
          metrics: {
            sseClients: sseClients.size,
            uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
            memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
            simulator: nationalEngine.getSimulatorStatus(),
            health: Object.values(aggregator.health),
            councilorHealth: Object.values(aggregator.councilorHealth),
          },
        });
        return;
      }

      if (pathname === '/api/admin/settings' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const safe = await adminStore.updateSettings(body);
        nationalEngine.rebuild();
        sendJson(res, 200, { state: safe });
        return;
      }

      if (pathname === '/api/admin/password' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const result = await adminStore.updatePassword(body.currentPassword, body.newPassword);
        if (!result.ok) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/admin/sources' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const sources = await adminStore.updateSources(body.sources);
        aggregator.rebuildSnapshot(false);
        aggregator.rebuildCouncilorSnapshot();
        nationalEngine.rebuild();
        sendJson(res, 200, { sources });
        return;
      }

      if (pathname === '/api/admin/sources/test' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const targetUrl = String(body.url || '').trim();
        if (!/^https?:\/\//i.test(targetUrl)) {
          sendJson(res, 400, { error: 'URL 必須為 http:// 或 https://' });
          return;
        }
        const t0 = Date.now();
        try {
          const resp = await fetch(targetUrl, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              'Cache-Control': 'no-cache',
            },
            signal: AbortSignal.timeout(7000),
          });
          const text = await resp.text();
          sendJson(res, 200, {
            ok: resp.ok,
            status: resp.status,
            latencyMs: Date.now() - t0,
            acao: resp.headers.get('access-control-allow-origin'),
            contentType: resp.headers.get('content-type'),
            bytes: text.length,
            sample: text.slice(0, 600),
          });
        } catch (err) {
          sendJson(res, 200, {
            ok: false,
            status: 0,
            latencyMs: Date.now() - t0,
            error: err.message,
          });
        }
        return;
      }

      if (pathname === '/api/admin/overrides' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const overrides = await adminStore.updateOverrides(body);
        aggregator.rebuildSnapshot(false);
        aggregator.rebuildCouncilorSnapshot();
        nationalEngine.rebuild();
        sendJson(res, 200, { overrides });
        return;
      }

      if (pathname === '/api/admin/roster' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const roster = await adminStore.updateRoster(body);
        nationalEngine.rebuild();
        sendJson(res, 200, { roster });
        return;
      }

      if (pathname === '/api/admin/simulator' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const action = String(body.action || 'step');
        let simStatus;
        if (action === 'start') {
          await adminStore.updateSettings({ electionStatus: 'simulation', activeProfile: 'national-next' });
          simStatus = nationalEngine.start(body.speed);
        } else if (action === 'pause') {
          simStatus = nationalEngine.pause();
        } else if (action === 'finish') {
          await adminStore.updateSettings({ electionStatus: 'simulation', activeProfile: 'national-next' });
          simStatus = nationalEngine.finish();
        } else if (action === 'reset') {
          await adminStore.updateSettings({ electionStatus: 'countdown' });
          simStatus = nationalEngine.reset();
        } else {
          await adminStore.updateSettings({ electionStatus: 'simulation', activeProfile: 'national-next' });
          simStatus = nationalEngine.step();
        }
        adminStore.logAudit('simulator', `模擬器操作：${action} (${simStatus.progressPct}%)`);
        await adminStore.save();
        sendJson(res, 200, {
          simulator: simStatus,
          national: nationalEngine.getSnapshot(),
        });
        return;
      }

      if (pathname === '/api/admin/publish-static' && req.method === 'POST') {
        const result = await publishStaticSnapshots();
        adminStore.logAudit(
          'publish-static',
          `匯出靜態快照 (${result.mayorCities}縣市 / ${result.councilorDistricts}議員區 / ${result.nationalDistricts}立委區)`
        );
        await adminStore.save();
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { error: 'Unknown admin endpoint' });
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
    return;
  }

  await serveStatic(pathname, res);
});

server.listen(PORT, () => {
  console.log(`2026+2028 即時開票整合系統（含管理員後台）已啟動: http://localhost:${PORT}`);
  console.log(`管理員後台: http://localhost:${PORT}/admin.html`);
});
