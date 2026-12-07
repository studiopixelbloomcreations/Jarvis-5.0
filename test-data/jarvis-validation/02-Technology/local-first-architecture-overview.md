---
id: VAL-007
title: Local-First Architecture Overview
category: Technology
tags: architecture,local-first,sync
created: 2026-01-06
slug: local-first-architecture-overview
links: 2
status: validated
---

# Local-First Architecture Overview

Local-first software keeps the authoritative copy on the user's device and treats the network
as an enhancement, not a requirement.

## Core properties
1. Data lives locally; the app works offline by construction.
2. Sync is asynchronous and eventually consistent.
3. Conflicts are resolved deterministically (CRDTs) or surfaced to the user.
4. The server is a relay and backup, not the source of truth.

## Where it breaks down
- Multi-device editing without a merge strategy produces silent data loss.
- Schema migrations must handle devices that have been offline for months.

## Implementation notes
```text
write path:  UI -> local log -> apply optimistically -> enqueue sync op
read path:   UI -> local snapshot (never blocks on network)
sync:        pull deltas -> merge -> publish change events
```

Compare with [[Event Sourcing Basics]] and [[CRDT Conflict Resolution Notes]].
