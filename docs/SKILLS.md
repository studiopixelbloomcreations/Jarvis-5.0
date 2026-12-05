# Skills catalogue — actual state

State vocabulary from the build pack. Only states the code genuinely satisfies are used.

| Group (build pack section) | State | Evidence / limit |
|---|---|---|
| A. Voice: Gemini Live session, Charon voice, mic indicator, push-to-talk, text fallback, transcripts, streaming audio, barge-in, reconnect | **CONFIGURATION REQUIRED** (implemented, not verified) | `src/server/core/voice.ts`, `src/renderer/lib/useVoice.ts`; needs a Google key and the exact Live model id. No alternative speech provider exists anywhere in the codebase. |
| B. Orchestration: intent, criteria, DAG, bounded parallelism, cancellation, retry, ledger, recovery, evidence, four gates | **IMPLEMENTED_TESTED** | `tests/orchestrator.test.ts`, `tests/verification.test.ts` |
| C. Memory: capture, provenance, dedup, contradiction, secret filter, edit/delete/export | **IMPLEMENTED_TESTED** | `tests/security.test.ts`, `tests/orchestrator.test.ts`; UI in Memory panel |
| C. Knowledge: folder indexing, stable ids, incremental, FTS, provenance, capture, graph consistency | **IMPLEMENTED_TESTED** | `tests/knowledge.test.ts` (9 cases) |
| D. Galaxy: fit/orbit/top, select/neighbour highlight, path trace, filters, hubs, inspect, fly-to-source, live updates, real counts, reduced motion, low-power | **IMPLEMENTED_LIMITED** | `src/renderer/components/Galaxy.tsx`; WebGL rendering itself is untested here (no browser libs) — component logic is covered by jsdom tests. Labels are capped and the graph truncates above 5,000 nodes. |
| E. Desktop: launch app, clipboard, screenshot | **HARDWARE LIMITED** | Windows-only adapters; on this Linux host they return `PLATFORM_UNSUPPORTED` |
| E. Desktop: file ops, telemetry, process list, allowlisted shell | **IMPLEMENTED_TESTED** | `tests/security.test.ts`, `tests/orchestrator.test.ts` |
| E. Tray/global shortcuts/floating orb/start-with-Windows | **UNSUPPORTED** | Requires a desktop shell, which the browser-only runtime does not have. Stated, not faked. |
| F. Web fetch (SSRF-guarded), source cards | **IMPLEMENTED_LIMITED** | `web.fetch` with DNS/IP guards; not exercised against the public internet in tests |
| F. Web search, multi-source research, claim–source validation | **CONFIGURATION REQUIRED** | Needs a Brave Search key; the tool reports `CREDENTIAL_MISSING` before any consent prompt |
| F. PDF/DOCX/XLSX analysis, OCR | **NOT_IMPLEMENTED** | Only text/Markdown sources are indexed |
| G. Notes/captures, reminders, briefings | **IMPLEMENTED_TESTED** (notes, reminders) / reminders delivered in-app only | `tests/orchestrator.test.ts` |
| G. Calendar/mail/media connectors | **CONFIGURATION REQUIRED** | No OAuth clients supplied; nothing pretends otherwise |
| H. Software engineering: inspect, diff, tests, git status | **IMPLEMENTED_LIMITED** | Via allowlisted shell commands only (`git-status`, `git-branch`); no arbitrary command execution |
| I. MCP: register, review, connect (stdio + streamable-http), enumerate, enable per tool, invoke, health, revoke, registry discovery | **IMPLEMENTED_TESTED** (stdio proven end-to-end; streamable-http implemented, unverified) | `tests/mcp.test.ts` with a real stdio server fixture |
| J. Security: permission manager, audit, vault, redaction, injection boundary, emergency stop, backup/restore, incident lifecycle, circuit breaker | **IMPLEMENTED_TESTED** | `tests/security.test.ts`, `tests/incidents.test.ts`, `tests/backup.test.ts`, `tests/api.test.ts` |
| K. Excluded by design | Not implemented, by policy | unrestricted admin shell, silent deletion, credential extraction, covert recording, automatic MCP installation, unattended external sends, unverified self-modification |
