import os from 'node:os';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { ToolDefinition, ToolOutcome } from './types.js';
import { redact } from '../core/logging.js';

const ALLOWLIST: Record<string, { cmd: string; args: string[]; description: string }> = {
  'git-status': { cmd: 'git', args: ['status', '--porcelain'], description: 'git status --porcelain' },
  'git-branch': { cmd: 'git', args: ['branch', '--show-current'], description: 'git branch --show-current' },
  'node-version': { cmd: 'node', args: ['--version'], description: 'node --version' },
  'npm-version': { cmd: 'npm', args: ['--version'], description: 'npm --version' },
  'uptime': { cmd: 'uptime', args: [], description: 'uptime' },
  'disk-free': { cmd: 'df', args: ['-h', '.'], description: 'df -h .' }
};

export const systemTelemetry: ToolDefinition<Record<string, never>> = {
  id: 'system.telemetry',
  capabilityId: 'system.telemetry',
  title: 'System telemetry',
  schema: z.object({}),
  scope: () => 'local',
  async run(ctx) {
    // Load average is a Unix concept; Windows reports 0. Sample the CPU time counters
    // directly so the number is a real measurement on every supported platform.
    const loadAvg = os.loadavg();
    const cpus = os.cpus();
    const sampleCpu = () =>
      os.cpus().reduce(
        (acc, cpu) => {
          const t = cpu.times;
          return { idle: acc.idle + t.idle, total: acc.total + t.idle + t.user + t.nice + t.sys + t.irq };
        },
        { idle: 0, total: 0 }
      );
    const before = sampleCpu();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const after = sampleCpu();
    const totalDelta = after.total - before.total;
    const idleDelta = after.idle - before.idle;
    const cpuPercent = totalDelta > 0 ? Math.min(100, +(((totalDelta - idleDelta) / totalDelta) * 100).toFixed(1)) : null;
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    let disk: { availableGB: number | null; totalGB: number | null; detail: string } = { availableGB: null, totalGB: null, detail: 'unavailable' };
    try {
      const st = fs.statfsSync(ctx.env.dataDir);
      disk = { availableGB: +(st.bavail * st.bsize / 1e9).toFixed(2), totalGB: +(st.blocks * st.bsize / 1e9).toFixed(2), detail: 'statfs' };
    } catch {
      /* keep unavailable */
    }
    const loadAverageSupported = process.platform !== 'win32';
    const snapshot = {
      platform: process.platform,
      release: os.release(),
      arch: os.arch(),
      cpuModel: cpus[0]?.model ?? 'unknown',
      cpuCount: cpus.length,
      cpuPercent,
      loadAverageSupported,
      loadAvg1m: loadAverageSupported ? +loadAvg[0]!.toFixed(2) : null,
      totalMemGB: +(totalMem / 1e9).toFixed(2),
      freeMemGB: +(freeMem / 1e9).toFixed(2),
      memUsedPercent: +(((totalMem - freeMem) / totalMem) * 100).toFixed(1),
      uptimeHours: +(os.uptime() / 3600).toFixed(1),
      disk,
      appVersion: ctx.env.appVersion,
      sampledAt: new Date().toISOString()
    };
    const cpuText = cpuPercent === null ? 'CPU sampling unavailable' : `CPU ${cpuPercent}% (150 ms sample)`;
    return {
      status: 'OK',
      output: snapshot,
      evidence: [{ kind: 'system_telemetry', title: 'Telemetry sample', body: snapshot }],
      summary: `${cpuText}, memory ${snapshot.memUsedPercent}% used, ${snapshot.freeMemGB} GB free.`
    };
  }
};

