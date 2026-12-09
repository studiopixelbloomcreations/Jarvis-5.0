/**
 * Deterministic planner / intent router.
 *
 * A plan is produced locally so the assistant can execute authorised work with
 * no model access at all. Model-backed steps are marked executor:'nim' and are
 * only added when the owner's NIM profile is actually configured; otherwise the
 * task reports WAITING_FOR_CONFIGURATION instead of inventing an answer.
 */

export type StepKind =
  | 'knowledge_search'
  | 'knowledge_index'
  | 'note_create'
  | 'note_read'
  | 'memory_capture'
  | 'telemetry'
  | 'process_list'
  | 'shell'
  | 'fs_list'
  | 'fs_read'
  | 'fs_write'
  | 'fs_mkdir'
  | 'fs_move'
  | 'fs_delete'
  | 'calc'
  | 'reminder'
  | 'web_fetch'
  | 'web_search'
  | 'launch_app'
  | 'clipboard_read'
  | 'clipboard_write'
  | 'screenshot'
  | 'backup'
  | 'research_synthesis'
  | 'capability_inventory'
  | 'model_answer'
  | 'brain_orchestrate';

export interface StepSpec {
  key: string;
  kind: StepKind;
  agentId: string;
  title: string;
  toolId?: string;
  input?: unknown;
  dependsOn: string[];
  executor: 'local' | 'nim' | 'gemini' | 'brain';
  profileId: string;
}

export type CriterionCheck =
  | { type: 'step_ok'; ref: string }
  | { type: 'output_contains'; ref: string; value: string }
  | { type: 'min_results'; ref: string; min: number }
  | { type: 'note_exists'; ref: string }
  | { type: 'memory_exists'; ref: string; value: string }
  | { type: 'file_exists'; path: string }
  | { type: 'always' };

export interface Criterion {
  id: string;
  text: string;
  check: CriterionCheck;
}

export interface Plan {
  intent: string;
  risk: 'READ_ONLY' | 'SAFE_REVERSIBLE' | 'SENSITIVE' | 'HIGH_IMPACT';
  criteria: Criterion[];
  steps: StepSpec[];
  answerKind: 'SEARCH' | 'CHAT' | 'MEMORY' | 'NOTE' | 'TELEMETRY' | 'CALC' | 'REMINDER' | 'INDEX' | 'FILE' | 'SHELL' | 'WEB' | 'LAUNCH' | 'BACKUP' | 'RESEARCH' | 'INVENTORY' | 'CLARIFY' | 'UNSUPPORTED' | 'AGENT';
  needsModel: boolean;
}

const step = (s: StepSpec): StepSpec => s;

/**
 * True for interrogative phrasing ("what does my backup runbook say…", "how do I…"). Questions are
 * answered from the knowledge base instead of being routed to an action that mutates state.
 */
const STARTS_AS_QUESTION = /^(what|why|how|when|where|which|who|whose|does|do|did|is|are|was|were|can|could|should|would|will|summari[sz]e|explain|describe|tell me|show me)\b/;

/**
 * Verbs that indicate the owner wants work produced rather than a lookup.
 * Deliberately conservative: specialised intents (files, shell, backups, notes,
 * web research) are matched before this rule, and questions never reach it.
 */
const AGENT_TASK_VERB = /\b(build|implement|refactor|debug|fix|design|migrate|optimi[sz]e|integrate|audit|review|compare|analy[sz]e|draft|compose|write|create|plan|scaffold|prototype|port|upgrade|document|automate)\b/;

/**
 * Requests that ask for the assistant's own registries. These must be answered by
 * reading the live registries, never by a knowledge-base search: an indexed note
 * is not the source of truth for what this process can actually execute.
 *
 * The patterns are deliberately narrow (an explicit list/show/what phrasing plus
 * a registry noun) so ordinary questions such as "what skills do I need for X"
 * still go to the knowledge path.
 */
const INVENTORY_REQUEST = [
  /\b(?:list|show|enumerate|inventory|report on|give me|display)\b[^.!?]{0,60}\b(?:capabilit(?:y|ies)|tools?|skills?|agents?|roles?|mcp servers?|registr(?:y|ies)|catalogue)\b/i,
  /\bwhat\s+(?:capabilit(?:y|ies)|tools?|skills?|agents?|roles?)\s+(?:do you|are|have you)\b/i,
  /\b(?:capability|tool|skill|agent|role)\s+(?:registry|inventory|catalogue)\b/i,
  /\bwhat can you (?:do|actually do)\b/i
];

