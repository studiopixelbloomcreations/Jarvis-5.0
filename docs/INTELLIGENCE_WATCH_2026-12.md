# Knowledge intelligence + live repair — validation report (December 2026)

Everything below was executed against the running backend on this build, with real NVIDIA
Nemotron calls and real Gemini Live sessions. Each figure comes from a command that can be
re-run; nothing is projected. Items that could not be executed in this environment are listed
in §7 rather than implied as done.

## 1. What Part A adds

| Capability | Where | State |
|---|---|---|
| Workspace watcher — indexes create/modify/rename/delete with no API call | `src/server/core/watcher.ts` | implemented, verified |
| Analysis → validation → persistence per note, on NVIDIA Nemotron | `src/server/core/intelligence.ts` | implemented, verified |
| Typed entity correction instead of rejection | `normaliseEntityType()` / `correctedEntities` | implemented, verified |
| Cross-note contradiction detection with evidence | `detectContradictions()` | implemented, verified |
| Intelligence exposed on the graph payload | `GET /api/graph` (`intelligence`, `contradictions`, `proposedEdges`) | implemented, verified |
| AI run ledger (`ai_runs`) for every model call | `src/server/core/db.ts` | implemented, verified |

## 2. Watcher — no API call involved

A note was written **directly to disk** (`data/workspace/notes/watcher-live-test.md`, sentinel
`JV-PROBE-001`) with no HTTP request to the backend.

| Step | Observed |
|---|---|
| Detection latency | 1 s (debounce 600 ms) |
| `/api/watch/status` | `eventsSeen: 1`, queue `done: 1`, `lastError: null` |
| Resulting note | `note-c2cc1221b2af045d`, title *Watcher Live Probe* |
| Later reconciliation scan | `scanned 111, unchanged 111, enqueued 0, errors []`, 14 ms |

Full filesystem lifecycle, again purely on disk:

| Action | Note visible via `GET /api/notes` | Watcher |
|---|---|---|
| baseline | 0 matching | `eventsSeen 10`, `failed 0` |
| create | 1 — *FS Lifecycle Probe* | `eventsSeen 11`, `done 6` |
| modify (body rewritten, 7.3 → 7.9 km) | 1 (same note, new hash) | indexed |
| rename (`…-probe.md` → `…-probe-renamed.md`) | 1 (no duplicate) | `eventsSeen 18`, `done 8` |
| delete | 0 | `eventsSeen 19`, `done 9`, `lastError: null` |

No probe file was left on disk, and the five pre-existing notes were never touched.

## 3. Analysis → validation, on real Nemotron

`POST /api/intelligence/process` on `note-c2cc1221b2af045d` → **VALIDATED in 14.1 s**,
confidence 0.95, 4 facts, 4 concepts, 3 source references, 1 relationship
(*Project Atlas Specification*), with one entity correction recorded (`organisation` → `project`).

Ledger rows for that run: `analysis OK 3448 ms out=385`, `validation OK 10624 ms out=1178`.

### 3.1 Four real defects found and fixed

1. **EMPTY_COMPLETION.** With the default reasoning effort the model spent 5 642 characters of
   reasoning and returned `finish_reason=length` with no content after 44 s. Measured effort
   directly against the provider:

   | `reasoning_effort` | Latency | JSON |
   |---|---|---|
   | `none` | 2.9 s | valid |
   | `low` | 19.7 s | valid |
   | `medium` | 24.2 s | valid |
   | default | 15.0 s | valid |

   Fix: per-stage effort (`analysis: none`, `validation: low`, `contradiction: none`),
   `JARVIS_NIM_TIMEOUT_MS=180000`, 2 200/1 600-token budgets, one retry at a larger budget.
2. **Empty analysis.** The original prompt produced no concepts, entities, facts or
   relationships; the validator then rejected the note for a missing relationship. The prompt now
   carries the exact JSON schema and the rule that every `[[Wikilink]]` becomes a relationship.
3. **Over-rejection by label type.** The validator rejected *"Entity type 'organisation' for
   Project Atlas not mentioned in note"*. Types are now corrected (`normaliseEntityType()`), and
   corrections are recorded instead of failing the note.
