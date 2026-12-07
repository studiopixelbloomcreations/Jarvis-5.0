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
import { ToolGateway } from '../tools/index.js';
import type { Env } from './env.js';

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
  const orchestrator = new Orchestrator(db, env, permissions, knowledge, memory, incidents, models, tools, brain);
  // Voice is the conversation layer; it delegates real work to the orchestrator.
  voice.attachOrchestrator(orchestrator);
  return { env, db, vault, appliedConfiguration: applied, permissions, knowledge, memory, incidents, models, brain, mcp, voice, updates, orchestrator, tools };
}
