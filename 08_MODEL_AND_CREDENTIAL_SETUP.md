# J.A.R.V.I.S. 5.0 — Model and Credential Setup

## 1. Separate the three model environments

### A. Build-time coding model

- Intended model: **Kimi K3.1 Pro**.
- Purpose: authoring source code, reading the repository, running available developer tools, fixing defects, and producing tests.
- This model is not automatically called by the shipped product.
- The exact coding-agent environment may provide access through its own integration or a model provider endpoint. Validate the actual route.

### B. Runtime conversation/audio

- Provider: Google Gemini Live API.
- `liveModelId`: exact current supported API model ID chosen by the owner.
- `voiceName`: `Charon`, after the selected Live model/API confirms availability.
- These are separate configuration properties. Never use `Charon` as a model ID.
- No other speech provider is permitted in this architecture.

### C. Runtime specialist workers

- Provider: NVIDIA NIM endpoints configured by the owner.
- Each worker model profile resolves to an actual model ID and endpoint.
- Use model capability metadata before routing: reasoning, tool/function calling, structured output, vision, context window, rate limit, and output limit.
- The NIM catalogue is dynamic. Refresh it and validate actual programmatic access before enabling models.

## 2. Important Kimi K3.1 Pro access caveat

NVIDIA's current model catalogue includes `kimi-k3.1-pro` and describes it as a 3T-class model with a 1M-token context and agentic coding focus. However, the NVIDIA Build page has also displayed a notice that its free trial endpoint is preview/playground-only and not open for programmatic API access. The API reference documents an OpenAI-compatible chat-completions shape, but the app must test the exact endpoint and account entitlement instead of assuming that the catalogue listing means a trial API key will work.

If the user's Kimi coding environment already runs Kimi K3.1 Pro through an authorized coding tool, that is sufficient for build-time use. It does not prove that the application can call the same model from a runtime NIM key. Mark unavailable runtime API access as `CONFIGURATION REQUIRED` or `BLOCKED` with evidence.

Official checks to consult during build:
- NVIDIA model catalogue: https://build.nvidia.com/models
- Kimi K3.1 Pro NVIDIA model page: https://build.nvidia.com/moonshotai/kimi-k3_1-pro
- NVIDIA API reference: https://docs.api.nvidia.com/nim/reference/moonshotai-kimi-k3_1-pro
- NVIDIA model support matrix: https://docs.nvidia.com/nim/large-language-models/reference/support-matrix/

## 3. Credential storage

Never place keys in source, Markdown prompts, screenshots, JSON committed to Git, renderer storage, localStorage, or log messages.

Suggested environment variables for development only:

```text
GOOGLE_GEMINI_API_KEY=
NVIDIA_NIM_API_KEY=
```

At runtime, store secrets using Electron `safeStorage` or an approved OS-backed credential manager. Store only opaque `credentialRef` IDs in the database. Do not store plaintext keys per agent. An agent may reference an independently configured credential alias; the secret itself is resolved only in the main process.

Add:
- connection test;
- masked key display;
- replace/revoke action;
- key rotation workflow;
- provider-level and agent-level credential alias mapping;
- log redaction tests;
- no credential export by default.

## 4. Provider settings model

```ts
interface ProviderProfile {
  providerId: string;
  displayName: string;
  endpointType: 'NVIDIA_NIM' | 'GOOGLE_GEMINI_LIVE';
  baseUrl?: string;
  modelId: string;
  credentialRef: string;
  capabilities: {
    textInput: boolean;
    imageInput: boolean;
    audioInput: boolean;
    audioOutput: boolean;
    toolCalling: boolean;
    structuredOutput: boolean;
    streaming: boolean;
  };
  contextLimit?: number;
  outputLimit?: number;
  maxConcurrency: number;
  timeoutMs: number;
  enabled: boolean;
  health: 'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE';
  lastCheckedAt?: string;
}
```

For Gemini Live, use a separate `voiceName` configuration object. Do not merge it into the model profile.

## 5. Agent-to-model profile mapping

The user may assign different NIM models to different roles. Provide an Apps/Models settings panel:
- select agent role;
- select provider/model profile;
- select credential alias;
- view supported capabilities;
- set concurrency and budget;
- run connection test;
- save only if validation passes.

If a chosen model cannot tool-call, do not route direct-action tasks to it. It may still provide analysis, while the local orchestrator executes the approved tool.

## 6. Startup validation

At first launch and after model settings change:
1. Validate key exists without showing it.
2. Validate endpoint DNS/TLS/reachability.
3. Check model access with a minimal safe request if the user approves any paid call.
4. Validate structured output/tool call only when required.
5. Record actual returned model ID if provider returns it.
6. Display state: healthy/degraded/configuration-required/blocked.
7. Prevent unavailable profiles from being selected for critical roles unless an explicit fallback is configured.

## 7. No silent provider substitutions

- No Fish Audio.
- No ElevenLabs.
- No browser `speechSynthesis`.
- No OS text-to-speech.
- No Anthropic runtime model or API key.
- No automatic replacement of Gemini Live with a different speech system.
- No automatic replacement of a failed NIM model with a different model unless the owner configured and can see that fallback.
