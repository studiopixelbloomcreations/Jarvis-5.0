import crypto from 'node:crypto';
import type { ContradictionRow, Db, IntelligenceRow, NoteRow } from './db.js';
import type { Env } from './env.js';
import type { ModelGateway } from './models.js';
import type { KnowledgeService } from './knowledge.js';
import { bus } from './events.js';
import { logger } from './logging.js';

/* ------------------------------------------------------------------ */
/* Shapes                                                              */
/* ------------------------------------------------------------------ */

export interface NoteAnalysis {
  subject: string;
  summary: string;
  concepts: string[];
  entities: Array<{ name: string; type: string }>;
  dates: string[];
  topics: string[];
  categories: string[];
  tags: string[];
  facts: string[];
  decisions: string[];
  tasks: string[];
  relationships: Array<{ title: string; relation: string; reason?: string }>;
  contradictions: Array<{ noteTitle: string; claim: string; otherClaim?: string }>;
  confidence: number;
  sourceRefs: string[];
}

export interface ValidationResult {
  approved: boolean;
  issues: string[];
  rejectedRelationships: string[];
  droppedClaims: string[];
  confidence: number;
  note?: string;
  /** Non-fatal fixes the validator applied instead of rejecting the analysis. */
  corrections?: { entityTypes: Record<string, string> };
}

export interface ProcessResult {
  noteId: string;
  status: 'VALIDATED' | 'REJECTED' | 'FAILED';
  detail: string;
  analysis?: NoteAnalysis;
  validation?: ValidationResult;
  latencyMs: number;
}

export interface IntelligenceStatus {
  enabled: boolean;
  modelId: string;
  profileId: string;
  analysed: number;
  validated: number;
  rejected: number;
  failed: number;
  pending: number;
  contradictions: number;
  lastRunAt: string | null;
  lastError: string | null;
}

/** The model is configured once and is never swapped silently. */
const ANALYST_PROFILE = 'nim.reasoning';
const VALIDATOR_PROFILE = 'nim.reasoning';
const ANALYSIS_MAX_TOKENS = 2200;
const VALIDATION_MAX_TOKENS = 1600;
const MAX_NOTE_CHARS = 12_000;

const ANALYSIS_SYSTEM = `You are the knowledge analysis stage of J.A.R.V.I.S. 5.0, running on NVIDIA Nemotron.
You read exactly one note and return structured knowledge as a single JSON object. No prose, no fence.
Schema (all fields required; use empty arrays where the note supports nothing):
{"subject":"","summary":"","concepts":[],"entities":[{"name":"","type":"person|organisation|place|product|concept"}],
 "dates":[],"topics":[],"categories":[],"tags":[],"facts":[],"decisions":[],"tasks":[],
 "relationships":[{"title":"","relation":"","reason":""}],
 "contradictions":[{"noteTitle":"","claim":"","otherClaim":""}],
 "confidence":0.0,"sourceRefs":[]}
Rules:
- Every [[Wikilink]] in the note MUST appear in "relationships" using that exact title, with a reason quoted from the note.
- A relationship may only name a title listed under KNOWN NOTE TITLES.
- Prefer at most 6 facts, 5 concepts, 5 entities, 4 topics, 6 tags; keep every string under 200 characters.
- "facts" are atomic assertions stated in the note. "decisions" only where the note records a decision.
- "contradictions" only where the note states a quantity or date that plausibly conflicts with another note.
- "sourceRefs" are verbatim fragments (<=120 chars) from the note that justify the summary.
- Never invent names, dates or numbers that are not in the note.`;

const VALIDATION_SYSTEM = `You are the validation stage of J.A.R.V.I.S. 5.0, running on NVIDIA Nemotron.
You receive a note and a proposed structured analysis of it. You are the authority that decides whether
the analysis may be persisted, but you are not permitted to discard knowledge that the note supports.
Rules:
- Reject (approved=false) only for fabricated content: a fact, entity, date or relationship the note
  does not support, or a relationship naming a title outside KNOWN NOTE TITLES, or a contradiction whose
  two claims are not about the same quantity and context.
- CORRECT instead of rejecting when the content is supported but classified wrongly: an entity whose
  type label is wrong (for example a project labelled "organisation") belongs in corrections, not in issues.
  A different estimate, a different date or a different scope is NOT a contradiction.
- Reply with a single JSON object and nothing else:
  {"approved":bool,"issues":["..."],"corrections":{"entityTypes":{"<entity name>":"<correct type>"}},
   "rejectedRelationships":["title"],"droppedClaims":["claim"],"confidence":0.0}
  Entity types must be one of: person, organisation, place, product, project, concept, document.`;

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

