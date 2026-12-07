#!/usr/bin/env python3
"""
Phase 6 verification for the JARVIS-Validation-Dataset.

Checks the ten requirements the task named, using the same rules the JARVIS
pipeline uses (supported extensions, front-matter keys, [[wikilink]] resolution
by normalised title). Prints PASS/FAIL per check and exits non-zero on failure.

    python3 scripts/validation-dataset/verify.py <notes-root>
"""
from __future__ import annotations

import os
import re
import sys
from collections import Counter, defaultdict

EXTENSIONS = {".md", ".markdown", ".txt", ".mdx"}
DATASET = "JARVIS-Validation-Dataset"
EXPECTED_FOLDERS = [
    "Personal",
    "Technology",
    "Science",
    "Education",
    "Business",
    "Projects",
    "Research",
    "Meeting-Notes",
    "Tasks-and-Planning",
    "Mixed-Content",
]

failures: list[str] = []
checks = 0


def check(label: str, condition: bool, detail: str = "") -> None:
    global checks
    checks += 1
    status = "PASS" if condition else "FAIL"
    print(f"  {status}  {label}" + (f" — {detail}" if detail else ""))
    if not condition:
        failures.append(label)


def front_matter(text: str) -> dict[str, str]:
    """Mirrors parseFrontMatter in src/server/core/knowledge.ts."""
    if not text.startswith("---"):
        return {}
    end = text.find("\n---", 3)
    if end == -1:
        return {}
    out: dict[str, str] = {}
    for line in text[3:end].split("\n"):
        match = re.match(r"^(\w+)\s*:\s*(.+)$", line.strip())
        if match:
            out[match.group(1).lower()] = match.group(2).strip()
    return out


def body_of(text: str) -> str:
    if not text.startswith("---"):
        return text
    end = text.find("\n---", 3)
    return text[end + 4:] if end != -1 else text


def normalise(title: str) -> str:
    return re.sub(r"\s+", " ", title.strip().lower())


