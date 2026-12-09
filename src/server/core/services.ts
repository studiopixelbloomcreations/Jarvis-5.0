import { Db } from './db.js';
import { applyConfiguration } from './bootstrap.js';
import { CredentialVault } from './vault.js';
import { PermissionService } from './permissions.js';
import { KnowledgeService } from './knowledge.js';
import { MemoryService } from './memory.js';
import { IncidentService } from './incidents.js';
import { ModelGateway } from './models.js';
import { NemotronBrain } from './brain.js';
import { McpService } from './mcp.js';
import { VoiceService } from './voice.js';
import { UpdateService } from './updates.js';
import { Orchestrator } from './orchestrator.js';
import { buildInventory } from './artifacts.js';
import { WorkspaceWatcher } from './watcher.js';
import { KnowledgeIntelligence } from './intelligence.js';
import { ToolGateway } from '../tools/index.js';
import { FailureMemory } from './failures.js';
import { AgentRegistry } from './agentRegistry.js';
import { SkillEngine } from './skills.js';
import { RecoveryEngine } from './recovery.js';
import type { Env } from './env.js';
import { logger } from './logging.js';

export interface Services {
  env: Env;
  /** Result of applying the central configuration to persisted state. */
  appliedConfiguration?: { applied: string[]; notes: string[] };
  db: Db;
  vault: CredentialVault;
  permissions: PermissionService;
  knowledge: KnowledgeService;
  memory: MemoryService;
  incidents: IncidentService;
  models: ModelGateway;
  brain: NemotronBrain;
  mcp: McpService;
  voice: VoiceService;
  updates: UpdateService;
  orchestrator: Orchestrator;
  tools: ToolGateway;
  failures: FailureMemory;
  agents: AgentRegistry;
  skills: SkillEngine;
  recovery: RecoveryEngine;
  watcher: WorkspaceWatcher;
  intelligence: KnowledgeIntelligence;
}

export function createServices(env: Env): Services {
  const db = new Db(env);
  const vault = new CredentialVault(env);
  // Central configuration → runtime state (model ids, base URLs, voice name,
  // dev credential bootstrap). Runs before any subsystem is used.
  const applied = applyConfiguration(db, vault, env.config);
  const permissions = new PermissionService(db);
  const knowledge = new KnowledgeService(db, env);
  const memory = new MemoryService(db);
  const incidents = new IncidentService(db);
  const models = new ModelGateway(db, vault);
  // The single central brain: one model, one credential, all agent roles.
  const brain = new NemotronBrain(db, models, env.config);
  const mcp = new McpService(db, env, permissions);
  const voice = new VoiceService(db, vault, models);
  const updates = new UpdateService(db, env);
  const tools = new ToolGateway({
    db,
    env,
    permissions,
    knowledge,
    memory,
    incidents,
    resolveCredential: (ref: string) => vault.resolve(ref)
  });
  const failures = new FailureMemory(db);
  const agents = new AgentRegistry(db, models, tools, failures, brain.profileId());
  agents.bootstrap();
  const skills = new SkillEngine(db, env, tools, failures);
  const recovery = new RecoveryEngine(db, failures, {
    maxAttempts: Math.max(1, env.config.orchestration.agentMaxRetries ?? 3),
    baseDelayMs: 3000,
    tickMs: 15_000
  });
  const orchestrator = new Orchestrator(db, env, permissions, knowledge, memory, incidents, models, tools, brain, failures);
  // Voice is the conversation layer; it delegates real work to the orchestrator.
  voice.attachOrchestrator(orchestrator);
  // The Live model is verified with a real handshake, never with the generic catalogue.
  models.setLiveProbe(() => voice.probeLive());
  const intelligence = new KnowledgeIntelligence(db, env, models, knowledge);
  // Filesystem monitoring feeds the persistent queue; queued notes become AI work.
  const watcher = new WorkspaceWatcher(db, env, knowledge, {
    debounceMs: env.config.knowledge.watchDebounceMs,
    reconcileMs: env.config.knowledge.watchReconcileMs,
    onQueued: (noteId) => {
      if (!noteId || !intelligence.enabled()) return;
      void intelligence.processQueue(1).catch((err) => logger.warn('queue drain failed', { error: (err as Error).message }));
    }
  });
  // The inventory report reads all four registries, which only createServices holds.
  orchestrator.setInventoryProvider(() => buildInventory({ tools, skills, agents, failures }));
  return { env, db, vault, appliedConfiguration: applied, permissions, knowledge, memory, incidents, models, brain, mcp, voice, updates, orchestrator, tools, watcher, intelligence, failures, agents, skills, recovery };
}
