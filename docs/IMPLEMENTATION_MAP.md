# Implementation map — knowledge intelligence + Gemini Live repair

Written before any code was changed, as required. Everything below was verified by reading
the code and by making real provider calls from this machine.

## 1. What exists today (inspected)

| Area | File | State found |
| --- | --- | --- |
| Notes workspace | `data/workspace` (allowed root 1, `JARVIS_ALLOWED_ROOTS`) | 5 original notes + `JARVIS-Validation-Dataset` with 50 notes / 10 folders |
| Indexing | `src/server/core/knowledge.ts` `indexFolder()` | Synchronous walk, sha1 content hash, `contentHash` skip, removes notes missing from a scanned root, `rebuildLinks()` extracts `[[wikilink]]` + title references |
| Persistence | `src/server/core/db.ts` (SQLite, migrations 001) | `notes`, `note_links`, `index_sources`, `model_profiles`, `audit_log`, … |
| Graph | `knowledge.snapshot()` / `neighbours()` | 110 nodes, 270 edges, every edge has `origin` (`wikilink` 266, `title_reference` 4) |
| Retrieval | `knowledge.search()` (FTS5) | Works; verified with 4 queries |
| Agents | `orchestrator.ts`, `brain.ts`, `planner.ts`, `agents.ts` | Task orchestration exists for *tasks*; **no per-note knowledge pipeline** |
| NIM access | `src/server/core/models.ts` `chat()` | Returns `content ?? ''`; a reasoning model that spends its budget on `reasoning_content` yields **empty text with no error** |
| Voice | `src/server/core/voice.ts` | Full Live WebSocket client (setup, audio in/out, function calling, reconnect) |
| Health | `models.healthCheck()` | Gemini branch tests a **generic model catalogue** (`/v1beta/models`) — not Live capability |
| Watcher | — | **Absent.** `grep fs.watch|chokidar|watchFile` → nothing. Only startup reconciliation of deleted notes |

## 2. Root causes identified (evidence in §4)

| # | Defect | Evidence |
| --- | --- | --- |
| R1 | `voice.start()` is gated by `verifyLiveModel()`, which asks the generic model list. The Live catalogue for this key returns 50 models, **none named `*-live`**, so the gate blocks a session that actually works. | `GET /v1beta/models` → 200, 50 models, `live` count = 0 |
| R2 | The configured Live id was `gemini-4-live`, which does not exist. The working official id is `gemini-3.8-live`. | Direct Live handshake: `setupComplete` + `audio/pcm;rate=24000` frames |
| R3 | Health reports "model not available" (DEGRADED) using catalogue presence, conflating "not listed" with "not reachable". | Same code path as R1 |
| R4 | NIM `chat()` silently returns empty text for reasoning models (`finish_reason: length`, `content: null`). | `nemotron-3.5-lightning-30b-a3b` at `max_tokens: 1200` → `content: ""`, 4 362 chars of `reasoning_content` |
| R5 | No filesystem monitoring, no persistent queue, no per-note AI analysis, no contradiction records. | Code inspection |

## 3. Design of the fixes

### 3.1 Watch + queue (`src/server/core/watcher.ts`, new)

- `fs.watch(root, { recursive: true })` for each **configured allowed root** (never anything else).
- Every event is debounced per path (600 ms) then stat + sha1 hashed; unchanged hash ⇒ no work.
- Work goes into a **persistent SQLite queue** (`note_queue`), not an in-memory list:
  `PENDING → RUNNING → DONE | FAILED`, with `(path, op, content_hash)` unique while pending so a
  burst of identical events cannot duplicate work.
- `rename` events where the file is gone ⇒ `DELETE` operation; a new path whose hash matches a
  just-deleted note is treated as a **rename** (note id preserved, because ids come from
  front matter or a path hash and are re-derived by the indexer).
- Periodic reconciliation (`JARVIS_WATCH_RECONCILE_MS`, default 60 s) hashes the tree and
  reconciles DB vs disk, catching anything an event was missed for (network drives, overflow).
- On boot, `RUNNING` rows are reset to `PENDING` (attempts + 1) — restart recovery.
- Existing `indexFolder()` remains the single writer for notes/edges. The watcher calls
  `indexFolder(noteRoot)` for the affected root so behaviour is identical to a manual LEARN.

### 3.2 Knowledge intelligence (`src/server/core/intelligence.ts`, new)

Per queued note, two Nemotron calls, both recorded in `ai_runs`:

1. **Analysis** — strict JSON: subject, summary, concepts, entities (person/organisation/place/
   product), dates, topics, categories, tags, facts, decisions, tasks, relationships,
   contradictions (candidates), confidence, source references.
