---
id: VAL-023
title: Query Optimisation Checklist
category: Education
tags: database,sql,performance,checklist
created: 2026-01-30
slug: query-optimisation-checklist
links: 2
status: validated
---

# Query Optimisation Checklist

Work through this in order; stop as soon as the query is fast enough.

1. **Measure first.** Record the plan and the actual time; guesses are usually wrong.
2. **Read the plan.** Look for full scans where an index exists.
3. **Check the filter order.** Selective predicates should be applied early.
4. **Verify index usage.** An index on a low-cardinality column is often ignored — correctly.
5. **Avoid functions on indexed columns** in predicates (`WHERE lower(email) = ...` disables the index unless a functional index exists).
6. **Select fewer columns.** Wide rows cost I/O even when you ignore the data.
7. **Batch instead of looping.** One query returning 500 rows beats 500 queries.
8. **Check parameter sniffing / stale statistics** after large data changes.

```sql
EXPLAIN QUERY PLAN SELECT * FROM notes WHERE category = 'Science';
```

Related: [[Teaching Relational Databases]], [[SQLite WAL Mode Tradeoffs]].
