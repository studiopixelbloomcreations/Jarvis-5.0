---
id: VAL-011
title: NVIDIA NIM Integration Notes
category: Technology
tags: ai,nvidia,nim,api
created: 2026-02-03
slug: nvidia-nim-integration-notes
links: 2
status: validated
---

# NVIDIA NIM Integration Notes

Working notes for calling hosted NIM endpoints from a local Node service.

## Request shape
```json
{
  "model": "<exact-model-id>",
  "messages": [{"role": "user", "content": "..."}],
  "max_tokens": 900,
  "temperature": 0.3
}
```

## Rules that saved time
1. Never infer a model id from a marketing name; read it from `/v1/models` for your own key.
2. Treat catalogue presence as different from programmatic access — they diverge.
3. Handle 429 explicitly with a bounded queue, not blind retries.
4. Health checks should call `/models` (metadata only) rather than spending tokens.

## Failure modes observed
- 401 on a rotated key (fails fast, good).
- 404 when the model id is valid for another account tier.
- Long tail latency for large `max_tokens` values.

Linked: [[Model Routing Policy]], [[Rate Limit Handling Playbook]].
