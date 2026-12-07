import type { CapabilityInfo, PermissionTier } from '../../shared/contracts.js';
import os from 'node:os';

const platform = process.platform;
const isWin = platform === 'win32';

type Def = Omit<CapabilityInfo, 'state'> & { state?: CapabilityInfo['state']; platformState?: Partial<Record<NodeJS.Platform, CapabilityInfo['state']>> };

const DEFS: Def[] = [
  { id: 'knowledge.search', title: 'Search indexed knowledge', description: 'Full-text search over indexed notes and captures.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'knowledge.index_folder', title: 'Index a folder', description: 'Index Markdown/text documents from an owner-selected folder inside the workspace roots.', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'note.read', title: 'Read a note', description: 'Read an indexed note and its provenance.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'note.create', title: 'Create a note', description: 'Persist a new note/capture and index it immediately.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'note.update', title: 'Edit a note', description: 'Change a note body, title, category or tags and re-index it.', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'note.move', title: 'Move or rename a note', description: 'Move/rename a note inside the allowed roots; the index follows the file.', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'note.delete', title: 'Delete a note', description: 'Move a note to the trash (recoverable) and reconcile the index.', tier: 'HIGH_IMPACT', scopeKind: 'path' },
  { id: 'note.restore', title: 'Restore a note', description: 'Restore a trashed note to an allowed folder and re-index it.', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'memory.capture', title: 'Capture memory', description: 'Store an explicit memory with provenance and secret filtering.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'memory.manage', title: 'Manage memory', description: 'Edit, pause, export or delete stored memory.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'fs.list', title: 'List folder', description: 'List directory entries inside the allowed workspace roots.', tier: 'READ_ONLY', scopeKind: 'path' },
  { id: 'fs.read', title: 'Read file', description: 'Read a text file inside the allowed workspace roots.', tier: 'READ_ONLY', scopeKind: 'path' },
  { id: 'fs.write', title: 'Write file', description: 'Create or overwrite a text file inside the allowed workspace roots (backup taken).', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'fs.mkdir', title: 'Create folder', description: 'Create a directory inside the allowed workspace roots.', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'fs.move', title: 'Move / rename', description: 'Move or rename a file inside the allowed roots, with undo record.', tier: 'SAFE_REVERSIBLE', scopeKind: 'path' },
  { id: 'fs.delete', title: 'Delete file', description: 'Delete a file. Requires confirmation at execution time.', tier: 'HIGH_IMPACT', scopeKind: 'path' },
  { id: 'shell.exec', title: 'Run allowlisted command', description: 'Execute a command from the fixed allowlist with validated arguments and captured output.', tier: 'HIGH_IMPACT', scopeKind: 'command' },
  { id: 'system.telemetry', title: 'System telemetry', description: 'Read CPU, memory, disk, uptime and platform facts.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'process.list', title: 'List processes', description: 'List running processes with pid and command name.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'desktop.launch_app', title: 'Launch an application', description: 'Launch an allowlisted desktop application (Windows only).', tier: 'SENSITIVE', scopeKind: 'app', platformState: { win32: 'IMPLEMENTED_LIMITED', linux: 'UNSUPPORTED', darwin: 'UNSUPPORTED' } },
  { id: 'desktop.clipboard_read', title: 'Read clipboard', description: 'Read the OS clipboard (Windows only).', tier: 'SENSITIVE', scopeKind: 'none', platformState: { win32: 'IMPLEMENTED_LIMITED', linux: 'UNSUPPORTED', darwin: 'UNSUPPORTED' } },
  { id: 'desktop.clipboard_write', title: 'Write clipboard', description: 'Write to the OS clipboard (Windows only).', tier: 'SENSITIVE', scopeKind: 'none', platformState: { win32: 'IMPLEMENTED_LIMITED', linux: 'UNSUPPORTED', darwin: 'UNSUPPORTED' } },
  { id: 'desktop.screenshot', title: 'Screenshot', description: 'Capture the primary screen to a PNG file (Windows only).', tier: 'SENSITIVE', scopeKind: 'none', platformState: { win32: 'IMPLEMENTED_LIMITED', linux: 'UNSUPPORTED', darwin: 'UNSUPPORTED' } },
  { id: 'web.fetch', title: 'Fetch a web page', description: 'Fetch an https URL with SSRF guards and store the extracted text as evidence.', tier: 'SENSITIVE', scopeKind: 'url' },
  { id: 'web.search', title: 'Web search', description: 'Search the web through a configured search provider.', tier: 'SENSITIVE', scopeKind: 'none', state: 'CONFIGURATION_REQUIRED' },
  { id: 'voice.live', title: 'Gemini Live voice', description: 'Bidirectional voice via Gemini Live with the configured voice (Charon).', tier: 'READ_ONLY', scopeKind: 'none', state: 'CONFIGURATION_REQUIRED' },
  { id: 'model.nim', title: 'NVIDIA NIM worker call', description: 'Call a configured NIM model profile for specialist reasoning.', tier: 'READ_ONLY', scopeKind: 'none', state: 'CONFIGURATION_REQUIRED' },
  { id: 'mcp.manage', title: 'Manage MCP servers', description: 'Register, connect, inspect, enable tools, test and revoke MCP servers.', tier: 'SENSITIVE', scopeKind: 'none' },
  { id: 'mcp.invoke', title: 'Invoke MCP tool', description: 'Invoke an explicitly enabled MCP tool on a connected server.', tier: 'SENSITIVE', scopeKind: 'app' },
  { id: 'backup.create', title: 'Create backup', description: 'Snapshot the SQLite database with an integrity check.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'backup.restore', title: 'Restore backup', description: 'Restore a database snapshot. Requires confirmation.', tier: 'HIGH_IMPACT', scopeKind: 'none' },
  { id: 'update.stage', title: 'Stage self-update', description: 'Copy the app to an isolated staging folder, run tests, promote or roll back.', tier: 'HIGH_IMPACT', scopeKind: 'none' },
  { id: 'incident.read', title: 'Read incidents', description: 'Inspect incident records and verification state.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'incident.manage', title: 'Update incident', description: 'Record hypotheses, tests and verified fixes against an incident.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'audit.read', title: 'Read audit log', description: 'Read the redacted action audit trail.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'reminder.create', title: 'Create reminder', description: 'Schedule a reminder delivered in-app when due.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'calc.evaluate', title: 'Calculate', description: 'Evaluate an arithmetic expression deterministically.', tier: 'READ_ONLY', scopeKind: 'none' },
  { id: 'task.control', title: 'Control tasks', description: 'Cancel a running task and propagate cancellation.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' },
  { id: 'emergency.stop', title: 'Emergency stop', description: 'Stop all mutating capability execution immediately.', tier: 'SAFE_REVERSIBLE', scopeKind: 'none' }
];

export function listCapabilities(): CapabilityInfo[] {
  return DEFS.map((d) => {
    const state = d.platformState?.[platform] ?? d.state ?? 'IMPLEMENTED_TESTED';
    return {
      id: d.id,
      title: d.title,
      description: d.description,
      tier: d.tier as PermissionTier,
      state,
      scopeKind: d.scopeKind,
      stateDetail:
        state === 'CONFIGURATION_REQUIRED'
          ? 'Requires owner-supplied credentials or provider configuration.'
          : state === 'UNSUPPORTED'
            ? `Not available on ${platform}. This capability is Windows-specific.`
            : undefined
    };
  });
}

export function getCapability(id: string): CapabilityInfo | undefined {
  return listCapabilities().find((c) => c.id === id);
}

export function platformFacts(): Record<string, unknown> {
  return { platform, release: os.release(), arch: os.arch(), cpus: os.cpus().length, totalMemGB: +(os.totalmem() / 1e9).toFixed(2) };
}

export { isWin };
