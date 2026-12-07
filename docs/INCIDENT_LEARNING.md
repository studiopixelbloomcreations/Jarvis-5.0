# Incident learning and staged updates

## Lifecycle (implemented in `src/server/core/incidents.ts`)

```text
failure -> sanitize (redaction) -> fingerprint -> dedup against open incidents
        -> HYPOTHESIS (root cause explicitly labelled)
        -> minimal fix reference + tests -> FIXED_UNVERIFIED
        -> regression test id + repeatable evidence -> VERIFIED
        -> recurrence detected -> REGRESSION (reopened, never silently "still fixed")
```

Rules enforced by code and tests:

1. A sanitized error is stored; secrets are scrubbed first (EVO-008).
2. Identical `component|error|observed` triples deduplicate to one incident (EVO-002).
3. `setHypothesis()` keeps `rootCause = HYPOTHESIS`; it never becomes a fact on its own (EVO-003).
4. `promoteToVerified()` **rejects** promotion without a regression test id and at least one evidence entry (EVO-004).
5. `reopen()` sets `REGRESSION` and appends an attempt entry (EVO-005).
6. `verifiedPlaybooks()` only returns `VERIFIED` records.

Gate failures create incidents automatically and trigger a bounded repair cycle (max 2) that can repair FTS drift and stale links, then re-run all gates. If repair cannot help, the task ends `PARTIAL`/`BLOCKED` with the evidence attached. It never becomes `COMPLETE`.

## Staged updates and rollback (implemented in `src/server/core/updates.ts`)

`POST /api/updates/stage` performs, in order:

1. consistent SQLite backup (`VACUUM INTO`) plus an integrity check;
2. snapshot of `src/`, `package.json`, `tsconfig.json`, `vite.config.ts` into `data/updates/last-good` with a tree hash;
3. a compiler gate (`tsc -p tsconfig.server.json --noEmit`);
4. records `STAGED` or `TEST_FAILED` with evidence in `data/updates/<id>/update.json`.

`POST /api/updates/rollback {backupPath}` restores the pre-update database, keeps a pre-rollback copy, and audits the action. Covered by `tests/backup.test.ts`.

**Deliberately not implemented:** automatic promotion of new application source into the running installation. That needs an out-of-process build, review and restart; doing it inside the live process would violate the spec's own rule against mutating live core files. The honest consequence: self-repair produces proposed patches and verified playbooks, not silent self-rewrites.

## Windows PowerShell 5.1: `$PSScriptRoot` is empty inside `param()` defaults

**Incident (December 2026).** The first run of `scripts/install-jarvis-command.ps1`
on the owner's machine failed before doing anything:

```
Split-Path : Cannot bind argument to parameter 'Path' because it is an empty string.
  [string]$Repo = (Split-Path -Parent $PSScriptRoot),
```

**Root cause.** In Windows PowerShell 5.1 the parameter block is evaluated before
the script scope exists, so `$PSScriptRoot` is still `''` when a `param()` default
uses it. PowerShell 7 populates it earlier, which is why the script passed a
PS7 parse-and-run check and still failed on the machine that matters.

**Fix (applied).** Parameter defaults are now empty and everything is resolved in
the script body, where `$PSScriptRoot` is reliable, with a documented fallback to
`Split-Path -Parent $MyInvocation.MyCommand.Path` for ISE / dot-sourced runs.
Both launchers also `throw` a clear message instead of handing an empty string to
`Split-Path`, and the installer verifies `package.json` exists before writing a
shim, so pointing it at the wrong folder can no longer produce a broken command.

**Lessons.**

1. "It parses under PowerShell 7" is not evidence that it runs under the
   PowerShell that ships with Windows. Test the *failure mode*, not just the code
   path: the fallback branch here was exercised by forcing the empty-variable
   branch in a temporary copy.
2. Never resolve a path in a `param()` default. Resolve in the body, validate,
   then use.
3. A guard that fails loudly (`does not look like the J.A.R.V.I.S. project`) is
   worth more than a guard that half-succeeds.
