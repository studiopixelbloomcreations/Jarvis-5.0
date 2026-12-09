import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Services } from './core/services.js';
import { listCapabilities, platformFacts } from './core/capabilities.js';
import { agentInfos } from './core/agents.js';
import { AGENT_STATES } from './core/agentRegistry.js';
import { SKILL_STAGES } from './core/skills.js';
import { ROLE_CATALOGUE, roleSummary } from './core/roles.js';
import {
  CaptureSchema,
  ConfirmDecisionSchema,
  CredentialUpsertSchema,
  normaliseCredentialId,
  IndexFolderSchema,
  McpRegisterSchema,
  MemoryUpdateSchema,
  ModelProfileUpdateSchema,
  SearchQuerySchema,
  TaskRequestSchema
} from '../shared/contracts.js';
import { redact, logger } from './core/logging.js';

const sha = (s: string): Buffer => crypto.createHash('sha256').update(s).digest();

/** Simple sliding-window throttle for failed pairing attempts (per IP). */
const loginFailures = (() => {
  const byIp = new Map<string, { count: number; resetAt: number }>();
  const WINDOW_MS = 60_000;
  return {
    record(ip: string): number {
      const now = Date.now();
      const entry = byIp.get(ip);
      if (!entry || now > entry.resetAt) {
        byIp.set(ip, { count: 1, resetAt: now + WINDOW_MS });
        return 1;
      }
      entry.count += 1;
      return entry.count;
    },
    clear(ip: string): void {
      byIp.delete(ip);
    }
  };
})();