4. **`ai_runs` id collision.** A failed parse on the error path re-inserted the same `id`,
   raising `UNIQUE constraint failed: ai_runs.id`, which aborted the whole contradiction group and
   rendered `latencyMs` as `Nonems`. The provider outcome is now recorded before parsing, a parse
   failure is its own `UNPARSABLE` row with a distinct id, and the insert is `INSERT OR REPLACE`.

### 3.2 Truncated JSON is now a typed failure

A 1 200-token contradiction call returned `{"pairs":[{"a":"credits-0",…,"confidence":` — cut
mid-value. `finish_reason=length` on a JSON call now raises `TRUNCATED_COMPLETION`, which retries
once with a larger budget instead of surfacing as an unparsable blob.

## 4. Contradiction detection

The first two designs were wrong and were measured to be wrong:

* **lexical pairing** reported *"Postgres index" ↔ "Query latency"* as a contradiction — same
  number, different subject;
* **claim-snippet adjudication** reported 2.4 km vs 480 km (a rift's *sediment thickness* vs its
  *length*), 42 000 vs 6 000 credits (a budget vs a risk-register *variance*) and 4 ms vs 11 ms
  (two columns of one latency table).

What is implemented now:

1. deterministic pairing — notes that carry a value in the same unit (`credits`, `km`, `%`, `ms`),
   ranked by shared wording, five pairs per unit, excluded when both notes carry the identical
   value set, tolerances (`±0.2 km`) never counted as claims;
2. Nemotron reads **both full notes** (1 600 chars each) and returns kind, quantity, and the two
   literal values it is judging;
3. verification, not trust — each reported value must appear **with that unit** in the note it is
   attributed to, the values must differ, and a verdict whose own explanation calls one side a
   variance/contingency/reserve/table column is downgraded to `DIFFERENT_CONTEXT`;
4. one record per distinct conflicting value pair, so notes that merely quote the dispute do not
   multiply records.

Result on the 111-note corpus (`POST /api/intelligence/contradictions/scan`):

```
candidates 25 · recorded 2 · adjudicated 14 in ~15 s
```

| # | Kind | Note A | Note B | Values | Conf. |
|---|---|---|---|---|---|
| 1 | CONTRADICTION | Project Atlas Specification | Stakeholder Sync: Atlas Kickoff | 42 000 vs 48 000 credits | 0.99 |
| 2 | CONTRADICTION | Plate Tectonics of the Kestrel Rift | Field Notes: Kestrel Rift Survey | 2.4 vs 3.1 km (sediment thickness, site K-7) | 1.00 |

Both are the conflicts the corpus was built to contain, both notes are preserved, and a second
scan records **0** new rows (`adjudicated 14`, `total records 2`) — the scan is idempotent.
Verdicts on the remaining pairs were `DIFFERENT_CONTEXT` (8), `NOT_CONTRADICTORY` (2) and
`CONTRADICTION(unverified)` (4) — the last group being numbers the model could not tie back to the
note text, which are therefore not stored.

## 5. Graph integration

`GET /api/graph` → `111 nodes / 271 edges`, `truncated false`, plus:

* `contradictions`: the 2 records above, each naming both notes and both claims;
* `proposedEdges`: 0 — correct, because validated relationships are promoted to real edges and
  only unvalidated ones are proposals; the single analysed note is `VALIDATED`;
* every node carries `intelligence: { status, confidence, subject, analysedAt }` when analysed
  (1 node here: *Watcher Live Probe*, `VALIDATED`, 0.95).

