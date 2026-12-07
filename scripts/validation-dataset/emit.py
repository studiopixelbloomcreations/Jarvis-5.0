#!/usr/bin/env python3
"""
Shared writer for the JARVIS-Validation-Dataset.

Rules enforced here (they are the task's strict rules, in code):
  * never overwrite an existing file — the writer refuses and reports it
  * never write an empty body
  * front matter carries id / title / category / tags / created, which is what
    JARVIS's parseFrontMatter actually reads (src/server/core/knowledge.ts:496)
  * the H1 must equal the front-matter title so `[[Title]]` wikilinks resolve

Usage (from the repository root):
    python3 scripts/validation-dataset/emit.py Personal ../../data/workspace/JARVIS-Validation-Dataset
"""
from __future__ import annotations

import os
import re
import sys


# Hub names must match what JARVIS derives from the folder name, or the same
# folder produces two hubs ("Meeting-Notes" and "Meeting Notes").
CATEGORY_DISPLAY = {
    "Meeting-Notes": "Meeting Notes",
    "Tasks-and-Planning": "Tasks and Planning",
    "Mixed-Content": "Mixed Content",
}


def render(note: dict) -> str:
    tags = ", ".join(note["tags"])
    category = CATEGORY_DISPLAY.get(note["folder"], note["folder"])
    lines = [
        "---",
        f"id: {note['id']}",
        f"title: {note['title']}",
        f"category: {category}",
        f"tags: {tags}",
        f"created: {note['created']}",
        f"summary: {note['summary']}",
        "---",
        "",
        f"# {note['title']}",
        "",
        f"**Summary:** {note['summary']}",
        "",
        note["body"].strip(),
        "",
    ]
    return "\n".join(lines)


def emit(notes: list[dict], root: str) -> tuple[int, list[str]]:
    written, problems = 0, []
    for note in notes:
        folder = os.path.join(root, note["folder"])
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, note["slug"] + ".md")
        if os.path.exists(path):
            problems.append(f"refused to overwrite {path}")
            continue
        text = render(note)
        body = text.split("---", 2)[2]
        if len(re.sub(r"\s+", "", body)) < 200:
            problems.append(f"refused to write a thin note: {path}")
            continue
        with open(path, "x", encoding="utf-8") as handle:  # "x" = fail if it exists
            handle.write(text)
        written += 1
    return written, problems


if __name__ == "__main__":
    print("This module is a helper; run one of the batch files instead.", file=sys.stderr)
    raise SystemExit(2)