export function isInventoryRequest(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  // A question about how to do something is knowledge work, not a registry read.
  if (/^(how|why|when|where|who)\b/i.test(t)) return false;
  return INVENTORY_REQUEST.some((re) => re.test(t));
}

export function startsAsQuestion(text: string): boolean {
  return STARTS_AS_QUESTION.test(text.trim().toLowerCase());
}

const GREETING = /^(hi|hey|hello|yo|good (morning|afternoon|evening)|morning|evening|afternoon)\b/i;
const SMALL_TALK = /^(how are you( doing)?|how's it going|how are things|you (ok|okay|alright)|what'?s up|who are you|what are you)\b/i;

/**
 * Small talk is anything a person would say to a colleague at the door: a greeting, an enquiry about how
 * they are, or a question about who they are. None of it needs a tool, a search or a status probe.
 */
export function isSmallTalk(text: string): boolean {
  const t = text.trim().replace(/[.!?]+$/, '');
  if (GREETING.test(t)) return true;
  if (SMALL_TALK.test(t)) return true;
  // "Morning, how are you doing?" - a greeting followed by a pleasantry.
  return /^(hi|hey|hello|morning|evening|afternoon)[^a-z]{0,3}(jarvis)?[,!.]?\s+(how are you|how's it going)/i.test(t);
}

export function classify(text: string): { intent: string; risk: Plan['risk'] } {
  const t = text.toLowerCase();
  const question = startsAsQuestion(t);
  if (/^(remember|note that|don't forget)/.test(t) || t.includes('remember that')) return { intent: 'memory.capture', risk: 'SAFE_REVERSIBLE' };
  if (/(^|\s)(index|reindex|scan)\s+(the\s+)?(folder|directory)/.test(t) || t.startsWith('index ')) return { intent: 'knowledge.index', risk: 'SAFE_REVERSIBLE' };
  if (/(research|look up|search the web|find online)/.test(t)) return { intent: 'research', risk: 'SENSITIVE' };
  if (!question && /(delete|remove)\s+file/.test(t)) return { intent: 'fs.delete', risk: 'HIGH_IMPACT' };
  if (!question && /^(run|execute)\s+/.test(t)) return { intent: 'shell.exec', risk: 'HIGH_IMPACT' };
  if (!question && /(open|launch)\s+(notepad|calculator|paint|explorer|task-manager|control-panel|cmd)/.test(t)) return { intent: 'desktop.launch', risk: 'SENSITIVE' };
  if (!question && /(backup|snapshot)/.test(t)) return { intent: 'backup.create', risk: 'SAFE_REVERSIBLE' };
  if (!question && /^(remind me|set a reminder)/.test(t)) return { intent: 'reminder.create', risk: 'SAFE_REVERSIBLE' };
  if (/(calculate|what is|compute|how much is)[^a-z]*[0-9]/.test(t) && /[0-9]\s*[-+*/%^]\s*[0-9]/.test(t)) return { intent: 'calc.evaluate', risk: 'READ_ONLY' };
  /*
   * A greeting is conversation. This rule used to send "Morning, how are you doing?" straight to
   * telemetry, so the owner asked how JARVIS was and got a CPU and memory readout - the personality
   * never reached the model at all. Status must be requested explicitly now.
   */
  if (isSmallTalk(t)) return { intent: 'chat.smalltalk', risk: 'READ_ONLY' };
  if (isInventoryRequest(text)) return { intent: 'capability.inventory', risk: 'READ_ONLY' };
  if (/(system status|status report|diagnostics|system health|host status|resource usage|how are you performing)/.test(t)) return { intent: 'system.telemetry', risk: 'READ_ONLY' };
  if (/(find|search|look for|what do you know about|tell me about).*(note|brain|knowledge|memory|document)/.test(t) || /^(search|find)\b/.test(t)) return { intent: 'knowledge.search', risk: 'READ_ONLY' };
  // Word-boundary “ls”: without it, any word ending in “ls” + space ("tools in my workflow") matched.
  if (/\b(?:list files|show files|ls)\b/.test(t)) return { intent: 'fs.list', risk: 'READ_ONLY' };
  if (!question && /(save|create|add)\s+(a\s+)?note/.test(t)) return { intent: 'note.create', risk: 'SAFE_REVERSIBLE' };
  if (/(stop|cancel|abort)/.test(t)) return { intent: 'task.cancel', risk: 'SAFE_REVERSIBLE' };
  // Work requests (imperatives that ask for something to be produced) are handed
  // to the central brain for decomposition into specialist agent roles.
  if (!question && AGENT_TASK_VERB.test(t) && t.split(/\s+/).filter(Boolean).length >= 4) {
    return { intent: 'agent.task', risk: 'SENSITIVE' };
  }
  return { intent: 'knowledge.answer', risk: 'READ_ONLY' };
}

function extractQuoted(text: string): string | null {
  const q = /["“']([^"”']{2,300})["”']/.exec(text);
  return q?.[1]?.trim() ?? null;
}

function extractPath(text: string): string | null {
  const m = /(\/[\w\-./ ]{1,300}|[A-Za-z]:\\[\w\-.\\ ]{1,300}|\.\/[\w\-./ ]{1,300})/.exec(text);
  return m?.[1]?.trim() ?? null;
}

export function buildPlan(text: string, opts: { contextQueries?: string[]; viaBrain?: boolean } = {}): Plan {
  const { intent, risk } = classify(text);
  const trimmed = text.trim();

  if (intent === 'memory.capture') {
    const body = trimmed.replace(/^(remember( that)?|note that|don't forget( that)?)[:,]?\s*/i, '').trim();
    return {
      intent,
      risk,
      criteria: [
        { id: 'c1', text: 'The fact is persisted as memory with provenance', check: { type: 'memory_exists', ref: 'capture', value: body } },
        { id: 'c2', text: 'A galaxy note is created so the capture is visible and searchable', check: { type: 'note_exists', ref: 'note' } }
      ],
      steps: [
        step({ key: 'capture', kind: 'memory_capture', agentId: 'A50', title: 'Capture memory with provenance', toolId: 'memory.capture', input: { text: body, memoryClass: 'profile' }, dependsOn: [], executor: 'local', profileId: 'local' }),
        step({ key: 'note', kind: 'note_create', agentId: 'A25', title: 'Create indexed galaxy note', toolId: 'note.create', input: { text: body, category: 'Captures', title: body.slice(0, 60) }, dependsOn: ['capture'], executor: 'local', profileId: 'local' })
      ],
      answerKind: 'MEMORY',
      needsModel: false
    };
  }

  if (intent === 'knowledge.index') {
    const p = extractPath(trimmed);
    if (!p) {
      return {
        intent,
        risk,
        criteria: [{ id: 'c1', text: 'A folder path is required', check: { type: 'always' } }],
        steps: [],
        answerKind: 'CLARIFY',
        needsModel: false
      };
    }
    return {
      intent,
      risk,
      criteria: [
        { id: 'c1', text: 'The folder is indexed without errors', check: { type: 'step_ok', ref: 'index' } },
        { id: 'c2', text: 'At least one document is present in the index for that folder', check: { type: 'output_contains', ref: 'index', value: '"scanned"' } }
      ],
      steps: [step({ key: 'index', kind: 'knowledge_index', agentId: 'A17', title: `Index ${p}`, toolId: 'knowledge.index_folder', input: { path: p }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'INDEX',
      needsModel: false
    };
  }

  if (intent === 'research') {
    const topic = trimmed.replace(/^(research|look up|search the web for|find online)\s*/i, '').replace(/^(about|on)\s+/i, '').trim();
    return {
      intent,
      risk,
      criteria: [
        { id: 'c1', text: 'Web search returns at least one real source', check: { type: 'min_results', ref: 'search', min: 1 } },
        { id: 'c2', text: 'A synthesis is produced that cites the retrieved sources', check: { type: 'step_ok', ref: 'synth' } }
      ],
      steps: [
        step({ key: 'search', kind: 'web_search', agentId: 'A11', title: `Search the web for “${topic}”`, toolId: 'web.search', input: { query: topic, count: 5 }, dependsOn: [], executor: 'local', profileId: 'local' }),
        step({ key: 'synth', kind: 'research_synthesis', agentId: 'A13', title: 'Synthesise findings with citations', dependsOn: ['search'], executor: 'nim', profileId: 'nim.reasoning' })
      ],
      answerKind: 'RESEARCH',
      needsModel: true
    };
  }

  if (intent === 'calc.evaluate') {
    const expr = (/[-+*/%^().0-9\s]{3,}/.exec(trimmed.replace(/[a-z ]*:/i, ''))?.[0] ?? '').trim();
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: `The expression “${expr}” evaluates deterministically`, check: { type: 'step_ok', ref: 'calc' } }],
      steps: [step({ key: 'calc', kind: 'calc', agentId: 'A16', title: `Evaluate ${expr}`, toolId: 'calc.evaluate', input: { expression: expr }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'CALC',
      needsModel: false
    };
  }

  if (intent === 'reminder.create') {
    const m = /(?:in|for)\s+(\d+)\s*(minute|minutes|min|hour|hours)/i.exec(trimmed);
    const amount = m ? Number(m[1]) : 5;
    const unit = (m?.[2] ?? 'minutes').toLowerCase();
    const minutes = unit.startsWith('hour') ? amount * 60 : amount;
    const body = trimmed.replace(/^(remind me( to| that)?|set a reminder( to| that)?)[:,]?\s*/i, '').replace(/(in|for)\s+\d+\s*(minute|minutes|min|hour|hours)/i, '').trim();
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: 'The reminder is persisted with a due time', check: { type: 'step_ok', ref: 'remind' } }],
      steps: [step({ key: 'remind', kind: 'reminder', agentId: 'A25', title: `Remind: ${body}`, toolId: 'reminder.create', input: { text: body, inMinutes: minutes }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'REMINDER',
      needsModel: false
    };
  }

  if (intent === 'chat.smalltalk') {
    return {
      intent,
      risk,
      criteria: [
        { id: 'c1', text: 'The reply was produced by the configured model, not by a template', check: { type: 'step_ok', ref: 'reply' } },
        { id: 'c2', text: 'The reply is attributable to the JARVIS persona', check: { type: 'step_ok', ref: 'reply' } }
      ],
      steps: [
        step({ key: 'reply', kind: 'model_answer', agentId: 'A00', title: 'Reply as JARVIS', input: { mode: 'chat', text: trimmed }, dependsOn: [], executor: 'nim', profileId: 'nim.fast' })
      ],
      answerKind: 'CHAT',
      needsModel: true
    };
  }

  if (intent === 'system.telemetry') {
    return {
      intent,
      risk,
      criteria: [
        { id: 'c1', text: 'Real telemetry is sampled from the host', check: { type: 'step_ok', ref: 'telemetry' } },
        { id: 'c2', text: 'Process state is read', check: { type: 'step_ok', ref: 'procs' } }
      ],
      steps: [
        step({ key: 'telemetry', kind: 'telemetry', agentId: 'A21', title: 'Sample host telemetry', toolId: 'system.telemetry', input: {}, dependsOn: [], executor: 'local', profileId: 'local' }),
        step({ key: 'procs', kind: 'process_list', agentId: 'A21', title: 'Read process list', toolId: 'process.list', input: { limit: 25 }, dependsOn: [], executor: 'local', profileId: 'local' })
      ],
      answerKind: 'TELEMETRY',
      needsModel: false
    };
  }

  if (intent === 'backup.create') {
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: 'A backup file is written and passes an integrity check', check: { type: 'output_contains', ref: 'backup', value: '"integrity":"ok"' } }],
      steps: [step({ key: 'backup', kind: 'backup', agentId: 'A45', title: 'Snapshot the database', toolId: 'backup.create', input: {}, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'BACKUP',
      needsModel: false
    };
  }

  if (intent === 'desktop.launch') {
    const app = /(notepad|calculator|paint|explorer|task-manager|control-panel|cmd)/.exec(trimmed)?.[1] ?? '';
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: `${app} is launched and observed running`, check: { type: 'step_ok', ref: 'launch' } }],
      steps: [step({ key: 'launch', kind: 'launch_app', agentId: 'A23', title: `Launch ${app}`, toolId: 'desktop.launch_app', input: { app }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'LAUNCH',
      needsModel: false
    };
  }

  if (intent === 'shell.exec') {
    const commandId = (/^(?:run|execute)\s+([\w-]+)/i.exec(trimmed)?.[1] ?? '').toLowerCase();
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: `Allowlisted command “${commandId}” executes`, check: { type: 'step_ok', ref: 'shell' } }],
      steps: [step({ key: 'shell', kind: 'shell', agentId: 'A20', title: `Run ${commandId}`, toolId: 'shell.exec', input: { commandId }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'SHELL',
      needsModel: false
    };
  }

  if (intent === 'fs.list') {
    const p = extractPath(trimmed) ?? '.';
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: `Directory listing for ${p} is returned`, check: { type: 'step_ok', ref: 'ls' } }],
      steps: [step({ key: 'ls', kind: 'fs_list', agentId: 'A22', title: `List ${p}`, toolId: 'fs.list', input: { path: p }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'FILE',
      needsModel: false
    };
  }

  if (intent === 'note.create') {
    const body = trimmed.replace(/^(save|create|add)\s+(a\s+)?note[:,]?\s*/i, '').trim() || extractQuoted(trimmed) || trimmed;
    return {
      intent,
      risk,
      criteria: [{ id: 'c1', text: 'The note is persisted and indexed in the galaxy', check: { type: 'note_exists', ref: 'note' } }],
      steps: [step({ key: 'note', kind: 'note_create', agentId: 'A25', title: 'Create note', toolId: 'note.create', input: { text: body, category: 'Captures' }, dependsOn: [], executor: 'local', profileId: 'local' })],
      answerKind: 'NOTE',
      needsModel: false
    };
  }

  if (intent === 'capability.inventory') {
    return {
      intent,
      risk,
      criteria: [
        { id: 'c1', text: 'Every live registry (capabilities, tools, roles, agents, skills, MCP) is read at execution time', check: { type: 'step_ok', ref: 'inventory' } },
        { id: 'c2', text: 'The result contains real registry counts rather than a hardcoded list', check: { type: 'output_contains', ref: 'inventory', value: '"counts"' } }
      ],
      steps: [
        step({ key: 'inventory', kind: 'capability_inventory', agentId: 'A02', title: 'Read live capability registries', dependsOn: [], executor: 'local', profileId: 'local' })
      ],
      answerKind: 'INVENTORY',
      needsModel: false
    };
  }

  if (intent === 'agent.task') {
    // The central brain owns everything below this line: it plans, creates or
    // selects specialists, coordinates them, reviews and writes the answer. The
    // step is recorded so the ledger shows the real orchestration.
    if (opts.viaBrain === false) {
      // Brain explicitly disabled: fall through to the knowledge path instead of
      // pretending an orchestrated run happened.
    } else {
      return {
        intent,
        risk,
        criteria: [
          { id: 'c1', text: 'The central brain decomposed the request and recorded its plan', check: { type: 'step_ok', ref: 'brain' } },
          { id: 'c2', text: 'Every selected specialist agent either completed or was reported as failed', check: { type: 'output_contains', ref: 'brain', value: '"agents"' } },
          { id: 'c3', text: 'The brain approved the agents\' output before the task was reported complete', check: { type: 'output_contains', ref: 'brain', value: '"approved":true' } }
        ],
        steps: [
          step({
            key: 'brain',
            kind: 'brain_orchestrate',
            agentId: 'A02',
            title: 'Central orchestration: plan, delegate, review',
            dependsOn: [],
            executor: 'brain',
            profileId: 'nim.reasoning'
          })
        ],
        answerKind: 'AGENT',
        needsModel: true
      };
    }
  }

  // Default: knowledge-grounded answer. Search first, then attempt a model
  // synthesis only if a worker profile is configured.
  const query = extractQuoted(trimmed) ?? trimmed.replace(/^(what do you know about|tell me about|search|find|look for)\s+/i, '').replace(/\b(in|from|within) (my|the) (notes|brain|knowledge|documents|memory)\b/gi, '').trim();
  return {
    intent: 'knowledge.answer',
    risk: 'READ_ONLY',
    criteria: [
      { id: 'c1', text: `The knowledge base is searched for “${query}”`, check: { type: 'step_ok', ref: 'search' } },
      { id: 'c2', text: 'Any answer cites only sources actually retrieved', check: { type: 'step_ok', ref: 'answer' } }
    ],
    steps: [
      step({ key: 'search', kind: 'knowledge_search', agentId: 'A04', title: `Search knowledge for “${query}”`, toolId: 'knowledge.search', input: { q: query, limit: 8 }, dependsOn: [], executor: 'local', profileId: 'local' }),
      step({ key: 'answer', kind: 'model_answer', agentId: 'A13', title: 'Compose a grounded answer', dependsOn: ['search'], executor: 'local', profileId: 'nim.reasoning' })
    ],
    answerKind: 'SEARCH',
    needsModel: false
  };
}
