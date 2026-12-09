import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode } from '../src/shared/contracts.js';
import { layoutNodes } from '../src/renderer/components/Galaxy.js';

/*
 * The galaxy layout is the piece of the renderer most likely to regress silently: it is deterministic
 * arithmetic, it decides whether the graph is readable, and it is where a performance cliff would
 * appear first. These tests treat it as a pure function - same input, same sky; districts stay
 * districts; the cost grows sensibly with the population.
 */

function makeNode(id: string, category: string, degree: number): GraphNode {
  return {
    id,
    title: `Note ${id}`,
    category,
    tags: [],
    excerpt: '',
    sourceKind: 'note',
    sourcePath: `notes/${id}.md`,
    contentHash: `hash-${id}`,
    updatedAt: new Date(0).toISOString(),
    degree,
    provenance: 'indexed_note'
  } as GraphNode;
}

function makeGraph(categories: string[], perCategory: number): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  categories.forEach((cat, ci) => {
    for (let i = 0; i < perCategory; i += 1) {
      const id = `n_${ci}_${i}`;
      nodes.push(makeNode(id, cat, i === 0 ? 9 : i % 4));
      if (i > 0) edges.push({ id: `e_${ci}_${i}`, source: `n_${ci}_${0}`, target: id, kind: 'link', relation: 'references', confidence: 1, origin: 'wikilink', weight: 1 } as GraphEdge);
    }
    // one cross-category link per district, so the layout has cross edges to ignore structurally
    if (ci > 0) edges.push({ id: `x_${ci}`, source: `n_${ci}_0`, target: `n_${ci - 1}_0`, kind: 'link', relation: 'references', confidence: 1, origin: 'wikilink', weight: 1 } as GraphEdge);
  });
  return { nodes, edges };
}

const FORCES = { repel: 85, linkLength: 60 };

describe('galaxy layout', () => {
  it('is deterministic: the same knowledge produces the same sky', () => {
    const { nodes, edges } = makeGraph(['Alpha', 'Beta', 'Gamma'], 12);
    const a = layoutNodes(nodes, edges, ['Alpha', 'Beta', 'Gamma'], FORCES);
    const b = layoutNodes(nodes, edges, ['Alpha', 'Beta', 'Gamma'], FORCES);
    expect(a.length).toBe(nodes.length);
    for (let i = 0; i < a.length; i += 1) {
      expect(a[i]!.node.id).toBe(b[i]!.node.id);
      expect(a[i]!.position.x).toBeCloseTo(b[i]!.position.x, 6);
      expect(a[i]!.position.y).toBeCloseTo(b[i]!.position.y, 6);
      expect(a[i]!.position.z).toBeCloseTo(b[i]!.position.z, 6);
    }
  });

  it('keeps each district together and keeps districts apart', () => {
    const categories = ['Alpha', 'Beta', 'Gamma', 'Delta'];
    const { nodes, edges } = makeGraph(categories, 15);
    const layout = layoutNodes(nodes, edges, categories, FORCES);

    const centroids = new Map<string, { x: number; y: number; z: number; n: number }>();
    for (const entry of layout) {
      const c = centroids.get(entry.node.category) ?? { x: 0, y: 0, z: 0, n: 0 };
      c.x += entry.position.x;
      c.y += entry.position.y;
      c.z += entry.position.z;
      c.n += 1;
      centroids.set(entry.node.category, c);
    }
    for (const c of centroids.values()) {
      c.x /= c.n;
      c.y /= c.n;
      c.z /= c.n;
    }

    // No node may stray far from its own district: that is what stops the old clump from returning.
    for (const entry of layout) {
      const c = centroids.get(entry.node.category)!;
      const d = Math.hypot(entry.position.x - c.x, entry.position.y - c.y, entry.position.z - c.z);
      expect(d, `${entry.node.id} (${entry.node.category}) strayed ${d.toFixed(1)} from its district`).toBeLessThan(150);
    }

    // District centres must be genuinely separated, not stacked.
    const list = [...centroids.values()];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i]!;
        const b = list[j]!;
        const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        expect(d, 'two district centres collapsed onto each other').toBeGreaterThan(90);
      }
    }
  });

  it('gives every node a finite position and a positive radius', () => {
    const { nodes, edges } = makeGraph(['Alpha', 'Beta'], 20);
    const layout = layoutNodes(nodes, edges, ['Alpha', 'Beta'], FORCES);
    for (const entry of layout) {
      expect(Number.isFinite(entry.position.x + entry.position.y + entry.position.z)).toBe(true);
      expect(entry.radius).toBeGreaterThan(0);
    }
  });

  it('places the hubs nearer their district centre than the leaves', () => {
    const { nodes, edges } = makeGraph(['Alpha'], 24);
    const layout = layoutNodes(nodes, edges, ['Alpha'], FORCES);
    const centroid = layout.reduce(
      (acc, entry) => ({ x: acc.x + entry.position.x, y: acc.y + entry.position.y, z: acc.z + entry.position.z }),
      { x: 0, y: 0, z: 0 }
    );
    centroid.x /= layout.length;
    centroid.y /= layout.length;
    centroid.z /= layout.length;

    const hub = layout.find((e) => e.node.id === 'n_0_0')!; // degree 9
    const leaf = layout.find((e) => e.node.id === 'n_0_23')!; // degree 3
    const dist = (p: { x: number; y: number; z: number }): number =>
      Math.hypot(p.x - centroid.x, p.y - centroid.y, p.z - centroid.z);
    // The sunflower spiral starts at the centre and ends at the rim, so the anchor sits inside the leaf.
    expect(dist(hub.position)).toBeLessThan(dist(leaf.position));
  });

  it('scales: 400 and 800 nodes build inside the frame budget', () => {
    const categories = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const timings: Record<string, number> = {};
    for (const total of [400, 800]) {
      const per = Math.floor(total / categories.length);
      const { nodes, edges } = makeGraph(categories, per);
      const started = performance.now();
      const layout = layoutNodes(nodes, edges, categories, FORCES);
      timings[String(nodes.length)] = +(performance.now() - started).toFixed(1);
      expect(layout.length).toBe(nodes.length);
      // A relayout happens off the animation path, but it must not stall the app either.
      expect(timings[String(nodes.length)]!, `${nodes.length} nodes took ${timings[String(nodes.length)]}ms`).toBeLessThan(1500);
    }
    console.log(`  layout timing: ${JSON.stringify(timings)} (ms)`);
  });
});
