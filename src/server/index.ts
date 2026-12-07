import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createApp } from './app.js';
import { loadEnv } from './core/env.js';
import { createServices } from './core/services.js';
import { bus } from './core/events.js';
import { logger } from './core/logging.js';
import crypto from 'node:crypto';

const env = loadEnv();
const services = createServices(env);
const app = createApp(services);
const server = http.createServer(app);

const wss = new WebSocketServer({ noServer: true });
const clients = new Set<WebSocket>();

const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const token = url.searchParams.get('token') ?? '';
  if (sha(token) !== sha(services.env.authToken)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    } catch {
      socket.destroy();
      return;
    }
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; pcmBase64?: string; muted?: boolean; text?: string };
        if (msg.type === 'audio' && msg.pcmBase64) services.voice.sendAudio(msg.pcmBase64);
        else if (msg.type === 'bargeIn') services.voice.bargeIn();
        else if (msg.type === 'mute') services.voice.setMuted(Boolean(msg.muted));
        else if (msg.type === 'voiceText' && msg.text) services.voice.sendText(msg.text);
        else if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      } catch {
        /* ignore malformed client frames */
      }
    });
    ws.send(JSON.stringify({ type: 'hello', payload: { version: services.env.appVersion, serverTime: new Date().toISOString() } }));
    ws.send(JSON.stringify({ type: 'voice.status', payload: services.voice.status() }));
  });
});

bus.subscribe((event) => {
  const data = JSON.stringify(event);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
});

/* ------------------------------------------------------------------ */
/* Knowledge intelligence: monitoring, restart recovery, queue draining */
/* ------------------------------------------------------------------ */

// Work that was running when the process died is retried, not lost.
const requeuedKnowledgeWork = services.db.requeueRunning();
if (requeuedKnowledgeWork > 0) logger.info('requeued interrupted knowledge work', { count: requeuedKnowledgeWork });
services.watcher.start();

// Drain the persistent queue on a timer. Each pass is bounded so the server stays responsive;
// a model failure leaves the item pending (up to three attempts) and is logged as a failure.
const intelligenceTimer = setInterval(() => {
  if (!services.intelligence.enabled()) return;
  void services.intelligence.processQueue(2).catch((err) => logger.warn('intelligence pass failed', { error: (err as Error).message }));
}, 15_000);

// Reminder scheduler: real timers persisted in SQLite, fired through the event bus.
const reminderTimer = setInterval(() => {
  const due = services.db.dueReminders(new Date().toISOString());
  for (const r of due) {
    services.db.markReminderFired(r.id);
    services.db.audit({ actor: 'system', action: 'REMINDER_FIRED', target: r.id, decision: 'ALLOW', detail: r.text });
    bus.publish({ type: 'task.event', payload: { taskId: `reminder_${r.id}`, phase: 'REMINDER', message: r.text, at: new Date().toISOString() } });
    logger.info('reminder fired', { id: r.id });
  }
}, 15_000);

const envFile = services.env.envFile;
if (envFile && envFile.applied.length > 0) {
  logger.info('environment file applied', { file: envFile.path, keys: envFile.applied.sort() });
} else if (envFile && envFile.ignored.length > 0) {
  logger.info('environment file keys ignored (already set in the environment)', { keys: envFile.ignored.sort() });
}
const rawToken = services.env.authTokenOrigin === 'environment' ? services.env.authToken : '';
if (rawToken && rawToken.length < 16) {
  logger.warn('JARVIS_AUTH_TOKEN ignored: 16+ characters required; the generated token in data/token.txt is in use');
}
const rawVaultKey = services.env.vaultKeyOrigin === 'environment' ? 'configured' : '';
if (rawVaultKey && rawVaultKey.length < 32) {
  logger.warn('JARVIS_VAULT_KEY ignored: 32+ characters required; data/vault.key is in use');
}

const recovered = services.orchestrator.recoverOnStartup();
const reconciled = services.knowledge.reconcileMissing();

server.listen(env.port, env.host, () => {
  logger.info('J.A.R.V.I.S. 5.0 backend listening', {
    url: `http://localhost:${env.port}`,
    platform: process.platform,
    dataDir: env.dataDir,
    allowedRoots: env.allowedRoots,
    webDist: env.webDist,
    recoveredInterruptedTasks: recovered,
    reconciledMissingNotes: reconciled.removed
  });
  // The owner token is printed once at boot so the browser client can pair.
  process.stdout.write(`\n  J.A.R.V.I.S. owner token: ${env.authToken}\n  Open the app and paste this token to pair this browser.\n\n`);
});

function shutdown(signal: string): void {
  logger.info('shutting down', { signal });
  clearInterval(reminderTimer);
  clearInterval(intelligenceTimer);
  services.watcher.stop();
  void services.voice.stop();
  server.close(() => {
    services.db.db.pragma('wal_checkpoint(TRUNCATE)');
    services.db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 4000);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
