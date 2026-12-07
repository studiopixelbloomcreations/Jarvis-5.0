---
id: VAL-039
title: Literature Gaps: Local-First Sync
category: Research
tags: research,local-first,gaps
created: 2026-01-28
slug: literature-gaps-local-first-sync
links: 2
status: validated
---

# Literature Gaps: Local-First Sync

What the papers and engineering blogs still do not answer.

## Well covered
- CRDT convergence proofs for text (Kleppmann et al.).
- Version vectors and causal delivery.
- Tombstone compaction in principle.

## Thin
1. Operational experience with **schema migration across offline devices** — nearly no published data.
2. Cost of conflict *resolution UI*: nobody measures how often users actually resolve conflicts.
3. Security model for peer-to-peer sync without a trusted relay.

## Idea for a small study
Instrument an existing local-first app for three months and publish the conflict rate, the
resolution time, and how often the deterministic merge was actually wrong for users.

Related: [[CRDT Conflict Resolution Notes]], [[Local-First Architecture Overview]].
