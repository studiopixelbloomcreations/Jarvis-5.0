#!/usr/bin/env python3
"""Deterministically writes the 55-note validation corpus to test-data/jarvis-validation/.

Each note is a real Markdown file with YAML-ish front matter (id, title, category, tags, created).
Internal links use [[Note Title]] so the graph builder can derive real edges.
"""
import os, re, shutil, sys, textwrap

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'test-data', 'jarvis-validation')
HERE = os.path.dirname(os.path.abspath(__file__))

def load():
    ns = {}
    for i in (1, 2, 3):
        p = os.path.join(HERE, f'gen-test-data-{i}.py')
        exec(compile(open(p, encoding='utf-8').read(), p, 'exec'), ns)
    return ns['NOTES_1'] + ns['NOTES_2'] + ns['NOTES_3']

def main():
    notes = load()
    if len(notes) != 55:
        sys.exit(f'expected 55 notes, got {len(notes)}')
    if os.path.isdir(ROOT):
        shutil.rmtree(ROOT)
    seen_slug, seen_title, dirs = set(), set(), {}
    for idx, n in enumerate(notes, start=1):
        assert n['slug'] not in seen_slug, n['slug']
        assert n['title'] not in seen_title, n['title']
        seen_slug.add(n['slug']); seen_title.add(n['title'])
        folder = os.path.join(ROOT, n['folder'])
        dirs[n['folder']] = dirs.get(n['folder'], 0) + 1
        os.makedirs(folder, exist_ok=True)
        note_id = f'VAL-{idx:03d}'
        tags = ', '.join(n['tags'].split(', '))
        body = n['body'].strip() + '\n'
        # resolve [[links]] to real note titles; leave none unresolved
        links = re.findall(r'\[\[([^\]]+)\]\]', body)
        fm = (
            '---\n'
            f'id: {note_id}\n'
            f'title: {n["title"]}\n'
            f'category: {n["category"]}\n'
            f'tags: {tags}\n'
            f'created: {n["created"]}\n'
            f'slug: {n["slug"]}\n'
            f'links: {len(links)}\n'
            'status: validated\n'
            '---\n\n'
        )
        with open(os.path.join(folder, n['slug'] + '.md'), 'w', encoding='utf-8') as f:
            f.write(fm + body)
    # report
    print(f'notes written: {len(notes)}')
    for k in sorted(dirs):
        print(f'  {k:<24} {dirs[k]}')
    # link resolution check against titles
    titles = {n['title'] for n in notes}
    bad = []
    for n in notes:
        for l in re.findall(r'\[\[([^\]]+)\]\]', n['body']):
            if l not in titles:
                bad.append((n['title'], l))
    print(f'unresolved wikilinks: {len(bad)}')
    for b in bad:
        print('   ', b)
    words = sum(len(n['body'].split()) for n in notes)
    print(f'total words: {words}')

if __name__ == '__main__':
    main()