export class KnowledgeIntelligence {
  private lastError: string | null = null;
  private lastRunAt: string | null = null;

  constructor(
    private readonly db: Db,
    private readonly env: Env,
    private readonly models: ModelGateway,
    private readonly knowledge: KnowledgeService
  ) {}

  status(): IntelligenceStatus {
    const all = this.db.listIntelligence(5000);
    const contradictions = this.db.listContradictions(5000);
    return {
      enabled: this.enabled(),
      modelId: this.models.profile(ANALYST_PROFILE).modelId,
      profileId: ANALYST_PROFILE,
      analysed: all.length,
      validated: all.filter((r) => r.status === 'VALIDATED').length,
      rejected: all.filter((r) => r.status === 'REJECTED').length,
      failed: all.filter((r) => r.status === 'FAILED').length,
      pending: this.db.queueStats().pending,
      contradictions: contradictions.filter((c) => c.status === 'CONTRADICTION').length,
      lastRunAt: this.lastRunAt,
      lastError: this.lastError
    };
  }

  enabled(): boolean {
    return this.db.getSetting('intelligence.enabled') !== 'false';
  }

  setEnabled(on: boolean): void {
    this.db.setSetting('intelligence.enabled', on ? 'true' : 'false');
    this.db.audit({ actor: 'user', action: on ? 'INTELLIGENCE_ENABLED' : 'INTELLIGENCE_DISABLED', target: 'knowledge', decision: 'ALLOW' });
  }

