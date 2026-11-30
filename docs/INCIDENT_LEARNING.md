# J.A.R.V.I.S. 5.0 — Incident Learning Documentation

**Status:** Source-derived contract documentation; not proof of implemented runtime self-evolution.
**Authority:** `src/shared/contracts/incidents.ts`, `CONTRACTS_v1.md`, `01_MASTER_BUILD_PROMPT.md`, `09_RELEASE_AND_OPERATIONS.md`, `07_SIX_STAGE_PROMPT_PACK.md`.
**Contract owner:** Agent 11. Incident implementation owner: Agent 06. Independent security/adversarial review: Agent 10. Author cannot be sole independent reviewer.

## 1. Core rule

**An unverified model guess is a `HYPOTHESIS`, never truth.** Incident learning must preserve failed attempts, distinguish unknown root cause from confirmed root cause, verify fixes repeatably, require independent review, and never silently rewrite live code. `VERIFIED` requires repeatable evidence and all relevant gates. No secrets or unnecessary personal data in incidents.

A learned `Playbook` is reusable only after verified promotion. Unknown or incomplete evidence remains `UNKNOWN`, `BLOCKED`, `WONT_FIX`, `FIXED_UNVERIFIED`, or `HYPOTHESIS`, as applicable; it is not promoted to `VERIFIED`.

## 2. `IncidentState`

Exact vocabulary from `IncidentStateSchema` / `INCIDENT_STATES`:

- `OPEN`
- `HYPOTHESIS`
- `FIXED_UNVERIFIED`
- `VERIFIED`
- `REGRESSION`
- `WONT_FIX`
- `BLOCKED`

`VERIFIED` only after repeatable verification + relevant gates. Recurrence reopens / marks `REGRESSION`. `BLOCKED` records an exact external dependency; `WONT_FIX` records an intentional non-repair; neither is `VERIFIED`.

## 3. Root cause

`RootCauseStatusSchema`: `UNKNOWN | HYPOTHESIS | CONFIRMED`.

- `UNKNOWN`: no supportable root-cause conclusion.
- `HYPOTHESIS`: suspected cause not yet proven.
- `CONFIRMED`: cause supported by repeatable evidence, not model confidence.

Root cause confirmation does not by itself verify the fix.

## 4. Severity

`IncidentSeveritySchema`: `LOW | MEDIUM | HIGH | CRITICAL`. Severity is impact assessment, not verification status. No severity value upgrades a fix to `VERIFIED`.

## 5. `Incident` shape

Contract `IncidentSchema` fields:

- `incidentId` — `INC-YYYYMMDD-XXXX`; required non-empty string.
- `createdAt` — ISO-8601; `updatedAt?`.
- `status` — `IncidentState`, default `OPEN`.
- `component`; optional `appVersion`, `schemaVersion`, `environment`, `taskId`, `correlationId`.
- `expected`; `observed`; optional sanitized `sanitizedError`.
- `logRefs[]`; `testRefs[]`; `reproduction[]`; optional `frequency`.
- `severity` default `MEDIUM`; optional `impact`.
- `rootCause` default `UNKNOWN`.
- `hypotheses[]`; `attempts[]`; optional `authorAgentId`.
- `fixReference` nullable default `null`; optional `verifiedFix`.
- `tests[]`; `verificationEvidence[]`; nullable `regressionTestId`; `relatedIncidents[]`; `knownLimits[]`; optional `duplicateOf`.

All incident content is sanitized; no secrets. Untrusted logs/source content remains isolated. `attempts` preserves failed fixes rather than promoting them. Deduplicate correlated incidents with `duplicateOf` / `relatedIncidents`. `fixReference` is not verification evidence.

## 6. `Hypothesis`

`HypothesisStatusSchema`: `PROPOSED | TESTING | CONFIRMED | REJECTED`.

Hypothesis fields: `id`, `incidentId`, `statement`, `status` default `PROPOSED`, optional `proposedBy`, optional `diagnosticExperiment`, `evidence[]`, optional `createdAt`, optional `resolvedAt`. A hypothesis is a proposed suspected root cause/fix, not truth. Confidence is not evidence. `CONFIRMED` requires supporting evidence; `REJECTED` preserves refuted hypotheses. A minimal diagnostic experiment should be recorded.

## 7. `VerifiedFix`

`VerifiedFixSchema` fields:

- `id`; `incidentId`; optional `hypothesisId`.
- optional `patchReference` — minimal patch diff/commit/artifact reference.
- optional `isolatedBranch`, `isolatedWorktree`; optional `authorAgentId`.
- `reviewerAgentIds[]` — independent reviewers, not author; Gate 3.
- optional `regressionTestId`.
- `tests[]`; `evidence[]`; `verificationEvidence[]`.
- `verificationState` default `FIXED_UNVERIFIED`; must be `VERIFIED` to count as learned solution.
- optional `rollbackInstructions`; optional `commitReference`; optional `createdAt`.

