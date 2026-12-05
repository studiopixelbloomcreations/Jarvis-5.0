# Release checklist (actual state, not aspiration)

| Item | Status | Note |
|---|---|---|
| Fresh database boot + transactional migration | PASS | `tests/api.test.ts`, manual boot |
| Startup / restart / shutdown | PASS | WAL checkpoint on SIGINT/SIGTERM; state reloads |
| Authenticated API + WS | PASS | token required everywhere except `/api/health`, `/api/auth/login` |
| Renderer has no Node/secret access | PASS | browser-only by construction; bundle scan in `tests/build.test.ts` |
| Permission manager + emergency stop | PASS | `tests/security.test.ts` |
| Four verification gates | PASS | `tests/verification.test.ts`, `tests/orchestrator.test.ts` |
| Galaxy indexing, search, source navigation, invariants | PASS | `tests/knowledge.test.ts` (rendering of the 3D scene NOT verified here) |
| Memory capture / edit / pause / delete / export | PASS | API + UI panels |
| Incident lifecycle + verified-fix promotion rules | PASS | `tests/incidents.test.ts` |
| MCP discovery / connect / enable / invoke / revoke | PASS (stdio) / UNVERIFIED (HTTP) | `tests/mcp.test.ts` |
| Backup / integrity / rollback / staged update gate | PASS | `tests/backup.test.ts` |
| Security suite (traversal, injection, secrets, deny paths) | PASS | `tests/security.test.ts` |
| Gemini Live + Charon | BLOCKED | no credential; exact user action in `docs/MODEL_SETUP.md` §1 |
| NVIDIA NIM workers | CONFIGURATION REQUIRED | profile ids default to `SET_...`; §2 of the same doc |
| Windows desktop actions | HARDWARE LIMITED | must run on the Windows host |
| Account connectors | CONFIGURATION REQUIRED | OAuth clients not supplied |
| Browser E2E (Playwright) on this host | BLOCKED | sandbox lacks `libnspr4`/`libnss3`, no root; jsdom component tests pass instead |
| Target-PC performance report | NOT RUN | requires the owner's i3-3240 machine; in-app fps/frame-time readout provided |
| Clean Windows install test | NOT RUN | this environment is Linux |

Release state for this build: **PARTIAL** — the core system is implemented and tested; the provider-dependent and Windows-specific items are honestly blocked/limited.