2. **Validation** — the orchestrator (same configured Nemotron model) receives the note text and
   the proposed analysis, and returns `approved` / `issues` / `corrections` / `confidence`.
   Only approved fields persist. Relationship targets must resolve to a real note in the DB or
   they are dropped and recorded as rejected.

AI interpretations live in `note_intelligence`, **never** in `notes`: the original file and the
indexed `notes` row are untouched.

### 3.3 Contradictions (`detectContradictions()`)

Numeric claims with context are extracted from note bodies (value + unit + surrounding subject
tokens), grouped by subject key; different values from different notes become candidates. Each
candidate pair is adjudicated by Nemotron into
`CONTRADICTION | DIFFERENT_ESTIMATE | DIFFERENT_DATE | DIFFERENT_CONTEXT | NOT_CONTRADICTORY`.
Only `CONTRADICTION` is persisted as a contradiction record (both sources kept, both claims
quoted); the other classes are recorded as analysed-and-rejected so the distinction is provable.

### 3.4 Galaxy integration

- Edges gain `origin: 'ai_validated'` (with `noteId` + claim) only when validation approved them
  and the target exists. Unvalidated proposals are returned separately as `proposedEdges` and
  rendered dashed/dim, never as fact.
- `knowledge.snapshot()` includes `contradictions` count + per-node `intelligence` state
  (`QUEUED | ANALYSED | VALIDATED | REJECTED | FAILED`), so the UI shows real processing state.

### 3.5 Gemini Live (`voice.ts`, `models.ts`)

- `verifyLiveModel()` replaced by **`probeLive()`**: real WebSocket connect → `setup` → await
  `setupComplete` → close. Verdicts: `OK`, `AUTHENTICATION_FAILED`, `MODEL_UNAVAILABLE`,
  `QUOTA_LIMITED`, `ENDPOINT_UNREACHABLE`, `PROTOCOL_ERROR`, each with the provider's own message.
- The model catalogue is still read, but only as **advisory context**, never as the gate.
- `POST /api/voice/diagnostic` runs the 12-stage end-to-end test (credential → config → endpoint
  → model → session → setupComplete → text turn → response → audio → clean close) and returns
  per-stage evidence. Text connectivity and audio connectivity are reported separately.
- Default `JARVIS_GEMINI_LIVE_MODEL` → `gemini-3.8-live` (verified working).
- Health states extended: `HEALTHY | DEGRADED | UNAVAILABLE | MISCONFIGURED |
  AUTHENTICATION_FAILED | QUOTA_LIMITED`, each with a reason.

### 3.6 NIM client hardening (`models.ts`)

- Detect empty `content` with `finish_reason: length` and raise `EMPTY_COMPLETION`
  ("the model spent its token budget on reasoning; raise max_tokens") instead of returning "".
- Record `reasoning_content` length in the AI run log for diagnosis.
- Classify 401/403 → `AUTHENTICATION_FAILED`, 429 → `QUOTA_LIMITED`, 404 → `MODEL_UNAVAILABLE`.

## 4. Real provider calls made during this investigation

| Probe | Result |
| --- | --- |
| `GET integrate.api.nvidia.com/v1/models` with the supplied key | 200, 32 models, includes `nvidia/nemotron-3-ultra-550b-a55b` |
| `POST /chat/completions` ultra, 340 s timeout | **no response** (connection closed) — listed but not usable at this tier |
| `POST /chat/completions` nano-omni-30b, JSON extraction prompt | 200, 19.3 s, valid JSON |
| `POST /chat/completions` super-vl-120b, JSON extraction prompt | 200, 10.5 s, valid JSON |
| `POST /chat/completions` lightning-30b, `max_tokens: 1200` | 200, **empty content**, 4 362 chars of reasoning → R4 |
| `GET generativelanguage…/v1beta/models` with the supplied key | 200, 50 models, **0** with `live` in the name → R1 |
| Live WebSocket `BidiGenerateContent` with `models/gemini-3.8-live` | **`setupComplete` + real `audio/pcm;rate=24000`** → the model is reachable; the app's gate was wrong |
| Live WebSocket with `models/gemini-2.5-flash` | close 1008: "not found for API version v1beta, or is not supported for bidiGenerateContent" |

## 5. Order of work

1. DB migration `002_intelligence` (queue, intelligence, contradictions, ai_runs, watch_state).
2. `watcher.ts` + boot wiring + API (`/api/watch/status`, `/api/watch/scan`).
3. `intelligence.ts` + `ai_runs` + API (`/api/intelligence/*`).
4. `models.ts` hardening; `voice.ts` Live probe + diagnostic; config defaults.
5. Galaxy/status surfacing; UI state chips (no redesign).
6. Tests: unit (fake provider) + real-API scripts (`scripts/verify-intelligence.mjs`,
   `scripts/verify-live.mjs`), then the full corpus run and regression suite.
