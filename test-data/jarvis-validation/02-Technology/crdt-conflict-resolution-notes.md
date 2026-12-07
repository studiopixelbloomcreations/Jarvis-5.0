---
id: VAL-008
title: CRDT Conflict Resolution Notes
category: Technology
tags: distributed-systems,crdt,conflict
created: 2026-01-13
slug: crdt-conflict-resolution-notes
links: 1
status: validated
---

# CRDT Conflict Resolution Notes

Notes from implementing a small text CRDT for a shared to-do list.

## Why CRDTs
Last-writer-wins loses data under concurrent edits. A CRDT guarantees convergence without a
coordinator, which is exactly what an offline-first client needs.

## Two families
| Family | Ordering | Cost | Good for |
|---|---|---|---|
| State-based (CvRDT) | merge function must be commutative | large payloads | small, rarely-changing state |
| Operation-based (CmRDT) | causal delivery required | small messages | text, lists |

## Lesson learned
The hard part was not the merge algorithm; it was garbage collection of tombstones.
An unbounded tombstone set turned a 40 KB document into a 3 MB one in six weeks.

See [[Local-First Architecture Overview]] for the surrounding design.
