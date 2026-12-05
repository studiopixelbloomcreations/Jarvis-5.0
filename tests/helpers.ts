import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadEnv, type Env } from '../src/server/core/env.js';
import { createServices, type Services } from '../src/server/core/services.js';
import { createApp } from '../src/server/app.js';

export interface TestContext {
  env: Env;
  services: Services;
  app: ReturnType<typeof createApp>;
  dir: string;
  workspace: string;
  dispose: () => void;
}

export function makeContext(): TestContext {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
  const workspace = path.join(dir, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  const env = loadEnv({
    dataDir: dir,
    webDist: path.join(dir, 'no-web'),
    allowedRoots: [workspace],
    authToken: 'test-token-' + crypto.randomBytes(8).toString('hex'),
    port: 0
  });
  const services = createServices(env);
  const app = createApp(services);
  return {
    env,
    services,
    app,
    dir,
    workspace,
    dispose: () => {
      try {
        services.db.close();
      } catch {
        /* already closed */
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

export function writeNote(dir: string, rel: string, content: string): string {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

export function authHeader(ctx: TestContext): Record<string, string> {
  return { authorization: `Bearer ${ctx.env.authToken}` };
}

export async function waitForTask(ctx: TestContext, taskId: string, timeoutMs = 20000): Promise<ReturnType<Services['orchestrator']['getTaskResult']>> {
  const started = Date.now();
  for (;;) {
    const row = ctx.services.db.getTask(taskId);
    if (row && ['COMPLETE', 'PARTIAL', 'BLOCKED', 'FAILED', 'CANCELLED', 'INTERRUPTED'].includes(row.status)) {
      return ctx.services.orchestrator.getTaskResult(taskId);
    }
    if (Date.now() - started > timeoutMs) throw new Error(`Task ${taskId} did not settle (status=${row?.status})`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
