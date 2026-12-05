import { Db } from './db.js';
import { CredentialVault } from './vault.js';
import { PermissionService } from './permissions.js';
import { KnowledgeService } from './knowledge.js';
import { MemoryService } from './memory.js';
import { IncidentService } from './incidents.js';
import { ModelGateway } from './models.js';
import { McpService } from './mcp.js';
import { VoiceService } from './voice.js';
import { UpdateService } from './updates.js';
import { Orchestrator } from './orchestrator.js';
import { ToolGateway } from '../tools/index.js';
import type { Env } from './env.js';

export interface Services {
  env: Env;
  db: Db;
  vault: CredentialVault;
  permissions: PermissionService;
  knowledge: KnowledgeService;
  memory: MemoryService;
  incidents: IncidentService;
  models: ModelGateway;
  mcp: McpService;
  voice: VoiceService;
  updates: UpdateService;
  orchestrator: Orchestrator;
  tools: ToolGateway;
}

export function createServices(env: Env): Services {
  const db = new Db(env);
  const vault = new CredentialVault(env);
  const permissions = new PermissionService(db);
  const knowledge = new KnowledgeService(db, env);
  const memory = new MemoryService(db);
  const incidents = new IncidentService(db);
  const models = new ModelGateway(db, vault);
  const mcp = new McpService(db, env, permissions);
  const voice = new VoiceService(db, vault);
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
  const orchestrator = new Orchestrator(db, env, permissions, knowledge, memory, incidents, models, tools);
  return { env, db, vault, permissions, knowledge, memory, incidents, models, mcp, voice, updates, orchestrator, tools };
}
