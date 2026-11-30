# J.A.R.V.I.S. 5.0 — Final Project Build Pack

This pack is the implementation specification for a **new, standalone Windows desktop application**. It is not an upgrade of an earlier JARVIS repository. The intended build model is **Kimi K3.1 Pro** in the user's coding-agent environment. The finished application uses **Google Gemini Live for its primary voice coordinator with the Charon voice**, and **NVIDIA NIM-hosted models as configurable background workers**.

## Files in this pack

| File | Purpose |
|---|---|
| `01_MASTER_BUILD_PROMPT.md` | Paste this entire file into the Kimi-powered coding agent. It is the controlling build instruction. |
| `02_ARCHITECTURE_AND_DECISIONS.md` | System architecture, boundaries, data flow, security, and reliability decisions. |
| `03_AGENT_ROSTER_AND_ROUTING.md` | Dedicated agent roles, model profiles, orchestration, parallel execution, and four-gate verification. |
| `04_SKILLS_CATALOG.md` | Functional skill catalogue and acceptance conditions. |
| `05_PROMPT_LIBRARY.md` | Reusable system prompts for coordinator, agents, reviewers, repair, memory, and user-facing personality. |
| `06_ACCEPTANCE_TEST_PLAN.md` | Required test suites, demo journeys, release gates, and evidence format. |
| `07_SIX_STAGE_PROMPT_PACK.md` | The six original prompt-pack concepts adapted to this new Electron architecture. |
| `08_MODEL_AND_CREDENTIAL_SETUP.md` | Gemini Live / Charon and NVIDIA NIM provider configuration, including a required access check for Kimi K3.1 Pro. |
| `09_RELEASE_AND_OPERATIONS.md` | Packaging, backup, updates, incident learning, and operational runbooks. |
| `MODEL_REGISTRY_TEMPLATE.json` | Safe configuration template with placeholders only; contains no API keys. |
| `assets/reference/JARVIS_UI_REFERENCE.png` | The user's supplied J.A.R.V.I.S. interface screenshot, included as the visual source of truth. |

## Start sequence

1. Create a completely new project directory. Do not clone, import, or reuse the codebase of an earlier JARVIS project unless the user explicitly changes this requirement.
2. Make this build pack available to the coding agent in the project root, or paste `01_MASTER_BUILD_PROMPT.md` in full and ensure all referenced Markdown files are present.
3. Confirm the image exists at `assets/reference/JARVIS_UI_REFERENCE.png`.
4. Start the coding agent using Kimi K3.1 Pro. First ask it to complete the **preflight only**: inspect the machine, verify the model/API access, read the pack, and return GO/NO-GO plus the implementation plan. No project files may be changed before the user replies `CONTINUE`.
5. After the user replies `CONTINUE`, implement in vertical slices. Run tests after each slice. Do not claim a feature is complete without evidence.

## Non-negotiable truthfulness

No engineering prompt can guarantee zero defects, universal MCP compatibility, unlimited model capacity, or unrestricted access to every Windows operation. The acceptance criteria require real execution, independent verification, visible limitations, regression tests, and rollback. A task is reported complete only after its success criteria are actually met and evidence is recorded.