A verified fix must be minimal, isolated, independently reviewed, repeatable, regression-tested, supported by evidence, and reversible. Required verification includes targeted tests + full relevant suite + static checks + security checks + regression. `FIXED_UNVERIFIED` is not `VERIFIED`. Rollback instructions must be tested before rollback is claimed; last known-good app and compatible data are preserved. No live in-place edits. No self-update of live code. No plaintext secrets in backup/rollback material. No model patch overwrites binaries.

## 8. `Playbook`

`PlaybookSchema` fields: `id`, `title`, `incidentIds[]`, optional `verifiedFixId`, `applicabilityConditions[]`, `preconditions[]`, `knownLimits[]`, `detectionSignals[]`, optional `rootCause`, optional `fix`, optional `regressionTestId`, `evidence[]`, `verified` default `false`, optional `safeRecoveryAction`, optional `createdAt`, optional `updatedAt`.

A `Playbook` records applicability, preconditions, detection, root cause, fix, regression, evidence, known limits, verified status, and safe recovery action. Only repeatably verified playbooks are reusable. `safeRecoveryAction` is permitted only under policy; safe recovery never bypasses permissions, confirmation, cancellation, audit, or sanitization. Unknown applicability means not reusable.

## 9. `IncidentService`

Contract `IncidentService` surface; Agent 06 implements:

- `capture(input)` — capture sanitized incident without caller-provided `incidentId`, `createdAt`, or `status`.
- `get(incidentId)` — return incident or `null`.
- `list(filter?)` — filter optional `status`, `component`.
- `addHypothesis(incidentId, hypothesis)` — add hypothesis without caller-provided `id`, `incidentId`.
- `recordAttempt(incidentId, attempt)` — append attempt incl. failed attempts.
- `promoteVerified(incidentId, fix)` — promote verified fix only after repeatable verification + relevant gates; input excludes `id`, `incidentId`.
- `promotePlaybook(incidentId, playbook)` — promote verified playbook; input excludes `id`, `incidentIds`.
- `reopen(incidentId, reason)` — verified issue recurs → reopen/regression.

No background learner rewrites live code.

## 10. Incident workflow

1. **Capture** sanitized observed vs expected, component/version/environment, task/correlation IDs, reproduction, logs/test refs, frequency, severity, impact.
2. **Deduplicate** against prior incidents; link duplicates/related incidents.
3. **Root cause** remains `UNKNOWN` until evidence supports `HYPOTHESIS`, then `CONFIRMED`.
4. **Hypotheses** add minimal diagnostic experiments; preserve `PROPOSED`/`TESTING`/`CONFIRMED`/`REJECTED`.
5. **Attempts** record all failed attempts and fixes; no silent discard.
6. **Repair** in isolated branch/worktree; minimal patch; no live edit; no secret exposure.
7. **Verify** repeatable reproduction + targeted tests + relevant full suite + static/security + regression + rollback readiness.
8. **Independent review** Gate 3; author cannot be sole reviewer; no hidden `BLOCKED`; no `NOT_RUN` as `PASS`.
9. **Promote** `FIXED_UNVERIFIED` → `VERIFIED` only with evidence + all relevant gates; create verified `Playbook` only after promotion.
10. **Monitor** recurrence; `REGRESSION` / reopen; preserve known limits.

## 11. Four-gate verification

`REQUIRED_VERIFICATION_GATE_COUNT=4`; `VerificationGateResultStatus=PASS|FAIL|BLOCKED`.

1. `GATE_1_REQUIREMENT_MATCH`
2. `GATE_2_EXECUTION_PROOF`
3. `GATE_3_INDEPENDENT_ADVERSARIAL_REVIEW`
4. `GATE_4_REGRESSION_AND_INTEGRATION`

No incident fix or playbook promotion with `FAIL`/hidden `BLOCKED`. After code change, re-run all four. Gate 3 independent adversarial review is required. `BLOCKED != COMPLETE`, `BLOCKED != VERIFIED`, `NOT_RUN != PASS`.

## 12. Self-update interaction

Incident learning does not authorize self-update. Updates are separate staged operations with backup, integrity/version checks, staged verification, four gates, security, rollback, transactional migration, restore verification, and no production self-update without explicit authorization. See `src/shared/contracts/updates.ts`, `docs/SECURITY.md`, `docs/RELEASE_CHECKLIST.md`. No unverified learned playbook may patch live binaries or override policy.

## 13. Current honesty limits

No runtime incident service, automatic repair, independent review, regression suite, rollback, self-update, or live incident feed is claimed by this document. It documents required contracts and workflow. `CONFIGURATION_REQUIRED`, `PERMISSION REQUIRED`, `HARDWARE LIMITED`, `BLOCKED`, `PARTIAL`, or `NOT IMPLEMENTED` remain honest states where applicable.