  /**
   * Processes one note end to end: analysis, validation, persistence. Every provider call is
   * written to `ai_runs`, and a failure is recorded as FAILED — never as success.
   */
  async processNote(note: NoteRow): Promise<ProcessResult> {
    const started = Date.now();
    if (!this.enabled()) {
      return { noteId: note.id, status: 'FAILED', detail: 'Knowledge intelligence is disabled.', latencyMs: 0 };
    }
    const previous = this.db.getIntelligence(note.id);
    if (previous && previous.contentHash === note.contentHash && previous.status === 'VALIDATED') {
      return { noteId: note.id, status: 'VALIDATED', detail: 'Already validated for this content hash; no model call made.', latencyMs: 0, analysis: this.toAnalysis(previous) };
    }

    const knownTitles = this.db.listNotes(5000).map((n) => n.title).filter((t) => t && t !== note.title);

    /* ---- stage 1: analysis ---- */
    let analysis: NoteAnalysis;
    try {
      const raw = await this.callJson(
        ANALYST_PROFILE,
        ANALYSIS_SYSTEM,
        [
          `NOTE TITLE: ${note.title}`,
          `CATEGORY: ${note.category}`,
          `TAGS: ${note.tags || '(none)'}`,
          'KNOWN NOTE TITLES:',
          knownTitles.slice(0, 400).map((t) => `- ${t}`).join('\n') || '- (none)',
          'NOTE TEXT:',
          note.content.slice(0, MAX_NOTE_CHARS)
        ].join('\n'),
        ANALYSIS_MAX_TOKENS,
        note.id,
        'analysis',
        'none'
      );
      analysis = this.coerceAnalysis(raw, note);
    } catch (err) {
      const detail = (err as Error).message;
      this.lastError = detail;
      this.persistFailure(note, detail);
      return { noteId: note.id, status: 'FAILED', detail, latencyMs: Date.now() - started };
    }

    /* ---- stage 2: validation by the central brain ---- */
    let validation: ValidationResult;
    try {
      const raw = await this.callJson(
        VALIDATOR_PROFILE,
        VALIDATION_SYSTEM,
        [
          `NOTE TITLE: ${note.title}`,
          'KNOWN NOTE TITLES:',
          knownTitles.slice(0, 400).map((t) => `- ${t}`).join('\n') || '- (none)',
          'NOTE TEXT:',
          note.content.slice(0, MAX_NOTE_CHARS),
          'PROPOSED ANALYSIS:',
          JSON.stringify(analysis)
        ].join('\n'),
        VALIDATION_MAX_TOKENS,
        note.id,
        'validation',
        'low'
      );
      validation = this.coerceValidation(raw);
    } catch (err) {
      const detail = `Validation call failed: ${(err as Error).message}`;
      this.lastError = detail;
      this.persistFailure(note, detail);
      return { noteId: note.id, status: 'FAILED', detail, latencyMs: Date.now() - started };
    }

    /* ---- stage 3: reference + relationship checking (deterministic) ---- */
    const titleIndex = new Map(this.db.listNotes(5000).map((n) => [normaliseTitle(n.title), n]));
    const keptRelationships = analysis.relationships.filter((rel) => {
      const target = titleIndex.get(normaliseTitle(rel.title));
      if (!target || target.id === note.id) {
        validation.droppedClaims.push(`relationship to "${rel.title}" (no such note)`);
        return false;
      }
      if (validation.rejectedRelationships.some((t) => normaliseTitle(t) === normaliseTitle(rel.title))) return false;
      return true;
    });
    const keptContradictions = analysis.contradictions.filter((c) => {
      const target = titleIndex.get(normaliseTitle(c.noteTitle));
      return Boolean(target) && target!.id !== note.id;
    });

    // Apply the validator's corrections rather than discarding supported knowledge.
    const corrections = validation.corrections?.entityTypes ?? {};
    const correctedEntities = analysis.entities.map((entity) => {
      const fix = corrections[entity.name];
      return fix ? { ...entity, type: normaliseEntityType(fix) } : entity;
    });
    const correctedCount = Object.keys(corrections).length;

    const status: IntelligenceRow['status'] = validation.approved ? 'VALIDATED' : 'REJECTED';
    const row: IntelligenceRow = {
      noteId: note.id,
      contentHash: note.contentHash,
      modelId: this.models.profile(ANALYST_PROFILE).modelId,
      subject: analysis.subject,
      summary: analysis.summary,
      concepts: analysis.concepts,
      entities: correctedEntities,
      dates: analysis.dates,
      topics: analysis.topics,
      tags: analysis.tags,
      facts: analysis.facts,
      decisions: analysis.decisions,
      tasks: analysis.tasks,
      relationships: keptRelationships,
      contradictionCandidates: keptContradictions,
      confidence: Math.min(analysis.confidence, validation.confidence || analysis.confidence),
      sourceRefs: analysis.sourceRefs,
      validation: { ...validation, correctedEntities: correctedCount, droppedRelationships: validation.droppedClaims.filter((c) => c.startsWith('relationship')) },
      status,
      analysedAt: new Date().toISOString(),
      validatedAt: new Date().toISOString(),
      validatorModel: this.models.profile(VALIDATOR_PROFILE).modelId
    };
    this.db.saveIntelligence(row);
    this.lastRunAt = row.analysedAt;
    this.lastError = null;
    this.db.audit({
      actor: 'agent',
      action: 'KNOWLEDGE_ANALYSED',
      target: note.id,
      decision: validation.approved ? 'ALLOW' : 'DENY',
      detail: `${row.modelId}; ${keptRelationships.length} relationship(s) kept, ${validation.droppedClaims.length} dropped`
    });
    bus.publish({ type: 'knowledge.intelligence', payload: { noteId: note.id, status, confidence: row.confidence } });

    return {
      noteId: note.id,
      status,
      detail: validation.approved
        ? `Validated: ${keptRelationships.length} relationship(s), confidence ${row.confidence.toFixed(2)}.`
        : `Rejected by the validator: ${validation.issues.join('; ') || 'no reason given'}`,
      analysis,
      validation,
      latencyMs: Date.now() - started
    };
  }

  /**
   * Drains the persistent queue, one note at a time. Returns real counts; a model failure is
   * reported as a failure and the item is retried later (up to 3 attempts).
   */
  async processQueue(limit = 5): Promise<{ processed: number; failed: number; results: ProcessResult[] }> {
    const results: ProcessResult[] = [];
    let failed = 0;
    for (let i = 0; i < limit; i += 1) {
      const item = this.db.claimNextQueueItem();
      if (!item) break;
      if (item.op === 'DELETE') {
        if (item.noteId) this.db.deleteIntelligence(item.noteId);
        this.db.finishQueueItem(item.id, 'DONE');
        continue;
      }
      const note = this.db.getNoteByPath(item.path);
      if (!note) {
        this.db.finishQueueItem(item.id, 'FAILED', 'note not in the index after re-index');
        continue;
      }
      const result = await this.processNote(note);
      results.push(result);
      if (result.status === 'FAILED') {
        failed += 1;
        const state = item.attempts >= 3 ? 'FAILED' : 'PENDING';
        this.db.finishQueueItem(item.id, state, result.detail.slice(0, 400));
      } else {
        this.db.finishQueueItem(item.id, 'DONE');
      }
    }
    return { processed: results.length, failed, results };
  }

