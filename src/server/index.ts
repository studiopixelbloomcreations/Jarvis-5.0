import fs from 'node:fs';
import path from 'node:path';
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

/*
 * The workspace roots are part of the product, not something the owner has to create by hand.
 * On a first run (or after the data directory was moved) a missing root made the watcher report
 * DEGRADED and made LEARN fail with a bare 500, so they are created here before anything watches them.
 */
for (const root of services.env.allowedRoots) {
  try {
    const created = !fs.existsSync(root);
    fs.mkdirSync(root, { recursive: true });
    if (created) logger.info('created workspace root', { root });
  } catch (err) {
    logger.warn('workspace root unavailable', { root, error: (err as Error).message });
  }
}

/*
 * A fresh install has an empty data directory (`data/` is gitignored), so the galaxy was empty and
 * LEARN reported "Indexed 0 files" — indistinguishable from a broken app. The bundled corpus that
 * ships with the repository is real Markdown, so a first run indexes it and the galaxy has content
 * the owner can click. Nothing is generated: these are the committed notes in test-data/.
 */
const bundledSamples = path.join(process.cwd(), 'test-data', 'jarvis-validation');
if (services.db.listNotes(1).length === 0 && fs.existsSync(bundledSamples) && fs.statSync(bundledSamples).isDirectory()) {
  if (!services.env.allowedRoots.includes(bundledSamples)) {
    // The path guard only indexes inside a declared root, so the sample corpus is declared here.
    services.env.allowedRoots.push(bundledSamples);
  }
  try {
    const report = services.knowledge.indexFolder(bundledSamples);
    logger.info('first run: indexed the bundled sample corpus', {
      root: bundledSamples,
      inserted: report.inserted,
      errors: report.errors.length,
      note: 'these are the committed notes in test-data/jarvis-validation, not generated content'
    });
  } catch (err) {
    logger.warn('first run: sample corpus could not be indexed', { error: (err as Error).message });
  }
}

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

/*
 * Background recovery: durable rows reloaded from the database, so a retry survives a restart.
 * The executor re-runs the task's original request and only reports success when the retried task
 * actually reaches COMPLETE.
 */
services.orchestrator.attachRecovery(services.recovery);
services.recovery.attach(async ({ taskId }) => {
  const retried = services.orchestrator.retry(taskId);
  if (!retried) return { ok: false, detail: `Task ${taskId} no longer exists, so it could not be retried.` };
  const status = await services.orchestrator.awaitTerminal(retried.taskId, 180_000);
  return {
    ok: status === 'COMPLETE',
    detail: status === 'COMPLETE'
      ? `retry ${retried.taskId} completed`
      : `retry ${retried.taskId} ended ${status}`
  };
});
services.recovery.start();
const reconciled = services.knowledge.reconcileMissing();

/*
 * First run: an empty database with Markdown already on disk means the owner pointed J.A.R.V.I.S.
 * at real notes. Index them once so the galaxy is not empty — real files only, nothing invented.
 */
if (services.db.listNotes(1).length === 0) {
  // Only reached when the repository ships no sample corpus either.
  for (const root of services.env.allowedRoots) {
    try {
      if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) continue;
      const hasMarkdown = (function scan(dir: string, depth: number): boolean {
        if (depth > 6) return false;
        let entries: fs.Dirent[];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
        for (const e of entries) {
          if (e.name.startsWith('.')) continue;
          const full = path.join(dir, e.name);
          if (e.isDirectory() && scan(full, depth + 1)) return true;
          if (e.isFile() && /\.(md|markdown|txt)$/i.test(e.name)) return true;
        }
        return false;
      })(root, 0);
      if (!hasMarkdown) continue;
      const report = services.knowledge.indexFolder(root);
      logger.info('first-run index completed', { root, inserted: report.inserted, updated: report.updated, errors: report.errors.length });
      break;
    } catch (err) {
      logger.warn('first-run index failed', { root, error: (err as Error).message });
    }
  }
}

/*
 * A second start on a busy port used to die with a raw EADDRINUSE stack. The important part is not
 * the crash: the browser then keeps talking to the *old* process, which may be running older code,
 * so the owner sees stale behaviour and assumes the fix did not land. Say that out loud.
 */
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code !== 'EADDRINUSE') {
    logger.error('server error', { code: err.code, error: err.message });
    process.stderr.write(`\n  J.A.R.V.I.S. could not start: ${err.message}\n\n`);
    process.exit(1);
  }
  const probe = http.request(
    { host: '127.0.0.1', port: env.port, path: '/api/health', timeout: 1500 },
    (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        const other = /"version"\s*:\s*"([^"]+)"/.exec(body)?.[1];
        process.stderr.write(
          `\n  Port ${env.port} is already in use${other ? ` by a running J.A.R.V.I.S. ${other}` : ''}.\n\n` +
            `  This process did NOT start. The browser window you have open is talking to the other\n` +
            `  instance, which keeps running whatever code it loaded when it started — so a rebuild\n` +
            `  does nothing until you stop it.\n\n` +
            `  Stop it, then start again:\n` +
            `    Windows PowerShell:\n` +
            `      Get-NetTCPConnection -LocalPort ${env.port} -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }\n` +
            `    macOS / Linux:\n` +
            `      lsof -ti tcp:${env.port} | xargs -r kill\n\n` +
            `  Or run this instance on another port without touching the other one:\n` +
            `      PowerShell:  $env:JARVIS_PORT=4174; npm start\n` +
            `      bash:        JARVIS_PORT=4174 npm start\n\n`
        );
        process.exit(1);
      });
    }
  );
  probe.on('error', () => {
    process.stderr.write(
      `\n  Port ${env.port} is already in use by another program (it does not answer as J.A.R.V.I.S.).\n` +
        `  Stop that program, or set JARVIS_PORT to a free port and start again.\n\n`
    );
    process.exit(1);
  });
  probe.end();
});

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
