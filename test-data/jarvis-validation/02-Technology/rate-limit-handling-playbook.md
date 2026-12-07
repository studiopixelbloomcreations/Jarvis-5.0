---
id: VAL-013
title: Rate Limit Handling Playbook
category: Technology
tags: api,reliability,backoff
created: 2026-02-17
slug: rate-limit-handling-playbook
links: 1
status: validated
---

# Rate Limit Handling Playbook

A short playbook for 429s and quota exhaustion.

## Policy
1. Read `Retry-After` when present; otherwise exponential backoff with full jitter.
2. Cap concurrency per provider profile (start at 2).
3. After three consecutive failures, open a circuit breaker for 30 seconds.
4. Surface the breaker state to the caller as `RATE_LIMITED`, not a generic error.
5. Never fan out retries across workers — that converts a rate limit into an outage.

```ts
const delay = Math.min(cap, base * 2 ** attempt) * (0.5 + Math.random() / 2);
```

## What we refuse to do
- Queue unboundedly: a 10k-item queue hides the real constraint.
- Silently downgrade to a cheaper model: output quality changes without notice.

Related: [[NVIDIA NIM Integration Notes]].
