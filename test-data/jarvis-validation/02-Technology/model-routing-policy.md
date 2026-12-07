---
id: VAL-012
title: Model Routing Policy
category: Technology
tags: ai,routing,models,policy
created: 2026-02-10
slug: model-routing-policy
links: 2
status: validated
---

# Model Routing Policy

How work is assigned to models when several are available.

| Task type | Profile | Why |
|---|---|---|
| Classification, extraction | fast | cheap, short context |
| Planning, synthesis | reasoning | needs coherence over long inputs |
| Code reading/writing | coding | trained on repositories |
| Structured tool calls | tooluse | reliable JSON output |
| Image understanding | vision | only profile with image input |
| Conversation and audio | live | the only speech-capable path |

## Rules
- A role is not a model. Two roles may share one deployment; say so in the UI.
- Never silently fall back from a failed provider to a different one.
- Missing credential is a configuration state, not an error to retry.
- Record the **actual** model id that produced each output.

Cross-reference: [[NVIDIA NIM Integration Notes]], [[Rate Limit Handling Playbook]].
