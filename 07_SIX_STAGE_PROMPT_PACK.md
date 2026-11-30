# J.A.R.V.I.S. 5.0 — Six-Stage Prompt Pack Integration

These six stages preserve the original prompt-pack concepts—Galaxy, Brain, Voice, Fly-to-Source, Personality, and Total Recall—but adapt them to the fresh Electron/React/Three.js/SQLite architecture. They are not six disconnected demos. They are vertical slices of the same product and share one schema, task system, permission service, graph, and UI state.

Run them in order after the master prompt's `CONTINUE` gate. Kimi K3.1 Pro must implement, test, and document each stage before proceeding to the next.

---

## STAGE 1 — THE GALAXY

```text
Implement the J.A.R.V.I.S. 5.0 Knowledge Galaxy using the supplied assets/reference/JARVIS_UI_REFERENCE.png as the mandatory visual reference.

Use the existing Electron + React + TypeScript + Three.js stack. Do not use an unrelated standalone Python server, CDN-only single-page prototype, mutable array-index IDs, or fake demo counts. The main app service is the source of truth.

Create a local indexing service for user-selected Markdown and supported document sources. Every node and edge must have a stable string ID. Store source path/URI, content hash, title, category, excerpt, created/updated timestamps, and provenance. Create relationships from explicit wikilinks and carefully scoped title/entity references, with relationship confidence and origin. Handle duplicate filenames, renames, missing files, permissions, and partial indexing.

Build the visual galaxy with the reference's left inspector/hubs panel, center graph, top view controls, right filters/reactor, and bottom command dock. Implement fit, orbit, top view, filter, select, neighbor highlight, source inspector, relation/path view, and camera fly-to-source. Use real graph service events to update the scene.

Performance requirements: batch updates, instance repeated geometry, bound labels/edges, adaptive pixel ratio, pause idle animation when hidden, reduced-motion and low-power modes, and 2D/list fallback. All navigation/search/inspection functionality must remain available in reduced modes.

Do not report the stage complete until tests prove stable IDs, correct counts, incremental indexing, source selection, graph consistency after restart, and low-power behavior.
```

## STAGE 2 — THE BRAIN

```text
Connect the Galaxy to the unified J.A.R.V.I.S. memory/retrieval system.

Implement SQLite persistence, FTS retrieval, source ranking, conversation context, task/project context, and grounded response assembly. A document-grounded answer must include the actual source IDs it used. A question unsupported by indexed material must be acknowledged rather than fabricated.

Implement secure provider adapters: Gemini Live is the primary conversational coordinator, while NVIDIA NIM model profiles power background research/reasoning/coding agents. Keep API keys out of the renderer and store them through secure credential references. Validate model IDs and endpoint capability before enabling a profile.

Create a typed TaskRequest, TaskPlan, AgentRun, EvidenceRef, VerificationGateResult, and TaskResult contract. Persist the task ledger. Implement bounded parallelism, dependencies, cancellation, deadlines, rate limits, retry policies, and restart recovery.

Do not let models directly mutate the database or filesystem. They propose typed actions that pass through the orchestrator, permission manager, and tool gateway.

Test grounded answers, source provenance, missing coverage, task recovery, agent output validation, model unavailability, and secret filtering.
```

## STAGE 3 — THE VOICE

```text
Implement the two-way voice interface exclusively through the configured Google Gemini Live API. Use the validated Live model ID and a separately configured voiceName of Charon.

Implement microphone permission UI, push-to-talk, live bidirectional audio, streaming output, transcripts, stop-speaking, barge-in, cancellation, bounded buffering, sequence handling, reconnect/backoff, expired-session recovery, mute, and visible degraded state. Keep typed input available at all times.

The live session is the conversational coordinator. Longer tasks are handed to the local orchestrator and NVIDIA NIM workers. Do not run long tool workflows inside the audio event loop. Progress announcements must be driven by task-ledger events.

There is no Fish Audio, ElevenLabs, browser speechSynthesis, OS TTS, or hidden alternative speech provider. When Gemini Live audio is unavailable, tell the truth and use text.

Test microphone denial, invalid API credentials, model mismatch, Charon availability, barge-in, cancellation, stale audio prevention, network loss, session expiry, and text fallback.
```

## STAGE 4 — THE MAGIC / FLY-TO-SOURCE

```text
When a task answer is grounded in indexed notes or documents, use the exact source IDs recorded by the retrieval service. Fly the camera to the strongest source, highlight its actual neighbors, and open the source excerpt in the inspector. For multiple relevant sources, frame the verified source cluster rather than picking an unrelated node.

For web research, show source cards with title, domain, date, retrieved time, key claim, and source reference. Web sources do not become personal knowledge-graph nodes unless the user explicitly saves them or a configured policy imports them.

Never fabricate or substitute a graph node to create a cinematic effect. If no source is used, do not animate the camera to a random node. Keep spoken answers concise; detailed evidence remains in the Workshop.

Test source IDs against retrieval results, multi-source cluster framing, no-source behavior, deleted/moved source behavior, and graph updates during a task.
```

## STAGE 5 — THE PERSONALITY

```text
Implement the J.A.R.V.I.S. personality as an original, consistent style: composed, capable, articulate, politely British, slightly dry-witted, and concise. The assistant may occasionally address the user as “sir,” but should not overuse it or imitate copyrighted movie dialogue.

Prioritize actual task execution. For a clear, authorized task, create a task record, run it, and report real status. Do not say “I'll try,” “I'll see what I can do,” “wait,” or “I have failed you” as filler. Do not narrate fake progress. If blocked, state the exact missing permission, account, hardware, or API condition and what is needed.

Only say complete after the canonical TaskResult is COMPLETE and all four required verification gates pass. On partial completion, list completed and incomplete parts. Speak the short summary through Gemini Live/Charon and display detail/evidence in the Workshop.

Implement personality settings for verbosity, humor level, and formality while retaining safety, truthfulness, and clear status language.
```

## STAGE 6 — TOTAL RECALL

```text
Implement user-directed memory capture and governed background memory learning.

When the user says “remember that …” or invokes an explicit capture command, create a memory candidate, sanitize secrets, assign category/provenance/confidence/retention, deduplicate, persist successfully, index it, update the graph, then confirm. If persistence or indexing fails, report that it was not fully saved.

Memory classes include working context, profile memory, project memory, episodic memory, semantic relations, and incident memory. Provide controls to view, edit, correct, export, delete, pause, and configure retention. Detect contradictions instead of silently overwriting one value.

Every confirmed app or task defect creates a structured incident. Keep proposed fixes as hypotheses. Only verified fixes with reproducible tests become reusable solutions. Repair JARVIS code in an isolated branch/staging copy, run the regression suite and all four gates, keep a backup, and roll back failed updates.

Test capture, duplicate detection, contradiction, secret filtering, delete/export, restart persistence, incident creation, hypothesis status, verification promotion, regression detection, and update rollback.
```

---

## Stage completion record

For each stage, produce a report with implemented files, behavior demonstrated, tests executed, test output, known limitations, and status. A stage is not complete because the UI renders; its acceptance tests must pass. The master release criteria still apply after all six stages.
