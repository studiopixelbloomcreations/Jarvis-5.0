---
id: VAL-022
title: Teaching Relational Databases
category: Education
tags: teaching,database,curriculum
created: 2026-01-23
slug: teaching-relational-databases
links: 1
status: validated
---

# Teaching Relational Databases

A five-session sequence that has worked with mixed-ability groups.

## Sessions
1. Tables, rows, keys — build a library schema on paper first.
2. SELECT and filtering — students write queries against a seeded database.
3. Joins — start with two tables, then three, then a deliberate mistake to debug.
4. Normalisation — one bad schema, refactored together.
5. Transactions and indexes — what breaks at 10× data.

## What not to do
- Do not start with SQL syntax; start with the data model.
- Do not use a toy schema with no relationships; joins are the point.
- Do not skip the "why is this slow" session; it is the one they remember.

See [[Query Optimisation Checklist]] for the session-5 handout.