## 6. Regression baseline

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run build` | clean |
| `npx vitest run` | **138/138** tests, 18 files |
| `python3 scripts/validation-dataset/verify.py` | **19/19** checks, 5 pre-existing notes byte-for-byte unchanged |
| `POST /api/watch/scan` | 111 scanned, 111 unchanged, 0 errors, 14 ms |
| Contradiction scan, second run | 0 recorded (idempotent) |

## 7. Not verified in this sandbox (and why)

| Item | Why | What verifies it |
|---|---|---|
| Gemini Live **audio** round-trip | no microphone or speaker in the sandbox | a session on the owner's Windows machine |
| Windows desktop adapters | Linux host — they report `UNSUPPORTED` | `npm run verify:*` on `C:\Users\thenu\Jarvis 5.0.1` |
| GPU frame rate | software WebGL (11–19 fps) | the same page with a real GPU |

Gemini Live **text** connectivity *is* verified from here: `gemini-3.8-live` + `Charon`,
`setupComplete`, *"Ready."*, 36 963 bytes of `audio/pcm;rate=24000` received, close code 1000,
1 074 ms.

## 8. Key handling

Both provider keys are held only in the runtime vault / environment. They are not written to
tracked files, logs or this report, `data/` is gitignored, and **both keys must be revoked by the
owner now that verification is complete**.

---

# Follow-up: the two failures the owner reported

Reported from the running UI: the galaxy showed **0 notes · 0 connections**, `POST /api/knowledge/index`
returned **500**, and the Live voice modal never became usable. Both were reproduced and fixed.

## 9. Live voice never established a session (close code 1007)

`voice.start()` sent `toolConfig` and, depending on the configured thinking level, `thinkingConfig`
inside `setup`. `BidiGenerateContentSetup` declares neither, so the endpoint rejected the whole
payload:

```
wss://…BidiGenerateContent → CLOSED 1007
Invalid JSON payload received. Unknown name "toolConfig" at 'setup': Cannot find field.
```

The socket then reconnected forever (each successful `open` reset the attempt counter), so the orb
sat in `RECONNECTING`, `POST /api/voice/start` answered `ok:false`, and the modal had nothing real
to report. Measured against the provider, one variant at a time:

| Setup variant | Result |
|---|---|
| `tools` only (function declarations) | **setupComplete** |
| `toolConfig` at `setup` | `CLOSED 1007 Unknown name "toolConfig" at 'setup'` |
| `thinkingConfig` at `setup` | `CLOSED 1007 Unknown name "thinkingConfig" at 'setup'` |
| `thinkingConfig` inside `generationConfig` | `CLOSED 1007 Thinking level is not supported for this model` |

Fixes: the payload is now built by `buildLiveSetup()` and carries only declared fields; function
calling works from `tools` alone; thinking levels are not sent at all for this model.
`start()` now waits for `setupComplete` (15 s) and reports the true state, and a permanent rejection
(1007/1008/1003) goes straight to `DEGRADED` with the provider's own words instead of looping.

Verified on the live endpoint with the owner's temporary key:

```
POST /api/voice/start → {"ok":true,"detail":"Live session ready.",
                         "voice":{"state":"LISTENING","liveModelId":"gemini-3.8-live","voiceName":"Charon"}}
orb title: Voice: LISTENING      footer: voice listening
diagnostic: HEALTHY — textConnectivity true, audioConnectivity true,
            44160 bytes of audio/pcm;rate=24000, clean close 1000
```

`tests/live-setup.test.ts` (6 assertions) pins the payload shape so this cannot regress.
`audio-input` remains SKIPPED: the sandbox has no microphone.

## 10. LEARN failed with a bare 500 and the galaxy stayed empty

Three separate causes:

1. **Missing workspace roots.** `watcher.ts` skips a root that does not exist, so a fresh install (or
   a moved data directory) showed `MONITORING DEGRADED` and had nothing to index. The server now
   creates every configured root at startup and logs it.
2. **`/api/knowledge/index` had no error path.** Any failure inside `indexFolder` escaped as HTTP 500
   with an empty body — the browser can only render "Failed to load resource". It now answers 400
   with `{ error, detail, path, allowedRoots }`, and the renderer surfaces `detail` (previously
   dropped by the API helper).
3. **An empty database over real notes stayed empty.** On first start with zero notes and Markdown
   already on disk, the configured roots are indexed once. Nothing is invented: files only.

First-run proof in an isolated data directory (`JARVIS_DATA_DIR=/tmp/fresh2`, 3 real notes copied
in):

```
first-run index completed  root=/tmp/fresh2/workspace  inserted=3  updated=0  errors=0
/api/status → notes: 3   nodes: 3
```

And a bad path now reports itself instead of throwing:

```
POST /api/knowledge/index {"path":"C:\\Users\\thenu\\Jarvis 5.0.1\\data\\workspace"} → 400
{"error":"Indexing failed.","detail":"Path does not exist: …","allowedRoots":["…","…"]}
```

The same run in the browser: header `111 notes · 271 connections`, LEARN → 200, no console errors.

## 11. Two more defects found while re-running the suites

* **The answer composer never received the request.** `modelAnswer()` told the worker to "answer the
  user request" without including it, so the model replied *"The request is not specified."* (29
  characters) and G3 correctly blocked the task. The owner's text is now passed in, with the
  citation rule and a 250-word bound. Answers are grounded and cited, e.g. *"The Backup and Restore
  Runbook states that verification of a backup is performed using an integrity check [3]…"*.
* **The G3 reviewer could not see the answer.** Its digest carried step summaries and evidence
  titles only, so it repeatedly failed valid work with *"the answer content is not provided"*. The
  digest now includes each step's output and the evidence bodies.

Two verification scripts were also destroying the owner's credential: `e2e-browser.mjs` stored and
then deleted `nvidia-nim-primary`, and `e2e-orchestration.mjs` overwrote it with a stub and deleted
it afterwards. Both now detect an existing credential and skip the destructive half, asserting
instead that the vault is exactly as they found it.

## 12. Clean re-run after these changes

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run build` | clean |
| `npx vitest run` | **138/138** (18 files) |
| `node scripts/verify-retrieval.mjs` | **28/28** |
| `node scripts/verify-validation.mjs` | **30/30** |
| `node scripts/verify-mcp.mjs` | **19/19** |
| `node scripts/e2e-orchestration.mjs` | **16/16** (stub section skipped, real brain used) |
| `PLAYWRIGHT_PATH=… npm run verify:browser` | **21/21** |
| `npm run config:check` | CONFIGURED |
| `POST /api/voice/start` | `ok:true`, state LISTENING |

