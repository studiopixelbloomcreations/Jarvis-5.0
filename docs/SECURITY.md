# Security and permissions

## 1. Trust boundaries

| Boundary | Control |
|---|---|
| Browser <-> service | Bearer owner token (SHA-256 compared with `timingSafeEqual`); cross-origin state changes rejected by an `Origin` check; WS requires the token and a matching host |
| Service <-> providers | Credentials resolved inside the process only; provider base URLs never reach the renderer |
| Service <-> filesystem | Every path canonicalised and confined to `JARVIS_ALLOWED_ROOTS`; `..`, NUL, symlink escape and paths outside the roots are rejected |
| Service <-> shell | Fixed command ids from an allowlist, `shell: false`, no user-supplied arguments |
| Model output <-> system | Model text is data. It cannot grant permissions, change prompts or call tools (the Live session's tool calls are answered with a refusal) |
| Documents/web/MCP <-> system | Treated as untrusted; injection text is indexed as content only (see `tests/security.test.ts`) |

## 2. Permission tiers (implemented in `src/server/core/permissions.ts`)

| Tier | Behaviour |
|---|---|
| `READ_ONLY` | Allowed, always audited |
| `SAFE_REVERSIBLE` | Allowed inside pre-approved scope (workspace roots / app storage); grants can widen a scope |
| `SENSITIVE` | Needs a persisted grant, otherwise a single confirmation |
| `HIGH_IMPACT` | Always confronts the owner immediately before execution; a stored grant is not enough |
| `BLOCKED` | Never executed (reserved; no capability currently uses it) |

Emergency stop: `POST /api/emergency-stop {engage:true}` denies every non-read-only capability immediately and is covered by tests.

## 3. Credential vault

- AES-256-GCM, random IV per record, auth tag stored with the ciphertext.
- Key from `JARVIS_VAULT_KEY` (SHA-256) or a generated `data/vault.key` (mode 0600).
- Only opaque ids (`nvidia-nim-primary`, `google-gemini-primary`, ...) appear in the DB, API and agent configuration. `vault.list()` returns a masked hint only.
- **Documented limitation:** without Electron `safeStorage` the vault is protected by file permissions plus a local key file, not by an OS keychain. Anyone with read access to the data directory and key file can decrypt it. Move `data/` to an encrypted volume and/or supply `JARVIS_VAULT_KEY` from an OS secret store.

## 4. Redaction

`src/server/core/logging.ts` scrubs Google/NVIDIA/OpenAI-style keys, `Bearer` headers and `apiKey|token|password|secret` pairs **before** serialisation. G3 fails a task whose evidence contains secret-shaped material; memory capture refuses such text.

## 5. Desktop capability limits

| Capability | Platform | Notes |
|---|---|---|
| `desktop.launch_app` | win32 only | Fixed app allowlist; PowerShell `Start-Process`; process read-back |
| `desktop.clipboard_read/write` | win32 only | Requires confirmation/grant; values are not logged |
| `desktop.screenshot` | win32 only | Written under `data/screenshots`; requires grant |
| `shell.exec` | any | Allowlist (`git-status`, `git-branch`, `node-version`, `npm-version`, `uptime`, `disk-free`) |
| `fs.*` | any | Confined to allowed roots; delete is `HIGH_IMPACT` and quarantines a copy |

On non-Windows hosts these return `PLATFORM_UNSUPPORTED` with the exact required action. There is no pretence of control.

## 6. Verification performed

`tests/security.test.ts` covers: unauthenticated access, wrong token, cross-origin POST, path traversal, symlink escape, NUL bytes, unallowlisted commands, malformed tool input, confirmation-before-delete, emergency stop, secret redaction, credential-looking memory, vault secrecy at rest and document-borne prompt injection.

`tests/api.test.ts` additionally proves the health probe leaks no token and that malformed payloads are rejected at the schema boundary.
