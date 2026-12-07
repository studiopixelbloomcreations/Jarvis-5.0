---
id: VAL-010
title: Event Sourcing Basics
category: Technology
tags: architecture,event-sourcing,patterns
created: 2026-01-27
slug: event-sourcing-basics
links: 1
status: validated
---

# Event Sourcing Basics

Store the sequence of things that happened; derive current state by replay.

## Shape
```text
append(event) -> log[0..n]
state = fold(events)
```

## When it pays off
- Audit is a first-class requirement.
- Multiple read models need the same history.
- Time travel or replayable bug fixes matter.

## When it hurts
- Simple CRUD becomes a projection pipeline.
- Schema evolution of old events is permanent work.
- "Just read the current value" needs a projection, not a table.

## Practical compromise
Keep a normalised current-state table alongside the event log. Write both in one transaction;
rebuild the table from the log if they ever diverge.

See also [[Local-First Architecture Overview]].