Harness corrections made along the way: `verify-retrieval.mjs` polled for 16 s and reported a
running task as a failure (real NIM turns take 10–30 s; the window is now 84 s), and both
`verify-validation.mjs` and `e2e-browser.mjs` asserted corpus counts hardcoded to the 55-note
dataset (`Science = 6`, `60 notes`); they now compare against the server's own totals.

---

# 13. Why a fresh instance still showed an empty galaxy

The second report looked identical to the first — `0 notes · 0 connections`, `Indexed 0 files (0 new,
0 updated)`, `voice unconfigured`. It was **not** the same bug: it was a *fresh instance* with an
empty data directory. Reproduced from a clean clone:

```
git clone … && (no data/ directory — it is gitignored)
/api/status  → notes: 0   voice: UNCONFIGURED   brain: false
POST /api/knowledge/index {path:"<repo>/data/workspace"} → scanned 0
```

That is exactly the screenshot: the workspace root exists, is empty, and there is nothing to index,
so the toast honestly reports `Indexed 0 files`. No credentials exist in a fresh vault either,
which is why the orb reads UNCONFIGURED while the *other* running instance (the one holding the
owner's keys and 111 notes) reports `LISTENING`.

Two product changes so this state can no longer look like a broken app:

1. **First run indexes the bundled corpus.** If the database has no notes, the committed corpus in
   `test-data/jarvis-validation/` (55 real Markdown notes, already in the repository) is indexed and
   declared as an allowed root. Nothing is generated — the log says exactly what happened:
   ```
   first run: indexed the bundled sample corpus  root=…/test-data/jarvis-validation  inserted=55  errors=0
   ```
2. **LEARN indexes every allowed root**, not just the first one, and the response names each root and
   every failure. The empty state now lists the roots that were searched instead of saying "press
   LEARN" when LEARN would find nothing.

Verified on a genuinely fresh clone (`/tmp/clone-fresh`, no `data/`, no `.env`, no keys), driven
through the real UI with Chromium:

```
header: 55 notes · 89 connections        10 categories, 88 edges, galaxy rendered
empty state shown: false                 voice: unconfigured (no credentials in this vault)
POST /api/knowledge/index-all → scanned 111, roots: data/workspace 56, test-data 55, failures 0
```

## 13.1 What this means for the two running instances

| Instance | Notes | Voice | Why |
|---|---|---|---|
| This sandbox (`:4173`), keys in the vault | 111 | `LISTENING` | owner keys stored, corpus + validation dataset indexed |
| A fresh clone / fresh sandbox | 55 (bundled corpus, after this change) | `UNCONFIGURED` | a vault never leaves its machine — the keys are not shipped, and must not be |

The Live session fix from §9 is in the code either way; the modal only opens a session where the
Gemini credential exists. Store it in that instance (Settings → models → Gemini, or
`JARVIS_GEMINI_API_KEY` before start) and it will reach `LISTENING`:

```
POST /api/voice/start → {"ok":true,"detail":"Live session ready.","voice":{"state":"LISTENING"}}
```

## 13.2 Re-run after these changes

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npm run build` | clean |
| `npx vitest run` | **138/138** |
| `PLAYWRIGHT_PATH=… npm run verify:browser` | **21/21** |
| Fresh clone, real UI | **55 notes · 89 connections**, galaxy rendered |
| `POST /api/knowledge/index-all` on this instance | scanned 111, failures 0 |
| `POST /api/voice/start` on this instance | `ok:true`, `LISTENING` |

## 14. The third report: `EADDRINUSE` — the browser was talking to an OLD process

The owner rebuilt and restarted; the log ended in

```
Error: listen EADDRINUSE: address already in use 0.0.0.0:4173
```

So the fixes were in the build, but **never served**: an earlier instance still held the port, and the
open browser window kept talking to it — the old process, the old code, the empty pre-seed database.
That is why the galaxy and the voice looked unchanged while the log showed the new build succeeding
(`first run: indexed the bundled sample corpus … inserted: 55`).

Three changes so this cannot hide again:

1. **`npm start` checks the port first.** `scripts/doctor.mjs --fast` (the `prestart` hook) now probes
   the port before the server runs; it previously skipped that under `--fast`, so `npm start` always
   crashed after starting the watcher.
2. **The server explains the collision instead of throwing.** On `EADDRINUSE` it probes
   `/api/health`, names the running instance and its version, and says plainly that the browser is on
   the old process; it prints the stop command for Windows and for macOS/Linux and exits 1.

   ```
   Port 4173 is already in use by a running J.A.R.V.I.S. 5.0.0.
   This process did NOT start. The browser window you have open is talking to the other
   instance, which keeps running whatever code it loaded when it started — so a rebuild
   does nothing until you stop it.
   ```
3. **`npm run stop`** finds the listener and stops it on any platform, then confirms the port is free
   (`--dry-run` only reports). Verified here: `stopping pid 34821 (port 4200) → Port 4200 is free`,
   with the other instance left untouched.

`npm start` on a busy port, after the change:

```
Blocking problems:
  x  Port 4173 is already in use — a J.A.R.V.I.S. instance is probably still running. Stop it
     (PowerShell: Get-NetTCPConnection -LocalPort 4173 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force })
     or set JARVIS_PORT to a free port.
