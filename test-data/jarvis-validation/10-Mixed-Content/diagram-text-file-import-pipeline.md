---
id: VAL-054
title: Diagram: Text File Import Pipeline
category: Mixed Content
tags: diagram,import,pipeline
created: 2026-02-21
slug: diagram-text-file-import-pipeline
links: 2
status: validated
---

# Diagram: Text File Import Pipeline

```
  folder scan                 parse                persist                index
  ───────────                 ─────                ───────                ─────
  allowed roots ──▶ *.md ──▶ front matter ──▶ notes row ──▶ FTS row
        │            │            │                │             │
        │            │            └─ tags/title ───┘             │
        │            └─ size/extension guard                     │
        └─ symlink check                             links table ┘
```

## Failure points, in order of frequency
1. Extension mismatch (`.markdown` skipped) — fixed 2026-01-12.
2. Duplicate content under a different path — deduplicated by content hash.
3. Broken wikilinks to notes that were never created — kept, but marked unresolved.
4. Front matter with a date in the wrong format — parsed leniently, recorded as-is.

## Invariants
- One row per file path; re-import updates rather than duplicating.
- Deleting the file removes the index row and its links.
- Counts are reported as discovered / imported / skipped / failed, never a single number.

Related: [[Index Before You Organise]], [[Backup and Restore Runbook]].