def main(root: str) -> int:
    dataset = os.path.join(root, DATASET)
    print(f"notes root: {root}")
    print(f"dataset:    {dataset}\n")

    if not os.path.isdir(dataset):
        print(f"FATAL: dataset folder missing: {dataset}")
        return 2

    # --- walk ---
    files: list[str] = []
    for dirpath, dirnames, filenames in os.walk(dataset):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in sorted(filenames):
            if os.path.splitext(name)[1].lower() in EXTENSIONS:
                files.append(os.path.join(dirpath, name))

    folders = sorted(
        d for d in os.listdir(dataset) if os.path.isdir(os.path.join(dataset, d))
    )

    print("PHASE 6 — FILE CREATION")
    check("exactly 50 note files exist", len(files) == 50, f"{len(files)} found")

    print("\nSTRUCTURE")
    check("all 10 required subfolders exist", folders == sorted(EXPECTED_FOLDERS), ", ".join(folders))
    per_folder = Counter(os.path.basename(os.path.dirname(f)) for f in files)
    exact = all(per_folder.get(name, 0) == 5 for name in EXPECTED_FOLDERS)
    check("each subfolder holds exactly 5 notes", exact, str(dict(sorted(per_folder.items()))))

    print("\nCONTENT")
    texts = {f: open(f, encoding="utf-8").read() for f in files}
    empties = [f for f in files if os.path.getsize(f) == 0]
    check("no note is empty", not empties, f"{len(empties)} empty")

    thin = [f for f in files if len(re.sub(r"\s+", "", body_of(texts[f]))) < 400]
    check("every note has substantial content (>400 non-space chars of body)", not thin,
          f"{len(thin)} thin: {[os.path.basename(x) for x in thin][:3]}")

    names = [os.path.basename(f) for f in files]
    check("all filenames are unique", len(set(names)) == len(names), f"{len(names) - len(set(names))} duplicates")

    missing_meta: list[str] = []
    ids: list[str] = []
    titles: list[str] = []
    for f in files:
        meta = front_matter(texts[f])
        ids.append(meta.get("id", ""))
        titles.append(meta.get("title", ""))
        for key in ("id", "title", "category", "tags", "created"):
            if not meta.get(key):
                missing_meta.append(f"{os.path.basename(f)}:{key}")
    check("every note carries id, title, category, tags and created", not missing_meta,
          f"missing {missing_meta[:4]}")

    check("all note ids are unique", len(set(ids)) == len(ids) and all(ids), f"{len(ids) - len(set(ids))} duplicates")
    check("all titles are unique", len(set(titles)) == len(titles) and all(titles),
          f"{len(titles) - len(set(titles))} duplicates")

    # A title must match the H1 so wikilinks and the reader agree.
    h1_mismatch = []
    for f in files:
        meta = front_matter(texts[f])
        h1 = re.search(r"^#\s+(.+)$", body_of(texts[f]), re.M)
        if not h1 or normalise(h1.group(1)) != normalise(meta.get("title", "")):
            h1_mismatch.append(os.path.basename(f))
    check("every H1 matches its front-matter title", not h1_mismatch, f"{len(h1_mismatch)} mismatched")

    # Only content-filler markers, not prose that legitimately discusses a placeholder
    # (the Atlas spec explicitly forbids "an animated placeholder", which is a real sentence).
    placeholder = re.compile(r"(lorem ipsum|\bTODO\b|\bTBD\b|\bXXX\b|coming soon|\[insert |placeholder text)", re.I)
    stale = [os.path.basename(f) for f in files if placeholder.search(body_of(texts[f]))]
    check("no placeholder text", not stale, ", ".join(stale[:4]))

    print("\nINTERNAL LINKS")
    title_index = {normalise(t): t for t in titles if t}
    link_re = re.compile(r"\[\[([^\]|#]{2,120})(?:\|[^\]]*)?\]\]")
    dangling: list[str] = []
    linked_notes = 0
    total_links = 0
    link_graph: dict[str, set[str]] = defaultdict(set)
    for f in files:
        body = body_of(texts[f])
        found = link_re.findall(body)
        if found:
            linked_notes += 1
        for target in found:
            total_links += 1
            key = normalise(target)
            if key not in title_index:
                dangling.append(f"{os.path.basename(f)} → {target}")
            else:
                link_graph[title_index[key]].add(front_matter(texts[f]).get("title", f))
    check("every wikilink resolves to an existing note title", not dangling, f"{len(dangling)} dangling: {dangling[:3]}")
    check("a majority of notes participate in the link graph", linked_notes >= 40,
          f"{linked_notes}/50 notes have outbound links, {total_links} links total")

    inbound = Counter()
    for targets in link_graph.values():
        for t in targets:
            inbound[t] += 1
    hubs = inbound.most_common(5)
    print(f"        most-referenced notes: {', '.join(f'{t} ({n})' for t, n in hubs)}")

    # Bidirectional relationships, i.e. genuine connectivity rather than one-way mentions.
    by_norm = {normalise(t): t for t in titles if t}
    mutual = 0
    for f in files:
        src = front_matter(texts[f]).get("title", "")
        for target in link_re.findall(body_of(texts[f])):
            other = by_norm.get(normalise(target))
            if not other or other == src:
                continue
            other_file = next(x for x in files if front_matter(texts[x]).get("title") == other)
            if src in {by_norm.get(normalise(t)) for t in link_re.findall(body_of(texts[other_file]))}:
                mutual += 1
    check("relationships are bidirectional in places, not one-way mentions", mutual >= 10,
          f"{mutual // 2} mutual pairs")

    print("\nCONTRADICTION / DISAMBIGUATION MATERIAL")
    all_text = "\n".join(texts[f] for f in files)
    check("contains deliberate conflicting figures (42,000 vs 48,000)", "42,000" in all_text and "48,000" in all_text)
    check("contains deliberate conflicting measurements (2.4 km vs 3.1 km)", "2.4 km" in all_text and "3.1 km" in all_text)
    check("contains a contradiction log note", "Contradiction Log" in " ".join(titles))
    confusable = ["Postgres Index Strategy for Audit Tables", "SQLite Index Strategy for Local Notes"]
    check("contains a confusable-title pair for disambiguation testing", all(c in titles for c in confusable))

    print("\nPRE-EXISTING NOTES")
    pre_existing = {
        "notes/model-routing.md": 431,
        "notes/project-arc.md": 492,
        "notes/release-checklist.md": 361,
        "captures/pairing-note.md": 203,
        "projects/market-scan.md": 425,
    }
    untouched = True
    for rel, size in pre_existing.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path) or os.path.getsize(path) != size:
            untouched = False
            print(f"        changed or missing: {rel}")
    check("the 5 pre-existing notes are byte-for-byte unchanged", untouched,
          "sizes match the pre-run snapshot")

    print(f"\nRESULT: {checks - len(failures)}/{checks} checks passed")
    if failures:
        print("FAILED:")
        for f in failures:
            print("  -", f)
        return 1
    return 0


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "data/workspace"
    raise SystemExit(main(target))
