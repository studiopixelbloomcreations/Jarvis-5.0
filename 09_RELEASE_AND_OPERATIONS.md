# J.A.R.V.I.S. 5.0 — Release and Operations Runbook

## 1. Development loop

For each vertical slice:

1. Update task ledger and acceptance criteria.
2. Create branch/worktree if modifying source.
3. Inspect existing implementation and tests.
4. Implement the smallest coherent change.
5. Run formatting, typecheck, lint, unit tests, and targeted integration tests.
6. Run security checks relevant to the change.
7. Have an independent reviewer inspect the diff.
8. Run all four verification gates.
9. Record evidence and close task only after pass.
10. Update docs and incident playbooks.

## 2. Self-repair operating procedure

- Runtime crash/defect → sanitized incident.
- Incident learner searches verified solutions.
- If verified playbook preconditions match, offer or apply only the documented safe recovery action permitted by policy.
- Otherwise defect triage reproduces the issue.
- Repair agent works in isolated branch/staging.
- Regression test is created/updated.
- Four-gate verification runs.
- Update candidate is packaged and tested.
- Last known-good version remains available for rollback.

Never let model-generated patches overwrite live application binaries directly. If the repair agent itself fails repeatedly, stop and surface a clear blocker instead of looping forever.

## 3. Incident record template

```yaml
incidentId: INC-YYYYMMDD-XXXX
createdAt: ISO-8601
status: OPEN | HYPOTHESIS | FIXED_UNVERIFIED | VERIFIED | REGRESSION | BLOCKED
component: string
appVersion: string
taskId: string
expected: string
observed: string
sanitizedError: string
reproduction: []
impact: LOW | MEDIUM | HIGH | CRITICAL
rootCause: UNKNOWN | HYPOTHESIS | CONFIRMED
attempts: []
fixReference: string | null
tests: []
verificationEvidence: []
regressionTestId: string | null
relatedIncidents: []
knownLimits: []
```

## 4. Update and rollback

- Version app and database schema separately.
- Package signed/reproducible builds where feasible.
- Before database migration or app update, create an integrity-checked backup.
- Apply update to staging/test install first.
- Run startup, smoke, migration, core task, memory, graph, voice-connectivity, and security checks.
- Promote only after gates pass.
- Keep previous app version and compatible data backup.
- On failed health checks, stop promotion and restore last known-good version/data using documented migration-safe rollback.
- Never claim rollback is available until it has been tested.

## 5. Backup and restore

Back up:
- SQLite database with consistent snapshot method;
- selected user-created notes/captures only according to user settings;
- agent/model configuration without secret values;
- user-selected settings and permissions (re-evaluate sensitive grants after restore);
- incident and verification records.

Do not back up plaintext API keys, browser cookies, or authentication tokens. Provide retention, destination, encryption, and delete controls. Test a restore into a clean temporary profile before release.

## 6. Release checklist

- [ ] Clean Windows installation tested.
- [ ] Startup/restart/shutdown tested.
- [ ] Secure Electron settings audited.
- [ ] Gemini Live and Charon exact access tested.
- [ ] NIM profiles tested individually.
- [ ] Model routing and bounded parallelism tested.
- [ ] Permission manager and emergency stop tested.
- [ ] Voice interruption/reconnect tested.
- [ ] Galaxy indexing/search/source navigation tested.
- [ ] Memory capture/edit/delete tested.
- [ ] Incident creation and verified fix promotion tested.
- [ ] Apps/MCP discovery/connect/revoke tested.
- [ ] Four verification gates tested.
- [ ] Security and privacy test suite passed.
- [ ] Resource/performance report on target PC recorded.
- [ ] Backup/restore tested.
- [ ] Update rollback tested.
- [ ] No fake/mock path enabled in production build.
- [ ] All blockers and configuration-required features shown in UI and report.

## 7. User-facing release states

- `RELEASE_CANDIDATE`: all mandatory achievable release gates passed; remaining external integrations clearly marked.
- `PARTIAL`: core system runs but one or more mandatory features or gates are incomplete.
- `BLOCKED`: essential dependency, permission, or environment prevents further verification.

Never label a build “final” merely because the installer exists. The release can be named J.A.R.V.I.S. 5.0 while continuing to receive tested maintenance updates.
