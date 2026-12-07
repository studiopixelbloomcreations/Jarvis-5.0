# Model and credential setup

Three environments, never to be confused:

| Environment | Model | Where it runs |
|---|---|---|
| Build-time | the coding agent that authored this repository | outside the product |
| Runtime conversation/audio | Google **Gemini Live** (`gemini-4-live`) + voice **Charon** | hosted |
| Runtime central brain | **NVIDIA NIM** `nvidia/nemotron-3-ultra-550b-a55b` | hosted |
| Runtime specialists | the *same* central brain, one role per agent | hosted |

## 1. Google Gemini Live (voice coordinator)

1. Create an API key in Google AI Studio for the account you will use.
2. In the app: **Settings -> Models -> Credentials** -> store it with id `google-gemini-primary`.
3. In the same panel, set the `gemini.live` profile's **exact model id** (the id your key's model list returns). Placeholders starting with `SET_` are rejected at call time.
4. Press **Save**, then **Health check**. The check calls `GET /v1beta/models` (metadata only, not billed) and reports `HEALTHY` only if your exact id is present.
5. In **Settings -> Voice**, set the voice name (`Charon`). The voice name is a separate setting and is never a model id.
6. Start the microphone from the dock. If the credential or model id is missing the app stays `UNCONFIGURED` and says so; there is no fallback TTS (no browser `speechSynthesis`, no OS TTS, no third-party speech vendor).

Protocol: `BidiGenerateContent` over WSS with `responseModalities: ['AUDIO']`, `prebuiltVoiceConfig.voiceName`, input/output transcription enabled. PCM16 16 kHz up, PCM16 24 kHz down. Barge-in suppresses model audio immediately and signals an activity boundary upstream. Reconnect uses exponential backoff plus jitter, max 5 attempts, and never replays completed audio.

**Not verified in this environment:** no Google credential was available, so the live path is `IMPLEMENTED, NOT VERIFIED`. Test procedure: start the app, add the key, set the model id, run the health check, hold a conversation and interrupt mid-sentence.

## 2. NVIDIA NIM (the single central brain)

1. Create a NIM API key (`nvapi-...`).
2. Store it as credential id `nvidia-nim-primary`, or set `JARVIS_NIM_API_KEY` once.
3. Set **one** model id: `JARVIS_NIM_MAIN_MODEL=nvidia/nemotron-3-ultra-550b-a55b`.
   Every specialist agent runs on it. The old per-profile `JARVIS_NIM_MODEL_*`
   variables are optional overrides and should be left empty unless you have a
   specific reason to make one role use a different model.
4. Verify with `POST /api/orchestration/registry` (metadata only, not billed):
   it lists the model ids your credential may use and says whether the configured
   brain id is among them. It never substitutes a different model.
5. **Health check** each profile: `GET {baseUrl}/models` with the key.
   - `HEALTHY` - id present in your account's list.
   - `DEGRADED` - endpoint reachable but the id is absent (catalogue is not access).
   - `UNAVAILABLE` - key rejected.
   - `CONFIGURATION_REQUIRED` - placeholder id or missing credential.
5. Optionally set per-profile concurrency (1-8). Defaults stay low (1-2) because the pool also enforces `MAX_WORKERS = 3`.

NIM is used for research synthesis (A13), independent review (A35) and every other `executor: 'nim'` role. Until it is configured those steps report `CREDENTIAL_MISSING` with the exact remediation text, and the orchestrator composes answers **extractively from your own notes** instead of inventing content.

## 3. Web search (optional)

`Settings -> Models -> Web search provider`: choose `brave`, store the key (e.g. id `brave-search`), set `search.credentialRef`. Until then `web.search` returns `CREDENTIAL_MISSING` **before** any consent prompt.

## 4. What this build will not do

- Use Fish Audio, ElevenLabs, browser/OS TTS or Anthropic at runtime.
- Invent a model id from a nickname (Hydrogen/Argon/Neon/Kimi are not model ids here).
- Claim a worker is connected because a profile exists.
- Silently swap a failed provider for a different one.

## 5. Rotation and revocation

Replace a credential in the vault at any time (revoke, then store). Profiles reference ids, so no code change is needed. Removing a credential downgrades the dependent profiles to `CONFIGURATION_REQUIRED` on the next health check.
