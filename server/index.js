import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';

import * as infoHandler from '../api/info.js';
import * as stateHandler from '../api/state.js';
import * as actionHandler from '../api/action.js';
import * as streamHandler from '../api/stream.js';
import { createCoordinator, setCoordinator, resetCoordinator } from './coordinator.js';
import { getLanIp } from './network.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const EXTENSION_DIR = path.join(ROOT_DIR, 'extension');

function loadLocalEnv() {
  const envLocal = path.join(ROOT_DIR, '.env.local');
  if (fs.existsSync(envLocal) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envLocal);
    } catch {
      // ignore if already loaded or unreadable
    }
  }
}

function toWebRequest(req, res, actualPort, lanIp) {
  const host = req.headers.host || `${lanIp}:${actualPort}`;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const fullUrl = `${proto}://${host}${req.originalUrl || req.url}`;

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      headers.set(k, v.join(', '));
    } else {
      headers.set(k, String(v));
    }
  }

  const init = {
    method: req.method,
    headers,
    signal: controller.signal
  };

  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    init.body = Readable.toWeb(req);
    init.duplex = 'half';
  }

  return new Request(fullUrl, init);
}

async function sendWebResponse(webRes, res) {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });

  if (!webRes.body) {
    res.end();
    return;
  }

  const reader = webRes.body.getReader();
  let aborted = false;
  res.on('close', () => {
    aborted = true;
    reader.cancel().catch(() => {});
  });

  try {
    while (!aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        res.write(Buffer.from(value));
      }
    }
  } catch {
    // stream closed
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

function mountWebHandler(app, routePath, handlerModule, getPortAndIp) {
  app.all(routePath, async (req, res) => {
    const fn = handlerModule[req.method];
    if (typeof fn !== 'function') {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }
    const { port, lanIp } = getPortAndIp();
    const webReq = toWebRequest(req, res, port, lanIp);
    const webRes = await fn(webReq);
    await sendWebResponse(webRes, res);
  });
}

export async function createGameServer(options = {}) {
  if (options.loadEnv !== false) {
    loadLocalEnv();
  }

  const port = options.port ?? Number(process.env.PORT || 3456);
  const host = options.host ?? '0.0.0.0';
  const lanIp = options.lanIp || getLanIp();

  const coordinator = options.coordinator || createCoordinator({
    useStore: options.useStore ?? true
  });
  setCoordinator(coordinator);

  const app = express();
  let actualPort = port;

  app.use(express.static(PUBLIC_DIR));

  app.get('/', (req, res) => {
    res.redirect('/play');
  });

  app.get('/play', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'play.html'));
  });

  app.get('/monitor', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'monitor.html'));
  });

  const getPortAndIp = () => ({ port: actualPort, lanIp });
  mountWebHandler(app, '/api/info', infoHandler, getPortAndIp);
  mountWebHandler(app, '/api/state', stateHandler, getPortAndIp);
  mountWebHandler(app, '/api/action', actionHandler, getPortAndIp);
  mountWebHandler(app, '/api/stream', streamHandler, getPortAndIp);

  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve();
    });
  });

  const localBaseUrl = `http://${lanIp}:${actualPort}`;
  await coordinator.getStateSnapshot({ baseUrl: localBaseUrl });

  async function close() {
    coordinator.destroy();
    resetCoordinator();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    app,
    server,
    coordinator,
    room: coordinator.room,
    port: actualPort,
    lanIp,
    extensionDir: EXTENSION_DIR,
    getJoinInfo: () => coordinator.getJoinInfo(localBaseUrl),
    close
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  createGameServer()
    .then(async (srv) => {
      const shutdown = async () => {
        await srv.close();
        process.exit(0);
      };
      process.once('SIGINT', () => void shutdown());
      process.once('SIGTERM', () => void shutdown());

      const info = await srv.getJoinInfo();
      console.log('');
      console.log('======================================================');
      console.log('  🎬  GACI AVI — TikTok Açık Arttırma Sunucusu Hazır! ');
      console.log('======================================================');
      console.log(`  Oda Kodu          : ${info.roomCode}`);
      console.log(`  Mod               : ${info.mode}`);
      console.log(`  Yerel Link        : ${info.joinUrl}`);
      console.log(`  Yedek Monitör     : http://localhost:${srv.port}/monitor`);
      console.log(`  Chrome Eklentisi  : ${srv.extensionDir}`);
      console.log('======================================================');
      console.log('');
    })
    .catch((err) => {
      console.error('Sunucu başlatılamadı:', err);
      process.exit(1);
    });
}