export const processList: ToolDefinition<{ limit: number }> = {
  id: 'process.list',
  capabilityId: 'process.list',
  title: 'List processes',
  schema: z.object({ limit: z.number().int().min(1).max(200).default(50) }).default({ limit: 50 }),
  scope: () => 'local',
  async run(_ctx, input) {
    const entries: Array<{ pid: number; name: string; cpuPercent?: number; memPercent?: number }> = [];
    if (process.platform === 'linux' && fs.existsSync('/proc')) {
      for (const pid of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(pid)) continue;
        try {
          const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
          const name = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
          entries.push({ pid: Number(pid), name });
        } catch {
          /* process exited */
        }
        if (entries.length >= input.limit) break;
      }
    } else if (process.platform === 'win32') {
      // Windows has no ps(1); tasklist is the OS-provided equivalent. Without this branch the
      // tool reported 0 processes on Windows, which failed the execution-proof gate of every
      // telemetry task even though the host was healthy.
      const list = await run('tasklist', ['/FO', 'CSV', '/NH']);
      for (const line of list.stdout.split(/\r?\n/)) {
        const m = /^"([^"]+)","(\d+)"/.exec(line);
        if (m) entries.push({ pid: Number(m[2]), name: m[1]! });
        if (entries.length >= input.limit) break;
      }
      if (entries.length === 0) {
        return {
          status: 'ERROR',
          output: { processes: [], count: 0 },
          error: `tasklist exited ${list.code}: ${list.stderr.trim() || 'no output'}`,
          evidence: [{ kind: 'system_telemetry', title: 'Process list', body: { count: 0, error: list.stderr.trim() } }],
          summary: 'Could not enumerate processes with tasklist.',
          blocker: { code: 'PLATFORM_UNSUPPORTED', message: 'tasklist did not return any processes.', requiredAction: 'Check that tasklist.exe is available on PATH.' }
        };
      }
    } else {
      const ps = await run('ps', ['-eo', 'pid,comm']);
      for (const line of ps.stdout.split('\n').slice(1)) {
        const m = /^\s*(\d+)\s+(.+)$/.exec(line);
        if (m) entries.push({ pid: Number(m[1]), name: m[2]!.trim() });
        if (entries.length >= input.limit) break;
      }
    }
    return {
      status: 'OK',
      output: { processes: entries, count: entries.length },
      evidence: [{ kind: 'system_telemetry', title: 'Process list', body: { count: entries.length, sample: entries.slice(0, 15) } }],
      summary: `Read ${entries.length} running processes.`
    };
  }
};

export const shellExec: ToolDefinition<{ commandId: string; cwd?: string }> = {
  id: 'shell.exec',
  capabilityId: 'shell.exec',
  title: 'Run allowlisted command',
  schema: z.object({ commandId: z.string().min(1).max(40), cwd: z.string().max(1024).optional() }),
  scope: (i) => i.commandId,
  preview: (i) => `ALLOWLISTED COMMAND\n  ${ALLOWLIST[i.commandId]?.description ?? i.commandId}`,
  async run(ctx, input) {
    const entry = ALLOWLIST[input.commandId];
    if (!entry) {
      return {
        status: 'DENIED',
        summary: 'Command not in allowlist.',
        error: `Allowed ids: ${Object.keys(ALLOWLIST).join(', ')}`,
        blocker: { code: 'PERMISSION_DENIED', message: `Command id "${input.commandId}" is not allowlisted.`, requiredAction: `Use one of: ${Object.keys(ALLOWLIST).join(', ')}` }
      };
    }
    const cwd = input.cwd ?? ctx.env.allowedRoots[0]!;
    const res = await run(entry.cmd, entry.args, cwd);
    const ok = res.code === 0;
    const body = { cmd: entry.cmd, args: entry.args, cwd, code: res.code, stdout: redact(res.stdout).slice(0, 8000), stderr: redact(res.stderr).slice(0, 4000) };
    return {
      status: ok ? 'OK' : 'ERROR',
      output: body,
      error: ok ? undefined : `Exit code ${res.code}`,
      evidence: [{ kind: 'tool_output', title: `Command: ${entry.description}`, body }],
      summary: ok ? `Ran "${entry.description}" (exit 0, ${res.stdout.trim().split('\n').length} lines).` : `"${entry.description}" exited ${res.code}.`
    } as ToolOutcome;
  }
};

function run(cmd: string, args: string[], cwd?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, timeout: 15000, shell: false, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += String(d)));
    child.stderr?.on('data', (d) => (stderr += String(d)));
    child.on('error', (err) => resolve({ code: -1, stdout, stderr: err.message }));
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

export const ALLOWLISTED_COMMANDS = ALLOWLIST;