export function createApp(services: Services): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: `${services.env.config.security.maxBodyKb}kb` }));

  // Same-origin style protection: refuse cross-site state changes.
  app.use((req, res, next) => {
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin) {
        try {
          const o = new URL(origin);
          const extra = services.env.config.security.corsOrigins;
          if (o.host !== req.headers.host && !extra.includes(origin)) {
            res.status(403).json({ error: 'Cross-origin request rejected.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid origin.' });
          return;
        }
      }
    }
    next();
  });

  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || !crypto.timingSafeEqual(sha(token), sha(services.env.authToken))) {
      res.status(401).json({ error: 'Unauthorized. Provide the owner token from data/token.txt.' });
      return;
    }
    next();
  };

  /**
   * Public, non-secret configuration for the browser. This is the ONLY place the
   * renderer receives configuration, and it is a whitelist: nothing from
   * `PUBLIC_CONFIG_KEYS` is secret, and no credential is ever included.
   */
  app.get('/api/config', (_req, res) => {
    const pub = services.env.config.publicConfig;
    res.json({
      appName: pub.appName,
      version: pub.version,
      voiceName: pub.voiceName,
      lowPower: pub.lowPower,
      maxGalaxyNodes: pub.maxGalaxyNodes,
      platform: process.platform,
      features: {
        desktopActions: process.platform === 'win32',
        voiceConfigured: services.voice.status().state !== 'UNCONFIGURED',
        searchConfigured: services.env.config.search.provider !== 'none'
      }
    });
  });

  /*
   * Read once, at module load, and never again. `dist/build-info.json` is rewritten by the launcher on
   * every build, so a process that re-read it would report the fingerprint of a build it does not
   * contain - an older process would claim to be current, and the launcher's post-start check would
   * pass while the browser still received stale code.
   */
  const STARTUP_AT = new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString();
  const STARTUP_BUILD_RAW: unknown = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(services.env.webDist, '..', 'build-info.json'), 'utf8')) as unknown;
    } catch {
      return null;
    }
  })();
  const STARTUP_BUILD = STARTUP_BUILD_RAW;

  /*
   * The document is stamped with the build the *process* is running. An open tab compares that stamp
   * with /api/health; when a newer build takes over the port the stamp changes and the tab reloads
   * itself, so "I rebuilt but the window still shows the old app" cannot happen.
   */
  const BUILD_META_TAG = `<meta name="jarvis-build" content="${(() => {
    const b = STARTUP_BUILD as { fingerprint?: string; commit?: string | null } | null;
    return b?.fingerprint ? `${b.fingerprint}:${b.commit ?? ''}` : 'unknown';
  })()}" />`;

  /*
   * The identity block lets the launcher tell this project's instance from an unrelated process on the
   * same port, and — more importantly — prove that the process answering the browser is the build that
   * was just produced. `build` is read from dist/build-info.json, which the launcher stamps after a
   * verified build. No secrets: app name, data directory, pid, version, fingerprint, commit.
   */
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'j.a.r.v.i.s',
      version: services.env.appVersion,
      pid: process.pid,
      dataDir: services.env.dataDir,
      build: STARTUP_BUILD,
      voice: services.voice.status().state,
      startedAt: STARTUP_AT,
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString()
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const max = services.env.config.security.loginMaxAttempts;
    const ip = req.ip ?? 'unknown';
    if (!token || !crypto.timingSafeEqual(sha(token), sha(services.env.authToken))) {
      const failures = loginFailures.record(ip);
      services.db.audit({ actor: 'anonymous', action: 'AUTH_FAILED', decision: 'DENY', target: ip, detail: `${failures}/${max}` });
      if (failures > max) {
        res.status(429).json({ ok: false, error: `Too many failed attempts. Wait a minute and try again.` });
        return;
      }
      res.status(401).json({ ok: false, error: 'Invalid token.' });
      return;
    }
    loginFailures.clear(ip);
    services.db.audit({ actor: 'user', action: 'AUTH_OK', decision: 'ALLOW', target: req.ip });
    res.json({ ok: true, version: services.env.appVersion });
  });

  const api = express.Router();
  api.use(requireAuth);

  const asyncRoute = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response) => {
    fn(req, res).catch((err: Error) => {
      logger.error('route failed', { path: req.path, error: err.message });
      if (!res.headersSent) res.status(500).json({ error: redact(err.message) });
    });
  };

  /* ------------------------------ status ---------------------------- */
  api.get('/status', (_req, res) => {
    const totals = services.knowledge.totals();
    res.json({
      version: services.env.appVersion,
      platform: platformFacts(),
      caps: { nodeCount: totals.notes, edgeCount: totals.edges, categories: totals.categories },
      providers: services.models.status(),
      brain: services.brain.status(),
      voice: services.voice.status(),
      capabilities: listCapabilities(),
      agents: agentInfos().length,
      emergencyStop: services.permissions.isEmergencyStopped(),
      counts: {
        tasks: services.db.listTasks(500).length,
        memories: services.db.listMemories(500).length,
        incidents: services.db.listIncidents(500).length,
        mcpServers: services.db.listMcpServers().length,
        notes: totals.notes
      },
      allowedRoots: services.env.allowedRoots
    });
  });

  api.get('/capabilities', (_req, res) => res.json({ capabilities: listCapabilities(), tools: services.tools.list() }));

  /* ------------------------------- artifacts -------------------------------- */
  /*
   * Task results, persisted. The overlay fetches from here, so what it shows is what the database holds -
   * an artifact that does not exist cannot be rendered, and a dismissed overlay cannot lose one.
   */
  api.get('/artifacts', (req, res) => {
    const taskId = typeof req.query.taskId === 'string' ? req.query.taskId : null;
    const limit = Math.max(1, Math.min(Number(req.query.limit ?? 50) || 50, 200));
    res.json({ artifacts: taskId ? services.db.listArtifacts(taskId) : services.db.listRecentArtifacts(limit) });
  });

  api.get('/artifacts/:id', (req, res) => {
    const artifact = services.db.getArtifact(req.params.id);
    if (!artifact) {
      res.status(404).json({ error: 'No such artifact.', id: req.params.id });
      return;
    }
    /*
     * A file artifact is only offered for download when the permission check allows reading it AND the
     * file is actually on disk. Claiming a download that would 404 (or that policy forbids) is exactly the
     * kind of placeholder this codebase does not ship.
     */
    const sourcePath = artifact.sourcePath ?? null;
    let download = false;
    if (artifact.kind === 'file' && sourcePath) {
      const decision = services.permissions.check('fs.read', sourcePath);
      download = decision.decision === 'ALLOW' && fs.existsSync(sourcePath);
    }
    res.json({ artifact, download });
  });
  api.get('/agents', (_req, res) => res.json({ agents: agentInfos(), profiles: services.models.profiles() }));
  /* ------------------- dynamic swarm, skills, failure memory ------------------- */
  // Every one of these routes reports what actually happened: a state only changes because a real
  // run, test or repair produced evidence. No route fabricates progress.

  api.get('/swarm/agents', (req, res) => {
    const origin = typeof req.query.origin === 'string' ? req.query.origin : undefined;
    const flat = services.agents.list(origin ? { origin } : {});
    res.json({ agents: flat, tree: services.agents.tree(), states: AGENT_STATES, limits: { maxDirectSubagents: 100, maxDepth: 5 } });
  });

  api.post('/swarm/agents', (req, res) => {
    const body = req.body ?? {};
    const result = services.agents.spawn({
      name: String(body.name ?? ''),
      purpose: String(body.purpose ?? ''),
      instructions: body.instructions ? String(body.instructions) : undefined,
      role: body.role ? String(body.role) : null,
      tools: Array.isArray(body.tools) ? body.tools.map(String) : [],
      skills: Array.isArray(body.skills) ? body.skills.map(String) : [],
      parentId: body.parentId ? String(body.parentId) : null,
      origin: body.origin === 'user' ? 'user' : 'dynamic',
      permissionScope: body.permissionScope ? String(body.permissionScope) : undefined
    });
    if (!result.ok) {
      res.status(result.blocker ? 409 : 400).json({ error: result.error, blocker: result.blocker });
      return;
    }
    res.status(201).json({ agent: result.agent });
  });

  api.patch('/swarm/agents/:id', (req, res) => {
    const body = req.body ?? {};
    const result = services.agents.update(String(req.params.id), {
      name: body.name ? String(body.name) : undefined,
      purpose: body.purpose ? String(body.purpose) : undefined,
      instructions: body.instructions ? String(body.instructions) : undefined,
      tools: Array.isArray(body.tools) ? body.tools.map(String) : undefined,
      skills: Array.isArray(body.skills) ? body.skills.map(String) : undefined,
      permissionScope: body.permissionScope ? String(body.permissionScope) : undefined
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ agent: result.agent });
  });

  api.delete('/swarm/agents/:id', (req, res) => {
    const result = services.agents.remove(String(req.params.id));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ removed: true });
  });

  // Runs an agent directly against a durable task record, through the real tool loop.
  api.post('/swarm/agents/:id/run', async (req, res) => {
    const agent = services.agents.get(String(req.params.id));
    if (!agent) {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }
    const objective = String(req.body?.objective ?? '').trim();
    if (!objective) {
      res.status(400).json({ error: 'An objective is required.' });
      return;
    }
    const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    services.db.createTask({
      id: taskId,
      requestText: `[${agent.name}] ${objective}`,
      source: 'api',
      intent: 'agent.direct',
      risk: 'SAFE_REVERSIBLE',
      criteria: [`${agent.name} completes "${objective}" with at least one real tool call`]
    });
    services.db.setTaskStatus(taskId, 'RUNNING');
    const execution = await services.agents.run(agent.id, {
      taskId,
      objective,
      context: req.body?.context ? String(req.body.context) : undefined,
      maxIterations: Number(req.body?.maxIterations ?? 6)
    });
    services.db.setTaskStatus(taskId, execution.ok ? 'COMPLETE' : 'FAILED', {
      result: {
        summary: execution.ok ? `${agent.name} completed the objective with ${execution.traces.length} tool call(s).` : `${agent.name} failed: ${execution.error ?? 'unknown'}`,
        output: { text: 'finalText' in execution ? execution.finalText : '', traces: execution.traces },
        blockers: execution.ok ? [] : [{ code: 'AGENT_FAILED', message: execution.error ?? 'unknown', requiredAction: 'Repair the objective or the tool allowlist, then re-run.' }],
        evidenceIds: execution.evidenceIds,
        criteria: [],
        modelsUsed: [],
        agentsUsed: [{ agentId: agent.id, agentName: agent.name, profileId: agent.profileId, provider: 'NVIDIA_NIM', modelId: execution.modelUse?.modelId ?? null, latencyMs: execution.modelUse?.latencyMs ?? 0 }]
      } as never,
      completed: true
    });
    res.json({ taskId, ok: execution.ok, error: execution.error ?? null, traces: execution.traces, evidenceIds: execution.evidenceIds, finalText: 'finalText' in execution ? execution.finalText : '' });
  });

  api.get('/failures', (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 500);
    res.json({
      failures: services.failures.list(limit, {
        unresolvedOnly: req.query.unresolved === '1',
        taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined
      }),
      stats: services.failures.stats()
    });
  });

  api.post('/failures/:id/annotate', (req, res) => {
    const body = req.body ?? {};
    const updated = services.failures.annotate(String(req.params.id), {
      rootCause: body.rootCause ? String(body.rootCause) : undefined,
      repairAttempt: body.repairAttempt ? String(body.repairAttempt) : undefined,
      repairResult: body.repairResult ? String(body.repairResult) : undefined,
      verification: body.verification ? String(body.verification) : undefined,
      resolved: typeof body.resolved === 'boolean' ? body.resolved : undefined
    });
    if (!updated) {
      res.status(404).json({ error: 'Failure not found.' });
      return;
    }
    res.json({ failure: updated });
  });

  api.get('/skills', (_req, res) => res.json({ skills: services.skills.list(), stats: services.skills.stats(), stages: SKILL_STAGES }));

  api.get('/skills/:id', (req, res) => {
    const skill = services.skills.get(String(req.params.id));
    if (!skill) {
      res.status(404).json({ error: 'Skill not found.' });
      return;
    }
    res.json({ skill });
  });

  api.post('/skills', async (req, res) => {
    const body = req.body ?? {};
    const result = await services.skills.create({
      name: String(body.name ?? ''),
      description: String(body.description ?? ''),
      intent: String(body.intent ?? body.description ?? ''),
      inputs: (body.inputs ?? {}) as Record<string, 'string' | 'number' | 'boolean'>,
      steps: Array.isArray(body.steps) ? body.steps.map((s: { tool?: unknown; input?: unknown; expectKey?: unknown }) => ({ tool: String(s.tool ?? ''), input: (s.input ?? {}) as Record<string, unknown>, expectKey: s.expectKey ? String(s.expectKey) : undefined })) : [],
      documentation: body.documentation ? String(body.documentation) : undefined
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error, stage: result.stage, skill: result.skill ?? null });
      return;
    }
    res.status(201).json({ skill: result.skill });
  });

  api.post('/skills/:id/test', async (req, res) => {
    const result = await services.skills.runTests(String(req.params.id));
    res.status(result.ok ? 200 : 422).json({ ...result, skill: services.skills.get(String(req.params.id)) });
  });

  api.post('/skills/:id/repair', async (req, res) => {
    const result = await services.skills.repair(String(req.params.id));
    res.status(result.ok ? 200 : 422).json({ ...result, skill: services.skills.get(String(req.params.id)) });
  });

  api.post('/skills/:id/verify', (req, res) => {
    const result = services.skills.verify(String(req.params.id));
    res.status(result.ok ? 200 : 422).json({ ...result, skill: services.skills.get(String(req.params.id)) });
  });

  api.post('/skills/:id/publish', (req, res) => {
    const result = services.skills.publish(String(req.params.id));
    res.status(result.ok ? 200 : 422).json({ ...result });
  });

  api.post('/skills/:id/use', async (req, res) => {
    const result = await services.skills.use(
      String(req.params.id),
      (req.body?.inputs ?? {}) as Record<string, unknown>,
      { taskId: String(req.body?.taskId ?? `task_skill_${Date.now()}`) }
    );
    res.status(result.ok ? 200 : 422).json(result);
  });

  api.get('/recovery', (_req, res) => res.json({ recoveries: services.recovery.list({ limit: 100 }), stats: services.recovery.stats() }));

  api.post('/recovery/:id/attempt', async (req, res) => {
    const record = await services.recovery.attempt(String(req.params.id));
    if (!record) {
      res.status(404).json({ error: 'Recovery not found.' });
      return;
    }
    res.json({ recovery: record });
  });

  api.post('/recovery/tick', async (_req, res) => res.json(await services.recovery.tick()));

  // One honest aggregate for the transparency panel.
  api.get('/evolution', (_req, res) => {
    res.json({
      failures: services.failures.stats(),
      recentFailures: services.failures.list(10),
      agents: { total: services.agents.list().length, byOrigin: services.agents.list().reduce<Record<string, number>>((acc, a) => ({ ...acc, [a.origin]: (acc[a.origin] ?? 0) + 1 }), {}), byStatus: services.agents.list().reduce<Record<string, number>>((acc, a) => ({ ...acc, [a.status]: (acc[a.status] ?? 0) + 1 }), {}) },
      skills: services.skills.stats(),
      recovery: services.recovery.stats(),
      recentRecoveries: services.recovery.list({ limit: 10 })
    });
  });


  /* ------------------- intelligence & observability ------------------- */
  // Read-only projections over the durable ledger. Every number below is computed from
  // persisted rows at request time; no route invents telemetry or predicts a result.

  api.get('/search', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = Math.min(Math.max(Number(req.query.limit ?? 8) || 8, 1), 20);
    res.json(services.insight.search(query, limit));
  });

  api.get('/graph/analytics', (_req, res) => {
    res.json(services.insight.graphAnalytics());
  });

  api.get('/knowledge/health', (req, res) => {
    const requested = Number(req.query.staleDays ?? 30);
    const staleDays = Number.isFinite(requested) ? Math.max(1, Math.min(3650, requested)) : 30;
    res.json(services.insight.knowledgeHealth({ staleDays }));
  });

  api.get('/swarm/performance', (_req, res) => {
    res.json(services.insight.agentPerformance());
  });

  api.get('/playbooks', (_req, res) => {
    res.json(services.insight.playbooks());
  });

  api.get('/observability', (_req, res) => {
    res.json(services.insight.observability());
  });

  api.get('/tasks/:id/timeline', (req, res) => {
    const timeline = services.insight.taskTimeline(String(req.params.id));
    if (!timeline) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ timeline });
  });

  /* ------------------------------- tasks ---------------------------- */
  api.post('/tasks', (req, res) => {
    const parsed = TaskRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task request.', issues: parsed.error.issues });
      return;
    }
    const { taskId } = services.orchestrator.submit({ text: parsed.data.text, source: parsed.data.source, conversationId: parsed.data.conversationId });
    res.status(202).json({ taskId, status: 'PLANNING' });
  });

  api.get('/tasks', (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 40), 200);
    res.json({
      tasks: services.db.listTasks(limit).map((t) => ({
        id: t.id,
        status: t.status,
        summary: t.summary,
        intent: t.intent,
        risk: t.risk,
        source: t.source,
        createdAt: t.createdAt,
        completedAt: t.completedAt
      }))
    });
  });

  api.get('/tasks/:id', (req, res) => {
    const task = services.db.getTask(String(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({
      task: {
        id: task.id,
        status: task.status,
        requestText: task.requestText,
        intent: task.intent,
        risk: task.risk,
        createdAt: task.createdAt,
        completedAt: task.completedAt,
        criteria: JSON.parse(task.criteriaJson)
      },
      plan: services.orchestrator.getPlanFor(task.id),
      gates: services.db.listGates(task.id),
      evidence: services.db.listEvidence(task.id),
      result: services.orchestrator.getTaskResult(task.id),
      /* The persisted lifecycle: every state this task actually held, in order. */
      transitions: services.db.listTaskTransitions(task.id),
      artifacts: services.db.listArtifacts(task.id).map((a) => ({ id: a.id, kind: a.kind, title: a.title, createdAt: a.createdAt }))
    });
  });

  api.get('/tasks/:id/transitions', (req, res) => {
    const id = String(req.params.id);
    if (!services.db.getTask(id)) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ transitions: services.db.listTaskTransitions(id) });
  });

  api.post('/tasks/:id/cancel', (req, res) => {
    res.json({ ok: services.orchestrator.cancel(String(req.params.id)) });
  });

  api.post('/tasks/:id/confirmation', (req, res) => {
    const parsed = ConfirmDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid confirmation payload.' });
      return;
    }
    res.json({ ok: services.orchestrator.decideConfirmation(parsed.data.confirmationId, parsed.data.approve) });
  });

  /* ------------------------------ artifacts -------------------------- */
  api.get('/artifacts', (req, res) => {
    const taskId = typeof req.query.taskId === 'string' ? req.query.taskId : undefined;
    const limit = Math.min(Math.max(Number(req.query.limit ?? 50), 1), 200);
    res.json({ artifacts: taskId ? services.artifacts.list(taskId) : services.artifacts.recent(limit) });
  });

  api.get('/artifacts/:id', (req, res) => {
    try {
      const artifact = services.artifacts.detail(String(req.params.id));
      if (!artifact) {
        res.status(404).json({ error: 'Artifact not found.' });
        return;
      }
      res.json({ artifact });
    } catch (err) {
      res.status(409).json({ error: (err as Error).message });
    }
  });

  api.get('/artifacts/:id/download', (req, res) => {
    try {
      const artifact = services.artifacts.detail(String(req.params.id));
      if (!artifact) {
        res.status(404).json({ error: 'Artifact not found.' });
        return;
      }
      const ext = artifact.mime.startsWith('application/json') ? '.json' : artifact.mime.startsWith('text/markdown') ? '.md' : '.txt';
      const filename = artifact.title.replace(/[^\w.-]+/g, '_').slice(0, 80) + ext;
      res.setHeader('content-type', artifact.mime);
      res.setHeader('content-disposition', `attachment; filename="${filename}"`);
      res.send(artifact.content);
    } catch (err) {
      res.status(409).json({ error: (err as Error).message });
    }
  });

  /* ------------------------------ graph ----------------------------- */
  /* ------------------------------ notes ----------------------------- */
  api.get('/notes', (req, res) => {
    const tag = typeof req.query.tag === 'string' ? req.query.tag : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    let notes = services.db.listNotes(5000);
    if (category) notes = notes.filter((n) => n.category === category);
    if (tag) notes = notes.filter((n) => n.tags.split(',').map((t) => t.trim().toLowerCase()).includes(tag.toLowerCase()));
    if (q) {
      const needle = q.toLowerCase();
      notes = notes.filter((n) => n.title.toLowerCase().includes(needle) || n.content.toLowerCase().includes(needle));
    }
    res.json({
      total: notes.length,
      notes: notes.slice(0, 500).map((n) => ({
        id: n.id,
        title: n.title,
        category: n.category,
        tags: n.tags ? n.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
        path: n.path,
        excerpt: n.excerpt,
        updatedAt: n.updatedAt
      }))
    });
  });

  api.get('/notes/:id', (req, res) => {
    const note = services.knowledge.getNote(String(req.params.id));
    if (!note) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    const row = services.db.getNote(String(req.params.id));
    res.json({
      note: {
        ...note,
        tags: row?.tags ? row.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
        sourceKind: row?.sourceKind ?? 'file',
        excerpt: row?.excerpt ?? ''
      },
      neighbours: services.knowledge.neighbours(String(req.params.id))
    });
  });

  api.patch('/notes/:id', (req, res) => {
    try {
      const body = req.body ?? {};
      const result = services.knowledge.updateNote(String(req.params.id), {
        title: typeof body.title === 'string' ? body.title : undefined,
        category: typeof body.category === 'string' ? body.category : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map((t: unknown) => String(t)) : undefined,
        content: typeof body.content === 'string' ? body.content : undefined
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, error: redact((err as Error).message) });
    }
  });

  api.post('/notes/:id/move', (req, res) => {
    try {
      const target = typeof req.body?.target === 'string' ? req.body.target : '';
      if (!target) {
        res.status(400).json({ ok: false, error: 'target is required' });
        return;
      }
      res.json({ ok: true, ...services.knowledge.moveNote(String(req.params.id), target) });
    } catch (err) {
      res.status(400).json({ ok: false, error: redact((err as Error).message) });
    }
  });

  api.delete('/notes/:id', (req, res) => {
    try {
      res.json({ ok: true, ...services.knowledge.deleteNote(String(req.params.id)) });
    } catch (err) {
      res.status(400).json({ ok: false, error: redact((err as Error).message) });
    }
  });

  api.post('/notes/restore', (req, res) => {
    try {
      const trashedPath = typeof req.body?.trashedPath === 'string' ? req.body.trashedPath : '';
      const targetDir = typeof req.body?.targetDir === 'string' ? req.body.targetDir : '';
      if (!trashedPath || !targetDir) {
        res.status(400).json({ ok: false, error: 'trashedPath and targetDir are required' });
        return;
      }
      res.json({ ok: true, ...services.knowledge.restoreNote(trashedPath, targetDir) });
    } catch (err) {
      res.status(400).json({ ok: false, error: redact((err as Error).message) });
    }
  });

  api.get('/graph', (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 1500), 5000);
    const category = typeof req.query.category === 'string' && req.query.category ? req.query.category : null;
    const query = typeof req.query.q === 'string' && req.query.q ? req.query.q : null;
    const snapshot = services.knowledge.snapshot({ limitNodes: limit, category, query });
    // Real processing state, recorded contradictions and unvalidated proposals. Nothing here is
    // synthesised: every field comes from a row the pipeline wrote.
    const intelligence = new Map(services.db.listIntelligence(5000).map((row) => [row.noteId, row]));
    const nodes = snapshot.nodes.map((node) => {
      const row = intelligence.get(node.id);
      return row
        ? {
            ...node,
            intelligence: {
              status: row.status,
              confidence: row.confidence,
              subject: row.subject || undefined,
              analysedAt: row.analysedAt
            }
          }
        : node;
    });
    const contradictions = services.db
      .listContradictions(200, 'CONTRADICTION')
      .filter((c) => nodes.some((n) => n.id === c.noteA) && nodes.some((n) => n.id === c.noteB))
      .map((c) => ({ id: c.id, noteA: c.noteA, noteB: c.noteB, claimA: c.claimA, claimB: c.claimB, kind: c.kind, confidence: c.confidence, explanation: c.explanation }));
    const proposedEdges = services.db
      .listIntelligence(5000)
      .flatMap((row) =>
        row.relationships
          .map((rel) => {
            const target = services.db.listNotes(5000).find((n) => n.title.toLowerCase() === rel.title.toLowerCase());
            if (!target) return null;
            if (row.status === 'VALIDATED') return null;
            return { source: row.noteId, target: target.id, relation: rel.relation, reason: rel.reason };
          })
          .filter((edge): edge is { source: string; target: string; relation: string; reason: string } => edge !== null)
      )
      .slice(0, 200);
    res.json({ ...snapshot, nodes, contradictions, proposedEdges });
  });

  /* ------------------------------------------------------------------ */
  /* Filesystem monitoring                                               */
  /* ------------------------------------------------------------------ */

  api.get('/watch/status', (_req, res) => res.json(services.watcher.status()));

  api.post('/watch/scan', asyncRoute(async (_req, res) => {
    const started = Date.now();
    const result = services.watcher.scanNow();
    services.db.audit({ actor: 'user', action: 'WATCH_SCAN', target: 'workspace', decision: 'ALLOW', detail: `queued ${result.enqueuedUpserts} upsert(s), ${result.enqueuedDeletes} delete(s)` });
    res.json({ ...result, queue: services.db.queueStats(), latencyMs: Date.now() - started });
  }));

  api.post('/watch/drain', asyncRoute(async (_req, res) => {
    res.json({ ...services.watcher.drain(), queue: services.db.queueStats() });
  }));

  /* ------------------------------------------------------------------ */
  /* Knowledge intelligence                                              */
  /* ------------------------------------------------------------------ */

  api.get('/intelligence/status', (_req, res) => res.json({ ...services.intelligence.status(), watch: services.watcher.status() }));

  api.get('/intelligence/runs', (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 500);
    res.json({ runs: services.db.listAiRuns(limit) });
  });

  api.get('/intelligence/queue', (req, res) => {
    const state = typeof req.query.state === 'string' && req.query.state ? req.query.state : null;
    res.json({ queue: services.db.listQueue(state, 100), stats: services.db.queueStats() });
  });

  api.post('/intelligence/enabled', (req, res) => {
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'enabled must be a boolean.' });
      return;
    }
    services.intelligence.setEnabled(enabled);
    res.json({ ok: true, ...services.intelligence.status() });
  });

  api.post('/intelligence/enqueue', asyncRoute(async (req, res) => {
    const queued = services.intelligence.enqueueUnanalysed(Number(req.body?.limit ?? 500));
    res.json({ queued, queue: services.db.queueStats() });
  }));

  api.post('/intelligence/process', asyncRoute(async (req, res) => {
    const noteId = typeof req.body?.noteId === 'string' ? req.body.noteId : null;
    if (noteId) {
      const note = services.db.getNote(noteId);
      if (!note) {
        res.status(404).json({ error: 'Unknown note.' });
        return;
      }
      const result = await services.intelligence.processNote(note);
      res.json({ result });
      return;
    }
    const limit = Math.max(1, Math.min(Number(req.body?.limit ?? 1), 10));
    const outcome = await services.intelligence.processQueue(limit);
    res.json({ ...outcome, queue: services.db.queueStats() });
  }));

  api.get('/intelligence/note/:id', (req, res) => {
    const row = services.db.getIntelligence(String(req.params.id));
    if (!row) {
      res.status(404).json({ error: 'No analysis stored for that note.' });
      return;
    }
    res.json({ intelligence: row });
  });

  api.get('/intelligence/contradictions', (req, res) => {
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const contradictions = services.db.listContradictions(200, status);
    const titles = new Map(services.db.listNotes(5000).map((n) => [n.id, n.title]));
    res.json({
      contradictions: contradictions.map((c) => ({ ...c, titleA: titles.get(c.noteA) ?? c.noteA, titleB: titles.get(c.noteB) ?? c.noteB }))
    });
  });

  api.post('/intelligence/contradictions/scan', asyncRoute(async (req, res) => {
    const limit = Math.max(1, Math.min(Number(req.body?.limit ?? 8), 25));
    const outcome = await services.intelligence.detectContradictions(limit);
    res.json(outcome);
  }));

  /* ------------------------------------------------------------------ */
  /* Gemini Live diagnostics                                             */
  /* ------------------------------------------------------------------ */

  api.post('/voice/diagnostic', asyncRoute(async (_req, res) => {
    const diagnostic = await services.voice.runDiagnostic();
    services.db.audit({ actor: 'user', action: 'VOICE_DIAGNOSTIC', target: diagnostic.liveModelId, decision: diagnostic.state === 'HEALTHY' ? 'ALLOW' : 'DENY', detail: diagnostic.stages.map((s) => `${s.name}:${s.status}`).join(' ') });
    res.json(diagnostic);
  }));

  api.get('/voice/probe', asyncRoute(async (req, res) => {
    const force = req.query.force === '1';
    res.json(await services.voice.probeLive({ force }));
  }));

  api.get('/graph/node/:id', (req, res) => {
    const note = services.knowledge.getNote(String(req.params.id));
    if (!note) {
      res.status(404).json({ error: 'Node not found.' });
      return;
    }
    res.json({ note, ...services.knowledge.neighbours(String(req.params.id)) });
  });

  api.get('/knowledge/sources', (_req, res) => res.json({ sources: services.knowledge.listSourceFolders(), allowedRoots: services.env.allowedRoots }));

  api.post('/knowledge/index', asyncRoute(async (req, res) => {
    const parsed = IndexFolderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid index request.', issues: parsed.error.issues });
      return;
    }
    const decision = services.permissions.check('knowledge.index_folder', parsed.data.path);
    if (decision.decision === 'DENY') {
      res.status(403).json({ error: decision.reason });
      return;
    }
    /*
     * An indexing failure used to escape as a bare 500, which the UI can only render as
     * "Failed to load resource". The owner needs to know which path failed and why.
     */
    let report;
    try {
      report = services.knowledge.indexFolder(parsed.data.path, parsed.data.category);
    } catch (err) {
      const detail = (err as Error).message;
      logger.warn('knowledge index failed', { path: parsed.data.path, error: detail });
      res.status(400).json({
        error: detail.includes('outside') || detail.includes('allowed') ? 'That path is outside the allowed roots.' : 'Indexing failed.',
        detail,
        path: parsed.data.path,
        allowedRoots: services.env.allowedRoots
      });
      return;
    }
    services.db.audit({ actor: 'user', action: 'KNOWLEDGE_INDEXED', capability: 'knowledge.index_folder', target: parsed.data.path, decision: 'ALLOW', detail: `${report.inserted} new / ${report.updated} updated` });
    res.json({ report, graph: services.knowledge.snapshot({ limitNodes: 1 }) });
  }));

  /*
   * LEARN used to post the first allowed root only, so a click on an empty workspace reported
   * "Indexed 0 files (0 new, 0 updated)" while other configured roots held real notes.
   */
  api.post('/knowledge/index-all', (_req, res) => {
    const reports: Array<Record<string, unknown>> = [];
    const failures: Array<{ path: string; detail: string }> = [];
    let scanned = 0, inserted = 0, updated = 0, removed = 0, links = 0;
    for (const root of services.env.allowedRoots) {
      try {
        const report = services.knowledge.indexFolder(root);
        reports.push({ rootPath: report.rootPath, scanned: report.scanned, inserted: report.inserted, updated: report.updated, skipped: report.skipped.length, errors: report.errors });
        scanned += report.scanned; inserted += report.inserted; updated += report.updated; removed += report.removed; links += report.links;
      } catch (err) {
        failures.push({ path: root, detail: (err as Error).message });
      }
    }
    services.db.audit({ actor: 'user', action: 'KNOWLEDGE_INDEXED', capability: 'knowledge.index_folder', target: services.env.allowedRoots.join(', '), decision: failures.length ? 'ALLOW' : 'ALLOW', detail: `${inserted} new / ${updated} updated across ${reports.length} root(s)` });
    res.json({ report: { scanned, inserted, updated, removed, links, roots: reports, failures }, graph: services.knowledge.snapshot({ limitNodes: 1 }) });
  });

  api.post('/knowledge/search', (req, res) => {
    const parsed = SearchQuerySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid search request.' });
      return;
    }
    res.json({ hits: services.knowledge.search(parsed.data.q, parsed.data.limit ?? 12) });
  });

  api.post('/capture', (req, res) => {
    const parsed = CaptureSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid capture payload.', issues: parsed.error.issues });
      return;
    }
    const created = services.knowledge.capture(parsed.data.text, parsed.data.category, parsed.data.title);
    const note = services.db.getNote(created.noteId);
    if (!note) {
      res.status(500).json({ error: 'Capture was written but not confirmed on read-back.' });
      return;
    }
    res.json({ note: { id: note.id, title: note.title, category: note.category, path: note.path }, graph: services.knowledge.snapshot({ limitNodes: 1 }) });
  });

  /* ------------------------------ memory ---------------------------- */
  api.get('/memory', (_req, res) => res.json({ memories: services.memory.list() }));
  api.get('/memory/export', (_req, res) => {
    res.setHeader('content-disposition', 'attachment; filename="jarvis-memory-export.json"');
    res.json(services.memory.exportAll());
  });
  api.patch('/memory/:id', (req, res) => {
    const parsed = MemoryUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid memory update.' });
      return;
    }
    res.json({ ok: services.memory.update(String(req.params.id), parsed.data) });
  });
  api.delete('/memory/:id', (req, res) => res.json({ ok: services.memory.remove(String(req.params.id)) }));

  /* ------------------------------ models ---------------------------- */
  /* --------------------------- orchestration ------------------------- */
  api.get('/orchestration', (_req, res) => {
    const brain = services.brain.status();
    const mainModel = brain.mainModel;
    res.json({
      brain,
      roles: roleSummary(),
      // Every specialist role resolves to the same configured brain model. This
      // is the routing table, stated explicitly so it can be audited.
      routing: [
        {
          role: 'central-brain',
          resolve: 'nim.reasoning',
          modelId: mainModel,
          note: 'Planning, review and final synthesis.'
        },
        {
          role: 'all-specialists',
          resolve: 'nim.reasoning',
          modelId: mainModel,
          note: 'Specialist roles differ by instruction, context and tool permissions only.'
        },
        {
          role: 'voice',
          resolve: 'gemini.live',
          modelId: services.voice.config().liveModelId,
          note: 'Conversation layer; delegates structured work to the brain.'
        }
      ],
      voice: services.voice.status(),
      delegatedTasks: services.voice.delegatedTasks(),
      settings: {
        maxSpecialists: services.env.config.orchestration.agentMaxSpecialists,
        agentConcurrency: services.env.config.orchestration.agentConcurrency,
        agentTimeoutMs: services.env.config.orchestration.agentTimeoutMs,
        agentMaxRetries: services.env.config.orchestration.agentMaxRetries,
        orchestratorReview: services.env.config.orchestration.orchestratorReview,
        reasoningEffort: services.env.config.nvidia.reasoningEffort,
        thinkingLevel: services.env.config.voice.thinkingLevel
      }
    });
  });

  api.post('/orchestration/registry', asyncRoute(async (_req, res) => {
    const registry = await services.brain.refreshRegistry(true);
    res.json({ registry, brain: services.brain.status() });
  }));

  /* Set the one central-brain model id from the UI (persisted; no .env edit needed). */
  api.post('/orchestration/brain', (req, res) => {
    const modelId = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : '';
    const effort = typeof req.body?.reasoningEffort === 'string' ? req.body.reasoningEffort : undefined;
    if (!modelId || /^SET_/.test(modelId) || modelId.length > 200) {
      res.status(400).json({ error: 'A real model id is required (not a SET_ placeholder).', issues: ['modelId: must be the provider’s exact API id'] });
      return;
    }
    if (effort && !['none', 'medium', 'high'].includes(effort)) {
      res.status(400).json({ error: 'reasoningEffort must be none, medium or high.' });
      return;
    }
    const profiles = services.models.profiles().filter((p) => p.endpointType === 'NVIDIA_NIM');
    const previous = services.brain.mainModel();
    services.db.setSetting('nim.mainModel', modelId);
    // Every NIM profile that was on the old brain (or a placeholder) follows the new one.
    const updated = profiles
      .filter((p) => p.modelId === previous || /^SET_/.test(p.modelId))
      .map((p) => p.profileId);
    for (const profileId of updated) services.db.updateModelProfile(profileId, { modelId });
    if (effort) services.db.setSetting('nim.reasoningEffort', effort);
    services.db.audit({ actor: 'user', action: 'BRAIN_MODEL_SET', target: modelId, decision: 'ALLOW', detail: `profiles updated: ${updated.join(', ') || 'none'}` });
    res.json({ ok: true, mainModel: modelId, previous, updatedProfiles: updated, brain: services.brain.status() });
  });

  /* Set the Gemini Live model id and the voice name from the UI. */
  api.post('/orchestration/voice', (req, res) => {
    const liveModelId = typeof req.body?.liveModelId === 'string' ? req.body.liveModelId.trim() : '';
    const voiceName = typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : '';
    if (!liveModelId || /^SET_/.test(liveModelId) || liveModelId.length > 200) {
      res.status(400).json({ error: 'A real Gemini Live model id is required.' });
      return;
    }
    services.db.updateModelProfile('gemini.live', { modelId: liveModelId });
    if (voiceName) services.db.setSetting('voice.voiceName', voiceName);
    services.db.audit({ actor: 'user', action: 'VOICE_MODEL_SET', target: liveModelId, decision: 'ALLOW', detail: voiceName ? `voice ${voiceName}` : 'voice unchanged' });
    res.json({ ok: true, voice: services.voice.status(), config: services.voice.config() });
  });

  api.get('/orchestration/roles', (_req, res) =>
    res.json({
      roles: ROLE_CATALOGUE.map((r) => ({
        key: r.key,
        name: r.name,
        remit: r.remit,
        allowedTools: r.allowedTools,
        verification: r.verification,
        origin: r.origin
      }))
    })
  );

  api.get('/models', (_req, res) => res.json({ profiles: services.models.status(), raw: services.models.profiles() }));
  api.post('/models/:profileId', (req, res) => {
    const parsed = ModelProfileUpdateSchema.safeParse({ ...req.body, profileId: String(req.params.profileId) });
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update.', issues: parsed.error.issues });
      return;
    }
    const { profileId, ...patch } = parsed.data;
    services.db.updateModelProfile(profileId, patch);
    services.db.audit({ actor: 'user', action: 'MODEL_PROFILE_UPDATED', target: profileId, decision: 'ALLOW' });
    res.json({ profiles: services.models.status() });
  });
  api.post('/models/:profileId/health', asyncRoute(async (req, res) => {
    const result = await services.models.healthCheck(String(req.params.profileId));
    res.json(result);
  }));

  api.get('/credentials', (_req, res) => res.json({ credentials: services.vault.list() }));
  api.post('/credentials', (req, res) => {
    const parsed = CredentialUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      // Say exactly what is wrong instead of one opaque sentence.
      res.status(400).json({
        error: 'That credential could not be stored.',
        issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`),
        hint: 'Required: an id (anything recognisable, e.g. Nvidia), a label, and the secret value.'
      });
      return;
    }
    const requestedId = parsed.data.id;
    const id = normaliseCredentialId(requestedId);
    services.vault.set(id, parsed.data.label, parsed.data.value);
    services.db.audit({ actor: 'user', action: 'CREDENTIAL_STORED', target: id, decision: 'ALLOW', detail: 'value encrypted in vault; never logged' });

    // Which profiles does this credential now satisfy? This is what turns a
    // stored key into a working provider, so the owner must see it.
    const profiles = services.models.profiles();
    const affects = profiles.filter((p) => p.credentialRef === id).map((p) => p.profileId);
    const unmatched = affects.length === 0;
    res.json({
      ok: true,
      id,
      requestedId,
      mappedFrom: id === requestedId ? undefined : requestedId,
      affects,
      detail: unmatched
        ? `Stored as "${id}", but no model profile references that id. Use ${profiles
            .map((p) => p.credentialRef)
            .filter((v, i, a) => a.indexOf(v) === i)
            .join(' / ')} or set the profile's credential ref to "${id}".`
        : `Stored as "${id}"; used by ${affects.join(', ')}.`,
      credentials: services.vault.list()
    });
  });
  api.delete('/credentials/:id', (req, res) => {
    const ok = services.vault.remove(String(req.params.id));
    services.db.audit({ actor: 'user', action: 'CREDENTIAL_REMOVED', target: String(req.params.id), decision: ok ? 'ALLOW' : 'ERROR' });
    res.json({ ok });
  });

  /* ------------------------------- MCP ------------------------------ */
  api.get('/apps/mcp', (_req, res) => res.json({ servers: services.mcp.list() }));
  api.post('/apps/mcp', (req, res) => {
    const parsed = McpRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid server registration.', issues: parsed.error.issues });
      return;
    }
    const { id } = services.mcp.register(parsed.data as never);
    res.status(201).json({ id, servers: services.mcp.list() });
  });
  api.post('/apps/mcp/discover', asyncRoute(async (_req, res) => {
    const result = await services.mcp.discover();
    res.json(result);
  }));
  api.delete('/apps/mcp/:id', asyncRoute(async (req, res) => {
    const result = await services.mcp.remove(String(req.params.id));
    if (!result.ok) {
      res.status(404).json({ ok: false, error: result.error, servers: services.mcp.list() });
      return;
    }
    res.json({ ok: true, servers: services.mcp.list() });
  }));

  api.post('/apps/mcp/:id/connect', asyncRoute(async (req, res) => {
    const result = await services.mcp.connect(String(req.params.id));
    res.json({ ...result, servers: services.mcp.list() });
  }));
  api.post('/apps/mcp/:id/health', asyncRoute(async (req, res) => {
    const result = await services.mcp.healthCheck(String(req.params.id));
    res.json({ ...result, servers: services.mcp.list() });
  }));
  api.post('/apps/mcp/:id/disconnect', asyncRoute(async (req, res) => {
    await services.mcp.disconnect(String(req.params.id));
    res.json({ ok: true, servers: services.mcp.list() });
  }));
  api.post('/apps/mcp/:id/tools/:tool', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    services.mcp.setToolEnabled(String(req.params.id), String(req.params.tool), enabled);
    res.json({ ok: true, servers: services.mcp.list() });
  });
  api.post('/apps/mcp/:id/tools/:tool/invoke', asyncRoute(async (req, res) => {
    const result = await services.mcp.invoke(String(req.params.id), String(req.params.tool), (req.body?.args ?? {}) as Record<string, unknown>, 'manual');
    res.json(result);
  }));

  /* ---------------------------- incidents --------------------------- */
  api.get('/incidents', (_req, res) => res.json({ incidents: services.incidents.list() }));
  api.post('/incidents/:id/hypothesis', (req, res) => {
    const text = String(req.body?.hypothesis ?? '').slice(0, 2000);
    if (!text) {
      res.status(400).json({ error: 'hypothesis is required.' });
      return;
    }
    services.incidents.setHypothesis(String(req.params.id), text);
    res.json({ incidents: services.incidents.list() });
  });
  api.post('/incidents/:id/verify', (req, res) => {
    const regressionTestId = String(req.body?.regressionTestId ?? '');
    const evidence = Array.isArray(req.body?.evidence) ? (req.body.evidence as string[]) : [];
    const result = services.incidents.promoteToVerified(String(req.params.id), { regressionTestId, evidence });
    res.status(result.ok ? 200 : 400).json({ ...result, incidents: services.incidents.list() });
  });

  /* ---------------------------- permissions ------------------------- */
  api.get('/permissions', (_req, res) => res.json({ grants: services.db.listGrants(), emergencyStop: services.permissions.isEmergencyStopped() }));
  api.post('/permissions', (req, res) => {
    const capabilityId = String(req.body?.capabilityId ?? '');
    const scope = String(req.body?.scope ?? 'none');
    const decision = req.body?.decision === 'DENY' ? 'DENY' : 'ALLOW';
    services.permissions.grant(capabilityId, scope, decision);
    res.json({ grants: services.db.listGrants() });
  });
  api.post('/emergency-stop', (req, res) => {
    const engage = Boolean(req.body?.engage);
    services.permissions.setEmergencyStop(engage);
    res.json({ emergencyStop: services.permissions.isEmergencyStopped() });
  });

  api.get('/audit', (_req, res) => res.json({ audit: services.db.listAudit(200) }));

  /* ------------------------------ backup ---------------------------- */
  api.post('/backup', asyncRoute(async (_req, res) => {
    const result = await services.tools.invoke({ toolId: 'backup.create', input: {}, taskId: 'manual', actor: 'user' });
    res.json(result);
  }));
  api.get('/backups', asyncRoute(async (_req, res) => {
    const result = await services.tools.invoke({ toolId: 'backup.list', input: {}, taskId: 'manual', actor: 'user' });
    res.json(result);
  }));
  api.post('/updates/stage', asyncRoute(async (_req, res) => {
    const record = await services.updates.stage();
    res.json(record);
  }));
  api.get('/updates', (_req, res) => res.json({ updates: services.updates.list() }));
  api.post('/updates/rollback', (req, res) => {
    const backupPath = String(req.body?.backupPath ?? '');
    res.json(services.updates.rollback(backupPath));
  });

  /* ------------------------------- voice ---------------------------- */
  api.get('/voice', (_req, res) => res.json({ voice: services.voice.status(), config: services.voice.config() }));
  api.post('/voice/start', asyncRoute(async (_req, res) => {
    const result = await services.voice.start();
    res.json({ ...result, voice: services.voice.status() });
  }));
  api.post('/voice/stop', asyncRoute(async (_req, res) => {
    await services.voice.stop();
    res.json({ voice: services.voice.status() });
  }));
  api.post('/voice/mute', (req, res) => {
    services.voice.setMuted(Boolean(req.body?.muted));
    res.json({ voice: services.voice.status() });
  });
  api.post('/voice/text', (req, res) => {
    const text = String(req.body?.text ?? '').slice(0, 2000);
    services.voice.sendText(text);
    res.json({ ok: true, voice: services.voice.status() });
  });

  /* ----------------------------- settings --------------------------- */
  api.get('/settings', (_req, res) => {
    res.json({
      settings: {
        'voice.voiceName': services.db.getSetting('voice.voiceName') ?? 'Charon',
        'search.provider': services.db.getSetting('search.provider'),
        'search.credentialRef': services.db.getSetting('search.credentialRef')
      }
    });
  });
  api.post('/settings', (req, res) => {
    const entries = Object.entries((req.body ?? {}) as Record<string, unknown>);
    for (const [k, v] of entries) {
      if (!/^[\w.]{2,60}$/.test(k)) continue;
      services.db.setSetting(k, String(v).slice(0, 2000));
    }
    services.db.audit({ actor: 'user', action: 'SETTINGS_UPDATED', target: Object.keys(req.body ?? {}).join(','), decision: 'ALLOW' });
    res.json({ ok: true });
  });

  app.use('/api', api);

  /* --------------------------- static web --------------------------- */
  if (fs.existsSync(services.env.webDist)) {
    /*
     * Cache policy matters more than it looks. `maxAge: '1h'` on everything meant that after a rebuild
     * the browser kept replaying the previous bundle for an hour: the server reported the new build on
     * /api/health while the window still showed the old UI (no Evolution button, old graph). Only the
     * content-hashed files under /assets are safe to cache; the entry document must never be.
     */
    app.use(
      express.static(services.env.webDist, {
        index: false,
        setHeaders: (res, filePath) => {
          const name = path.basename(filePath);
          if (/[\\/]assets[\\/]/.test(filePath) && /-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(name)) {
            // Content-addressed: the name changes whenever the bytes change.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (name === 'index.html' || name.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        }
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      try {
        const html = fs.readFileSync(path.join(services.env.webDist, 'index.html'), 'utf8');
        res.type('html').send(html.includes('</head>') ? html.replace('</head>', `${BUILD_META_TAG}\n</head>`) : html);
      } catch {
        res.sendFile(path.join(services.env.webDist, 'index.html'));
      }
    });
  } else {
    app.get('/', (_req, res) => {
      res.status(503).type('text/plain').send('The web bundle has not been built yet. Run `npm run build:web` (or `npm run build`).');
    });
  }

  return app;
}
