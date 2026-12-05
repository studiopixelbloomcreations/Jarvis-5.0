const PALETTE = [
  '#35e6ff',
  '#2fd8c4',
  '#ffb020',
  '#ff5f9e',
  '#8b6cff',
  '#4fb0ff',
  '#9be36a',
  '#ff8a4c',
  '#c4d7e0',
  '#28b7ff'
];

/** Deterministic category → colour mapping (stable across reloads). */
export function categoryColor(category: string, categories: string[]): string {
  const index = categories.indexOf(category);
  const key = index >= 0 ? index : hash(category);
  return PALETTE[key % PALETTE.length] ?? PALETTE[0]!;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) % 9973;
  return h;
}

export { PALETTE };