```

### 14.1 What the owner's own machine will show afterwards

The failed start had already seeded the database, so after `npm run stop` + `npm start`:

| Symptom | Expected after restart | Why |
|---|---|---|
| `0 notes · 0 connections` | **55 notes**, 10 categories | bundled corpus was indexed during that start |
| `Indexed 0 files` on LEARN | `Indexed 55 files … 55 in <repo>/test-data/jarvis-validation` | LEARN now walks every allowed root |
| Live modal unusable | `No Google Gemini credential in the vault. Add it in Settings → Models & Credentials.` | the vault on that machine is empty; keys are never shipped |

## 15. Self-evolution layer — the two uploaded failures and what replaced them (2026-12-07)

Both uploaded task results failed for the same structural reason: a specialist was a single text
completion, so it described running `fs.list`/`fs.read` and invented the output. The reviewer refused to
approve (correctly) and the task ended `PARTIAL` with nothing created.

The replay of the same request against the real provider now ends `COMPLETE` with real evidence:

| Step | Observation |
| --- | --- |
| `fs.list` | first call rejected by schema (`path: Required`), corrected to `{path:"."}` → listed the workspace |
| `fs.write` | `Wrote 11 bytes to /home/user/jarvis/data/workspace/my_jarvis` |
| conclusion | cites the real tool results |
| review | `approved:true, confidence HIGH, unsupportedClaims: []` |
| gates | G1–G4 PASS |
| disk | the file exists with the written content |

New subsystems (all with runtime evidence, see `docs/SUPREME_5.0_REPORT.md`): tool-executing agent runtime,
persistent failure memory, dynamic agent registry (≤100 direct subagents), declarative skill engine with
sandboxed tests and a publish gate, durable recovery with backoff + escalation and boot resume, an
Evolution panel in the existing UI, and a `jarvis` launcher driven by a source fingerprint rather than Git.

Registers: `docs/FAILURE_ANALYSIS.md`, `docs/REQUIREMENT_TRACEABILITY.md`, `docs/scenario-results.json`.
