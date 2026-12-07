---
id: VAL-052
title: Glossary: One Word, Many Meanings
category: Mixed Content
tags: glossary,ambiguous,reference
created: 2026-02-12
slug: mixed-glossary-one-word-many-meanings
links: 4
status: validated
---

# Glossary: One Word, Many Meanings

The same keyword with genuinely different meanings — useful for testing whether search confuses them.

## Backup
1. *Databases* — a consistent copy taken with `VACUUM INTO`, verified with `integrity_check`
   (see [[Backup and Restore Runbook]]).
2. *Personal* — a fallback plan for people, not data: "who covers the on-call if I am ill".
3. *Music* — an instrumental track behind a vocalist.
4. *Conversation* — "backup" meaning support, as in a demonstration or a claim.

## Index
1. *Databases* — a B-tree that speeds up lookups (see [[Query Optimisation Checklist]]).
2. *Knowledge management* — the act of making documents searchable (see [[Index Before You Organise]]).
3. *Finance* — a market benchmark, e.g. a stock index.
4. *Books* — the alphabetical list at the back.

## Model
1. *AI* — a trained parameter set (see [[Model Routing Policy]]).
2. *Science* — a falsifiable description of a system.
3. *Business* — a revenue structure.
4. *Design* — a small-scale representation of a physical thing.

Rule for retrieval testing: a query for "backup" should surface both the database runbook and the
on-call fallback note, and the ranking should be explainable.