  /** Queues every note that has no validated analysis yet (used for the first full pass). */
  enqueueUnanalysed(limit = 500): number {
    let queued = 0;
    for (const note of this.db.listNotes(5000).slice(0, limit)) {
      const existing = this.db.getIntelligence(note.id);
      if (existing && existing.status === 'VALIDATED' && existing.contentHash === note.contentHash) continue;
      if (this.db.enqueueNote({ noteId: note.id, path: note.path, op: 'UPSERT', contentHash: note.contentHash })) queued += 1;
    }
    return queued;
  }

  /* ---------------- contradiction detection ---------------- */

  /**
   * Contradiction detection.
   *
   * Numbers are extracted deterministically (value + unit + quoted snippet), but the judgement about
   * whether two of them conflict is made by Nemotron over the whole group of claims sharing a unit.
   * A purely lexical key produced false pairs ("Postgres index" vs "query latency") because two
   * different measurements happen to share a unit; the model is asked to separate a real
   * contradiction from a different estimate, date, scope or context.
   *
   * Nothing is deleted or rewritten: both source notes are preserved and only a record is added.
   */
  /**
   * Cross-note contradiction detection.
   *
   * Numbers are only a *signal*: two notes carrying a value in the same unit are worth comparing,
   * but no numeric rule can decide whether they describe the same quantity (a rift's length and its
   * sediment thickness are both measured in km and never conflict). So the pairing is deterministic
   * and cheap, the whole notes go to Nemotron for the semantic verdict, and every value the model
   * reports is verified against the note text before anything is stored.
   */
  async detectContradictions(limit = 12): Promise<{
    candidates: number;
    recorded: number;
    adjudicated: Array<{ a: string; b: string; kind: string }>;
  }> {
    const notes = this.db.listNotes(5000);
    const units: Array<{ re: RegExp; unit: string }> = [
      { re: /(\d[\d,]*(?:\.\d+)?)\s*credits?\b/gi, unit: 'credits' },
      { re: /(\d[\d,]*(?:\.\d+)?)\s*(?:km|kilometres?|kilometers?)\b/gi, unit: 'km' },
      { re: /(\d[\d,]*(?:\.\d+)?)\s*(?:%|percent)\b/gi, unit: 'percent' },
      { re: /(\d[\d,]*(?:\.\d+)?)\s*(?:ms|milliseconds?)\b/gi, unit: 'ms' }
    ];

    interface Entry { noteId: string; title: string; body: string; values: number[] }
    const byUnit = new Map<string, Entry[]>();
    for (const note of notes) {
      for (const { re, unit } of units) {
        const values = new Set<number>();
        for (const match of note.content.matchAll(re)) {
          const value = Number((match[1] ?? '').replace(/,/g, ''));
          if (!Number.isFinite(value)) continue;
          const before = note.content.slice(Math.max(0, (match.index ?? 0) - 3), match.index ?? 0).trim();
          // "±0.2 km" states a tolerance; it is not a competing measurement.
          if (before.endsWith('±') || before.endsWith('+/-') || before.endsWith('+-')) continue;
          values.add(value);
        }
        if (values.size === 0) continue;
        const bucket = byUnit.get(unit) ?? [];
        bucket.push({ noteId: note.id, title: note.title, body: note.content, values: [...values] });
        byUnit.set(unit, bucket);
      }
    }

    const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'site', 'based', 'than',
      'over', 'into', 'about', 'roughly', 'their', 'which', 'were', 'have', 'been', 'near', 'only',
      'both', 'each', 'same', 'note', 'notes', 'figure', 'figures', 'value', 'values', 'that', 'more']);
    const stem = (text: string): Set<string> => new Set(
      text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
        .filter((w) => w.length >= 4 && !STOP.has(w))
        .map((w) => w.slice(0, 6))
    );
    const overlap = (a: Set<string>, b: Set<string>): number => {
      let shared = 0;
      for (const token of a) if (b.has(token)) shared += 1;
      return shared;
    };
    const hasValue = (body: string, value: number, unit: string): boolean => {
      const flat = body.replace(/[,_]/g, '');
      const unitPattern = unit === 'credits' ? 'credits?' : unit === 'km' ? '(?:km|kilometres?|kilometers?)'
        : unit === 'percent' ? '(?:%|percent)' : '(?:ms|milliseconds?)';
      const re = new RegExp(`(^|[^0-9.])${String(value).replace('.', '\\.')}(?![0-9.])\\s*${unitPattern}`, 'i');
      return re.test(flat);
    };

    const existing = new Set(this.db.listContradictions(5000).map((c) => c.id));
    const recordedValues = new Set<string>();
    const adjudicated: Array<{ a: string; b: string; kind: string }> = [];
    let candidates = 0;
    let recorded = 0;
    let adjudications = 0;

    for (const [unit, entries] of byUnit) {
      if (entries.length < 2) continue;
      candidates += entries.length;
      const ranked: Array<{ a: Entry; b: Entry; score: number }> = [];
      for (let i = 0; i < entries.length; i += 1) {
        for (let j = i + 1; j < entries.length; j += 1) {
          const a = entries[i]!;
          const b = entries[j]!;
          const sameValues = a.values.length === b.values.length && a.values.every((v) => b.values.includes(v));
          // Two notes carrying exactly the same numbers cannot be disagreeing about them.
          if (sameValues) continue;
          ranked.push({ a, b, score: overlap(stem(`${a.title} ${a.body.slice(0, 1500)}`), stem(`${b.title} ${b.body.slice(0, 1500)}`)) });
        }
      }
      ranked.sort((x, y) => y.score - x.score);

      for (const pair of ranked.slice(0, 5)) {
        if (adjudications >= 14 || recorded >= limit) break;
        const { a, b } = pair;
        let verdict: {
          kind?: string; confidence?: number; explanation?: string; quantity?: string;
          valueA?: number | null; valueB?: number | null; unit?: string;
        };
        adjudications += 1;
        try {
          const raw = await this.callJson(
            VALIDATOR_PROFILE,
            `You compare two notes from one local knowledge base and report numeric conflicts.
A conflict exists ONLY when both notes state a value for the SAME quantity of the SAME subject at
the same scope and period, and the two values disagree.
Values that measure different things never conflict: a rift's length and its sediment thickness, an
overall project budget and one cost line item or contingency reserve, a revenue target and a budget,
two rows or two columns of one comparison table, a stated tolerance and a measured value. A note that
merely reports an existing dispute is not stating a competing value.
Never treat these as one quantity, and answer DIFFERENT_CONTEXT:
- a total and one of its parts: a variance, contingency, reserve, buffer, line item or subset
- a single cell of a comparison table: a before/after column, a p50/p95/p99 column, one row of many
- a tolerance or uncertainty and a measured value
- a revenue, pipeline or target figure and a budget
- two different physical dimensions, even in the same unit
DIFFERENT_ESTIMATE: both values are explicitly ranges or approximations of the same quantity.
DIFFERENT_DATE: the values belong to different points in time.
DIFFERENT_CONTEXT: same unit, different subject, scope or quantity.
Reply with JSON only: {"kind":"CONTRADICTION|DIFFERENT_ESTIMATE|DIFFERENT_DATE|DIFFERENT_CONTEXT|NOT_CONTRADICTORY","quantity":"...","valueA":number|null,"valueB":number|null,"unit":"credits|km|percent|ms|null","confidence":0.0,"explanation":"<=200 chars"}
valueA must be the literal number NOTE A states for that quantity, valueB the number NOTE B states.
If your own explanation needs a qualifier such as "variance", "contingency", "column", "row",
"before", "after", "partial" or "one part of" to describe one of the numbers, the answer is
DIFFERENT_CONTEXT. Report null when no conflict exists.`,
            [
              `NOTE A — ${a.title}`,
              a.body.slice(0, 1600),
              '',
              `NOTE B — ${b.title}`,
              b.body.slice(0, 1600)
            ].join('\n'),
            900,
            null,
            'contradiction',
            'none'
          );
          verdict = raw as typeof verdict;
        } catch (err) {
          this.lastError = (err as Error).message;
          adjudicated.push({ a: a.title, b: b.title, kind: `ERROR(${(err as Error).message.slice(0, 60)})` });
          continue;
        }

        const kind = String(verdict.kind ?? 'NOT_CONTRADICTORY').toUpperCase();
        const valueA = typeof verdict.valueA === 'number' ? verdict.valueA : NaN;
        const valueB = typeof verdict.valueB === 'number' ? verdict.valueB : NaN;
        const reportedUnit = String(verdict.unit ?? unit).toLowerCase();
        /*
         * Verification, not trust: the values must be printed with that unit in the note the model
         * attributes them to, and they must actually differ. A hallucinated figure fails here.
         */
        /*
         * The prompt states that a part is never the whole. When the model's own wording names one
         * side as a part (a variance, a contingency, a table column) it has answered
         * DIFFERENT_CONTEXT; enforce that instead of trusting the label.
         */
        const PART_OF_WHOLE = /\b(variance|contingenc|reserve|buffer|line item|subset|tolerance|uncertaint|p50|p95|p99|column|one of several|one part of)\b/i;
        const selfContradictory = kind === 'CONTRADICTION'
          && PART_OF_WHOLE.test(`${String(verdict.explanation ?? '')} ${String(verdict.quantity ?? '')}`);
        const verified = kind === 'CONTRADICTION' && !selfContradictory
          && Number.isFinite(valueA) && Number.isFinite(valueB)
          && valueA !== valueB
          && reportedUnit === unit
          && hasValue(a.body, valueA, unit)
          && hasValue(b.body, valueB, unit);
        adjudicated.push({
          a: a.title,
          b: b.title,
          kind: verified ? 'CONTRADICTION'
            : selfContradictory ? 'DIFFERENT_CONTEXT(part-of-whole)'
            : kind === 'CONTRADICTION' ? 'CONTRADICTION(unverified)'
            : kind
        });
        if (!verified) continue;

        const low = Math.min(valueA, valueB);
        const high = Math.max(valueA, valueB);
        const valueKey = `${unit}|${low}|${high}`;
        if (recordedValues.has(valueKey)) continue;
        const id = 'cn-' + crypto.createHash('sha1').update(`${[a.noteId, b.noteId].sort().join('|')}|${valueKey}`).digest('hex').slice(0, 16);
        if (existing.has(id)) { recordedValues.add(valueKey); continue; }
        const [first, second] = valueA <= valueB ? [a, b] : [b, a];
        this.db.saveContradiction({
          id,
          kind,
          noteA: first.noteId,
          noteB: second.noteId,
          claimA: `${first.title}: ${low} ${unit}`,
          claimB: `${second.title}: ${high} ${unit}`,
          context: unit,
          explanation: `${String(verdict.quantity ?? unit)} — ${String(verdict.explanation ?? '').slice(0, 700)}`,
          confidence: clamp01(Number(verdict.confidence ?? 0.6)),
          status: 'CONTRADICTION',
          modelId: this.models.profile(VALIDATOR_PROFILE).modelId,
          detectedAt: new Date().toISOString()
        });
        existing.add(id);
        recordedValues.add(valueKey);
        recorded += 1;
        this.db.audit({
          actor: 'agent',
          action: 'CONTRADICTION_RECORDED',
          target: `${first.noteId} ↔ ${second.noteId}`,
          decision: 'ALLOW',
          detail: `${unit}: ${low} vs ${high}`
        });
      }
    }

    if (adjudicated.length > 0) {
      bus.publish({ type: 'knowledge.contradictions', payload: { recorded, adjudicated: adjudicated.length } });
    }
    return { candidates, recorded, adjudicated };
  }

  /* ---------------- internals ---------------- */

  private async callJson(profileId: string, system: string, user: string, maxTokens: number, noteId: string | null, stage: string, effort: 'none' | 'low' | 'medium' | 'high' = 'none'): Promise<unknown> {
    const runId = 'run-' + crypto.randomUUID();
    const modelId = this.models.profile(profileId).modelId;
    const started = Date.now();
    const call = (tokens: number) =>
      this.models.complete({ profileId, system, messages: [{ role: 'user', content: user }], maxTokens: tokens, temperature: 0.1, json: true, reasoningEffort: effort });
    let recorded = false;
    try {
      let result;
      try {
        result = await call(maxTokens);
      } catch (err) {
        /**
         * A reasoning model can burn its whole budget before writing the answer. Retrying once with
         * double the budget is a real fix for that failure mode; silently substituting another
         * model would not be.
         */
        const code = (err as { blockerCode?: string }).blockerCode;
        if ((code !== 'EMPTY_COMPLETION' && code !== 'TRUNCATED_COMPLETION') || maxTokens >= 6000) throw err;
        this.db.recordAiRun({ id: runId + '-retry', noteId, stage: `${stage}:retry`, modelId, status: 'RETRY', latencyMs: Date.now() - started, detail: `${code}; retrying with ${Math.min(6000, maxTokens * 2)} tokens` });
        result = await call(Math.min(6000, maxTokens * 2));
      }
      this.db.recordAiRun({
        id: runId,
        noteId,
        stage,
        modelId: result.modelId,
        status: 'OK',
        latencyMs: result.latencyMs,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        detail: `${result.text.length} chars`
      });
      recorded = true;
      // Parsing happens after the provider outcome is safely on record: a malformed answer is a
      // parse failure, not a failed call, and must not overwrite the run ledger.
      return parseJsonLoose(result.text);
    } catch (err) {
      if (!recorded) {
        this.db.recordAiRun({
          id: runId,
          noteId,
          stage,
          modelId,
          status: 'FAILED',
          latencyMs: Date.now() - started,
          detail: (err as Error).message
        });
      } else {
        this.db.recordAiRun({
          id: runId + '-parse',
          noteId,
          stage: `${stage}:parse`,
          modelId,
          status: 'UNPARSABLE',
          latencyMs: Date.now() - started,
          detail: (err as Error).message
        });
      }
      throw err;
    }
  }

  private persistFailure(note: NoteRow, detail: string): void {
    this.db.saveIntelligence({
      noteId: note.id,
      contentHash: note.contentHash,
      modelId: this.models.profile(ANALYST_PROFILE).modelId,
      subject: '',
      summary: '',
      concepts: [],
      entities: [],
      dates: [],
      topics: [],
      tags: [],
      facts: [],
      decisions: [],
      tasks: [],
      relationships: [],
      contradictionCandidates: [],
      confidence: 0,
      sourceRefs: [],
      validation: { approved: false, issues: [detail], rejectedRelationships: [], droppedClaims: [], confidence: 0 },
      status: 'FAILED',
      analysedAt: new Date().toISOString(),
      validatedAt: null,
      validatorModel: null
    });
    this.db.audit({ actor: 'agent', action: 'KNOWLEDGE_ANALYSIS_FAILED', target: note.id, decision: 'DENY', detail: detail.slice(0, 300) });
    bus.publish({ type: 'knowledge.intelligence', payload: { noteId: note.id, status: 'FAILED', confidence: 0 } });
  }

  private coerceAnalysis(raw: unknown, note: NoteRow): NoteAnalysis {
    const r = (raw ?? {}) as Record<string, unknown>;
    const strings = (value: unknown, max = 20): string[] =>
      Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim().length > 0).map((v) => String(v).trim().slice(0, 300)).slice(0, max) : [];
    const entities = Array.isArray(r.entities)
      ? (r.entities as Array<Record<string, unknown>>)
          .filter((e) => e && typeof e.name === 'string')
          .map((e) => ({ name: String(e.name).slice(0, 160), type: normaliseEntityType(String(e.type ?? 'concept')) }))
          .slice(0, 30)
      : [];
    const relationships = Array.isArray(r.relationships)
      ? (r.relationships as Array<Record<string, unknown>>)
          .filter((x) => x && typeof x.title === 'string')
          .map((x) => ({ title: String(x.title).slice(0, 200), relation: String(x.relation ?? 'related').slice(0, 60), reason: x.reason ? String(x.reason).slice(0, 240) : undefined }))
          .slice(0, 20)
      : [];
    const contradictions = Array.isArray(r.contradictions)
      ? (r.contradictions as Array<Record<string, unknown>>)
          .filter((x) => x && typeof x.noteTitle === 'string' && typeof x.claim === 'string')
          .map((x) => ({ noteTitle: String(x.noteTitle).slice(0, 200), claim: String(x.claim).slice(0, 400), otherClaim: x.otherClaim ? String(x.otherClaim).slice(0, 400) : undefined }))
          .slice(0, 10)
      : [];
    return {
      subject: String(r.subject ?? note.title).slice(0, 200),
      summary: String(r.summary ?? '').slice(0, 1200),
      concepts: strings(r.concepts),
      entities,
      dates: strings(r.dates, 20),
      topics: strings(r.topics, 20),
      categories: strings(r.categories, 5),
      tags: strings(r.tags, 12),
      facts: strings(r.facts, 25),
      decisions: strings(r.decisions, 15),
      tasks: strings(r.tasks, 15),
      relationships,
      contradictions,
      confidence: clamp01(Number(r.confidence ?? 0.5)),
      sourceRefs: strings(r.sourceRefs, 8)
    };
  }

  private coerceValidation(raw: unknown): ValidationResult {
    const r = (raw ?? {}) as Record<string, unknown>;
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => String(x).slice(0, 240)).slice(0, 30) : []);
    return {
      approved: r.approved === true,
      issues: list(r.issues),
      rejectedRelationships: list(r.rejectedRelationships),
      droppedClaims: list(r.droppedClaims),
      confidence: clamp01(Number(r.confidence ?? 0)),
      note: typeof r.note === 'string' ? r.note.slice(0, 300) : undefined,
      corrections: correctionMap(r.corrections)
    };
  }

  private toAnalysis(row: IntelligenceRow): NoteAnalysis {
    return {
      subject: row.subject,
      summary: row.summary,
      concepts: row.concepts,
      entities: row.entities,
      dates: row.dates,
      topics: row.topics,
      categories: [],
      tags: row.tags,
      facts: row.facts,
      decisions: row.decisions,
      tasks: row.tasks,
      relationships: row.relationships,
      contradictions: row.contradictionCandidates,
      confidence: row.confidence,
      sourceRefs: row.sourceRefs
    };
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function correctionMap(raw: unknown): { entityTypes: Record<string, string> } {
  const source = (raw ?? {}) as Record<string, unknown>;
  const entityTypes = (source.entityTypes ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [name, type] of Object.entries(entityTypes)) {
    if (typeof type === 'string') out[String(name).slice(0, 160)] = type;
  }
  return { entityTypes: out };
}

/** Models occasionally wrap JSON in a fence or add a sentence; recover the object, never invent it. */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new Error('EMPTY_COMPLETION: the model returned no content.');
  const unfence = trimmed.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(unfence);
  } catch {
    /* fall through to brace extraction */
  }
  const start = unfence.indexOf('{');
  if (start !== -1) {
    // Walk to the matching brace so trailing prose cannot corrupt the payload.
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < unfence.length; i += 1) {
      const ch = unfence[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(unfence.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  const arrayStart = unfence.indexOf('[');
  if (arrayStart !== -1) {
    try {
      return JSON.parse(unfence.slice(arrayStart, unfence.lastIndexOf(']') + 1));
    } catch {
      /* fall through */
    }
  }
  throw new Error(`UNPARSABLE_JSON: the model did not return JSON (first 120 chars: ${trimmed.slice(0, 120)})`);
}

const ENTITY_TYPES = new Set(['person', 'organisation', 'place', 'product', 'project', 'concept', 'document']);

/** Keeps entity types inside a small vocabulary so a label quibble cannot reject good knowledge. */
export function normaliseEntityType(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (ENTITY_TYPES.has(value)) return value;
  if (/org|company|team|institution/.test(value)) return 'organisation';
  if (/place|location|country|city|region/.test(value)) return 'place';
  if (/product|tool|software|service/.test(value)) return 'product';
  if (/project|initiative|programme/.test(value)) return 'project';
  if (/doc|note|paper|spec/.test(value)) return 'document';
  return 'concept';
}

export function normaliseTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Tokens that identify the subject of a numeric claim ("atlas budget", "kestrel depth"). */
export function subjectKey(snippet: string, fallback: string): string {
  const stop = new Set(['the', 'a', 'an', 'of', 'and', 'is', 'was', 'to', 'in', 'for', 'on', 'with', 'that', 'this', 'at', 'by', 'it', 'as', 'be']);
  const words = snippet
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w) && !/^\d+$/.test(w));
  const picked = [...new Set(words)].slice(0, 4).sort();
  return (picked.join('-') || fallback.toLowerCase().replace(/\s+/g, '-')).slice(0, 80);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
