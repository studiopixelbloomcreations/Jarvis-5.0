import path from 'node:path';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { ToolDefinition, ToolOutcome } from './types.js';
import { redact } from '../core/logging.js';

const WIN = process.platform === 'win32';

const APP_ALLOWLIST: Record<string, string> = {
  notepad: 'notepad.exe',
  calculator: 'calc.exe',
  paint: 'mspaint.exe',
  explorer: 'explorer.exe',
  'task-manager': 'taskmgr.exe',
  'control-panel': 'control.exe',
  cmd: 'cmd.exe'
};

function unsupported(summary: string): ToolOutcome {
  return {
    status: 'BLOCKED',
    summary,
    blocker: {
      code: 'PLATFORM_UNSUPPORTED',
      message: `${summary} Only Windows desktop APIs provide this capability; this backend is running on ${process.platform}.`,
      requiredAction: 'Run the J.A.R.V.I.S. backend on the Windows host, then grant the permission when prompted.'
    }
  };
}

async function powershell(script: string, timeoutMs = 15000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: timeoutMs, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += String(d)));
    child.stderr?.on('data', (d) => (stderr += String(d)));
    child.on('error', (e) => resolve({ code: -1, stdout, stderr: e.message }));
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;

export const desktopLaunchApp: ToolDefinition<{ app: string }> = {
  id: 'desktop.launch_app',
  capabilityId: 'desktop.launch_app',
  title: 'Launch application',
  schema: z.object({ app: z.string().min(2).max(40) }),
  scope: (i) => i.app,
  preview: (i) => `LAUNCH APPLICATION\n  ${i.app} (${APP_ALLOWLIST[i.app] ?? 'not allowlisted'})`,
  async run(ctx, input) {
    if (!WIN) return unsupported('Application launching is not available on this platform.');
    // The configured allowlist narrows (never widens) the built-in map.
    const configured = ctx.env.config.desktop.appsAllowlist.filter((a) => APP_ALLOWLIST[a]);
    const permitted = configured.length > 0 ? configured : Object.keys(APP_ALLOWLIST);
    const exe = permitted.includes(input.app) ? APP_ALLOWLIST[input.app] : undefined;
    if (!exe) {
      return {
        status: 'DENIED',
        summary: 'Application not allowlisted.',
        error: `Allowlisted apps: ${permitted.join(', ')}`
      };
    }
    const res = await powershell(`Start-Process ${quote(exe)}`);
    if (res.code !== 0) return { status: 'ERROR', summary: 'Launch failed.', error: redact(res.stderr || `exit ${res.code}`) };
    const check = await powershell(`(Get-Process -Name ${quote(path.parse(exe).name)} -ErrorAction SilentlyContinue | Measure-Object).Count`);
    const running = Number(check.stdout.trim() || '0') > 0;
    return {
      status: running ? 'OK' : 'ERROR',
      output: { app: input.app, exe, observedRunning: running },
      error: running ? undefined : 'Process was not observed after launch.',
      evidence: [{ kind: 'tool_output', title: `Launch read-back: ${input.app}`, body: { exe, running } }],
      summary: running ? `Launched ${input.app} and observed the process.` : `Requested ${input.app} but could not observe the process.`
    } as ToolOutcome;
  }
};

export const clipboardRead: ToolDefinition<Record<string, never>> = {
  id: 'desktop.clipboard_read',
  capabilityId: 'desktop.clipboard_read',
  title: 'Read clipboard',
  schema: z.object({}),
  scope: () => 'clipboard',
  async run() {
    if (!WIN) return unsupported('Clipboard access is not available on this platform.');
    const res = await powershell('Get-Clipboard -Raw');
    if (res.code !== 0) return { status: 'ERROR', summary: 'Clipboard read failed.', error: redact(res.stderr) };
    const text = res.stdout.slice(0, 4000);
    return {
      status: 'OK',
      output: { length: text.length, preview: text.slice(0, 500) },
      evidence: [{ kind: 'tool_output', title: 'Clipboard read', body: { length: text.length } }],
      summary: `Read ${text.length} characters from the clipboard.`
    };
  }
};

export const clipboardWrite: ToolDefinition<{ text: string }> = {
  id: 'desktop.clipboard_write',
  capabilityId: 'desktop.clipboard_write',
  title: 'Write clipboard',
  schema: z.object({ text: z.string().min(1).max(20000) }),
  scope: () => 'clipboard',
  preview: (i) => `WRITE TO CLIPBOARD\n  ${i.text.slice(0, 200)}`,
  async run(_ctx, input) {
    if (!WIN) return unsupported('Clipboard access is not available on this platform.');
    const res = await powershell(`Set-Clipboard -Value ${quote(input.text)}`);
    if (res.code !== 0) return { status: 'ERROR', summary: 'Clipboard write failed.', error: redact(res.stderr) };
    return { status: 'OK', output: { written: input.text.length }, evidence: [{ kind: 'tool_output', title: 'Clipboard write', body: { length: input.text.length } }], summary: `Wrote ${input.text.length} characters to the clipboard.` };
  }
};

export const screenshot: ToolDefinition<Record<string, never>> = {
  id: 'desktop.screenshot',
  capabilityId: 'desktop.screenshot',
  title: 'Capture screenshot',
  schema: z.object({}),
  scope: () => 'screen',
  async run(ctx) {
    if (!WIN) return unsupported('Screen capture is not available on this platform.');
    const out = path.join(ctx.env.config.desktop.screenshotDir, `shot-${Date.now()}.png`);
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms,System.Drawing',
      '$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
      '$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height',
      '$g=[System.Drawing.Graphics]::FromImage($bmp)',
      '$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size)',
      `New-Item -ItemType Directory -Force -Path ${quote(path.dirname(out))} | Out-Null`,
      `$bmp.Save(${quote(out)},[System.Drawing.Imaging.ImageFormat]::Png)`,
      '$g.Dispose();$bmp.Dispose()',
      'Write-Output "OK"'
    ].join('; ');
    const res = await powershell(script, 20000);
    if (res.code !== 0) return { status: 'ERROR', summary: 'Screenshot failed.', error: redact(res.stderr || `exit ${res.code}`) };
    return {
      status: 'OK',
      output: { path: out },
      evidence: [{ kind: 'file_readback', title: 'Screenshot captured', body: { path: out } }],
      summary: `Captured the primary screen to ${out}.`
    };
  }
};

export const ALLOWLISTED_APPS = APP_ALLOWLIST;
