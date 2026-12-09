import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { GraphEdge, GraphNode } from '../../shared/contracts';
import { categoryColor } from '../lib/colors';

export interface GalaxyProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  categories: Array<{ name: string; count: number }>;
  selectedIds: string[];
  onSelect: (id: string, additive: boolean) => void;
  focusId: string | null;
  view: 'orbit' | 'top' | 'fit';
  options: { labels: boolean; focusMode: boolean; holo: boolean; reflex: boolean };
  lowPower: boolean;
  reducedMotion: boolean;
  forces: { repel: number; linkLength: number };
  /** Recent knowledge events; while one is alive its node breathes brighter. */
  activity?: GalaxyActivity[];
  onFrameStats?: (stats: { fps: number; drawMs: number; nodes: number; edges: number }) => void;
}

export interface NodeLayout {
  node: GraphNode;
  position: THREE.Vector3;
  color: THREE.Color;
  radius: number;
}

/** One real backend knowledge event, mirrored as a bounded transient pulse. */
export interface GalaxyActivity {
  nodeId: string;
  status: string;
  at: number;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Selection/halo colour for one node. Shared by the highlight pass and by the
 * activity-pulse restore, so both always agree on what a resting node looks like.
 */
function baseNodeColor(
  entry: NodeLayout,
  selected: Set<string>,
  neighbours: Set<string>,
  focusMode: boolean,
  out: THREE.Color
): THREE.Color {
  if (selected.size === 0) return out.copy(entry.color);
  if (selected.has(entry.node.id)) return out.set(0xbdf6ff);
  if (neighbours.has(entry.node.id)) return out.copy(entry.color).lerp(new THREE.Color(0xbdf6ff), 0.35);
  if (focusMode) return out.copy(new THREE.Color(0x1b3440)).multiplyScalar(0.5);
  return out.copy(entry.color).multiplyScalar(0.32);
}

/**
 * Deterministic district layout — no array index is ever used as identity.
 *
 * The old layout scattered every category around one small sphere and then ran link relaxation over
 * the whole graph, which pulled all ten categories into a single illegible clump. Each category is
 * now its own district: a fibonacci point on a shell whose radius grows with the total population,
 * with the district's own nodes spread on a disc whose size follows the square root of its count.
 * Bigger clusters get more room; small ones stay compact; districts do not overlap.
 *
 * Everything is seeded from the node id and category name, so the same knowledge produces the same
 * sky on every launch - motion is added later, layout is stable.
 */
export function layoutNodes(nodes: GraphNode[], edges: GraphEdge[], categories: string[], forces: { repel: number; linkLength: number }): NodeLayout[] {
  const rand = seededRandom(1337);
  const counts = new Map<string, number>();
  for (const node of nodes) counts.set(node.category, (counts.get(node.category) ?? 0) + 1);
  const clusterCount = Math.max(categories.length, 1);
  const total = Math.max(nodes.length, 1);

  // District centres on a fibonacci sphere, ordered by population so the largest districts sit
  // nearest the equator where the camera looks first.
  const ordered = [...categories].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  // Compact enough that the whole sky fits in frame without the camera clamping, big enough that ten
  // districts stay distinct. Population, not a constant, sets the scale.
  const shellRadius = 96 + Math.sqrt(total) * 11 + forces.repel * 0.5;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const centers = new Map<string, { center: THREE.Vector3; radius: number; count: number }>();
  ordered.forEach((cat, i) => {
    const y = clusterCount === 1 ? 0 : 1 - (i / (clusterCount - 1)) * 1.55;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const count = counts.get(cat) ?? 0;
    // A district's own extent follows its population, not a fixed jitter: 9 notes and 40 notes
    // should not occupy the same area.
    const districtRadius = 16 + Math.sqrt(count) * 9;
    centers.set(cat, {
      center: new THREE.Vector3(Math.cos(theta) * r * shellRadius, y * shellRadius * 0.75, Math.sin(theta) * r * shellRadius),
      radius: districtRadius,
      count
    });
  });

  const byId = new Map<string, NodeLayout>();
  const fallback = { center: new THREE.Vector3(), radius: 40, count: 0 };

  // Group nodes per district so the intra-district spiral is deterministic per category.
  const grouped = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    if (!grouped.has(node.category)) grouped.set(node.category, []);
    grouped.get(node.category)!.push(node);
  }

  for (const [cat, list] of grouped) {
    const district = centers.get(cat) ?? fallback;
    // Hubs first: the anchors sit near the district centre, leaves orbit outward.
    const sorted = [...list].sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id));
    sorted.forEach((node, i) => {
      const n = sorted.length;
      // Sunflower spiral inside the district disc: even coverage, no visible rows or rings.
      const ring = Math.sqrt((i + 0.5) / Math.max(n, 1));
      const angle = i * 2.399963229728653; // golden angle in radians
      const wobble = 0.82 + rand() * 0.36;
      const spread = district.radius * ring * wobble;
      const lift = (1 - ring) * district.radius * 0.34; // centre raised slightly: hubs sit in front
      byId.set(node.id, {
        node,
        position: new THREE.Vector3(
          district.center.x + Math.cos(angle) * spread,
          district.center.y + lift + (rand() - 0.5) * district.radius * 0.18,
          district.center.z + Math.sin(angle) * spread
        ),
        color: new THREE.Color(categoryColor(node.category, categories)),
        radius: 2.2 + Math.min(5.6, Math.sqrt(node.degree + 1) * 1.45)
      });
    });
  }

  /*
   * Light link relaxation, anchored to each district so it can never merge districts: an edge pulls
   * two connected notes together, but the district centre pulls every node back with more force the
   * further it strays. Two passes; deterministic; O(edges).
   */
  const desired = 14 + forces.linkLength * 0.28;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const edge of edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b) continue;
      if (a.node.category !== b.node.category) continue; // cross-district links stay visual, not structural
      const delta = b.position.clone().sub(a.position);
      const dist = delta.length() || 0.001;
      const correction = delta.multiplyScalar(((dist - desired) / dist) * 0.05);
      a.position.add(correction);
      b.position.sub(correction);
    }
  }
  for (const entry of byId.values()) {
    const district = centers.get(entry.node.category);
    if (!district) continue;
    const offset = entry.position.clone().sub(district.center);
    const len = offset.length();
    const limit = district.radius * 1.15;
    if (len > limit) entry.position.copy(district.center).add(offset.multiplyScalar(limit / len));
  }

  return [...byId.values()];
}

/**
 * Graph-scoped label sprite: a soft glow behind small, letter-spaced text, drawn below the node like
 * a celestial caption. Rendered on the graph canvas only — no global stylesheet is involved, so no
 * other screen can be affected.
 */
function makeLabelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = 256 * scale;
  canvas.height = 32 * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  const label = text.length > 24 ? `${text.slice(0, 23)}…` : text;
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.letterSpacing = '1.5px';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 9;
  ctx.fillStyle = color;
  ctx.fillText(label, 5, 16);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = '#dff9ff';
  ctx.fillText(label, 5, 16);
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.62, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(34, 4.25, 1);
  return sprite;
}

/** Radial glow texture shared by the halo layer. */
/**
 * District halo texture: a wide, soft radial falloff. The node glow texture is deliberately tight (it
 * has to sit behind a 2-unit sphere); a district needs a slow gradient or it reads as a hard disc.
 */
function makeHaloTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.24)');
    g.addColorStop(0.78, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function makeGlowTexture(inner = 'rgba(255,255,255,0.95)', mid = 'rgba(255,255,255,0.28)'): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.18, mid);
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.07)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

export default function Galaxy(props: GalaxyProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    mesh: THREE.InstancedMesh;
    edgeGeometry: THREE.BufferGeometry;
    pathLine: THREE.Line;
    labels: THREE.Sprite[];
    glowLayer: THREE.Points;
    layout: NodeLayout[];
    indexOf: Map<string, number>;
    disposed: boolean;
  } | null>(null);
  const cameraState = useRef({ yaw: 0.35, pitch: 0.22, distance: 330, target: new THREE.Vector3(), autoRotate: true });
  const animRef = useRef<{ from: THREE.Vector3; to: THREE.Vector3; fromDist: number; toDist: number; t0: number } | null>(null);
  const highlightRef = useRef<{ selected: Set<string>; neighbours: Set<string> }>({ selected: new Set(), neighbours: new Set() });
  /** nodeId -> pulse start (ms). Real events only; each pulse expires on its own. */
  const activityRef = useRef<Map<string, number>>(new Map());
  /** Node positions from the previous layout, used to ease a relayout instead of snapping. */
  const prevPositionsRef = useRef<Map<string, [number, number, number]>>(new Map());
  /** Identity of the current node set: the camera only re-fits when this changes. */
  const lastNodeSetRef = useRef<string>('');
  const optionsRef = useRef(props.options);
  optionsRef.current = props.options;

  useEffect(() => {
    const activity = props.activity;
    if (!activity || activity.length === 0) return;
    for (const a of activity) activityRef.current.set(a.nodeId, a.at);
    // Keep the transient map bounded; a pulse older than its lifetime is dead weight.
    const now = performance.now();
    for (const [id, at] of activityRef.current) {
      if (now - at > 2400) activityRef.current.delete(id);
    }
  }, [props.activity]);

  const categories = useMemo(() => props.categories.map((c) => c.name), [props.categories]);
  const layout = useMemo(() => layoutNodes(props.nodes, props.edges, categories, props.forces), [props.nodes, props.edges, categories, props.forces]);

  // Build / rebuild the scene whenever the graph data changes.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = host.clientWidth || 800;
    const height = host.clientHeight || 600;
    const renderer = new THREE.WebGLRenderer({ antialias: !props.lowPower, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, props.lowPower ? 1 : 2));
    renderer.setSize(width, height, false);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x03060b, 0.00082);

    // Background starfield: deterministic, additive, confined to this scene.
    const starCount = props.lowPower ? 220 : 520;
    const starPositions = new Float32Array(starCount * 3);
    const starRand = seededRandom(90210);
    for (let i = 0; i < starCount; i += 1) {
      const r = 900 + starRand() * 1400;
      const theta = starRand() * Math.PI * 2;
      const phi = Math.acos(2 * starRand() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi) * 0.6;
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMaterial = new THREE.PointsMaterial({ color: 0x9fe8ff, size: 2.6, sizeAttenuation: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    scene.add(new THREE.Points(starGeometry, starMaterial));
    /*
     * District halos. One additive point per category, sized by its population and coloured with the
     * district's own hue: ten points, one draw call, and the eye instantly reads "these are places"
     * instead of "these are dots". Drawn before the nodes so it sits behind them.
     */
    const districtCounts = new Map<string, number>();
    for (const entry of layout) districtCounts.set(entry.node.category, (districtCounts.get(entry.node.category) ?? 0) + 1);
    const districtCentroids = new Map<string, THREE.Vector3>();
    for (const entry of layout) {
      const c = districtCentroids.get(entry.node.category) ?? new THREE.Vector3();
      districtCentroids.set(entry.node.category, c);
    }
    for (const [cat, c] of districtCentroids) {
      const members = layout.filter((e) => e.node.category === cat);
      if (members.length === 0) continue;
      c.set(0, 0, 0);
      for (const m of members) c.add(m.position);
      c.multiplyScalar(1 / members.length);
    }
    const haloCount = Math.max(districtCentroids.size, 1);
    const haloPositions = new Float32Array(haloCount * 3);
    const haloColors = new Float32Array(haloCount * 3);
    const haloSizes = new Float32Array(haloCount);
    let haloIndex = 0;
    for (const [cat, c] of districtCentroids) {
      const count = districtCounts.get(cat) ?? 1;
      const tint = new THREE.Color(categoryColor(cat, categories));
      haloPositions[haloIndex * 3] = c.x;
      haloPositions[haloIndex * 3 + 1] = c.y;
      haloPositions[haloIndex * 3 + 2] = c.z;
      haloColors[haloIndex * 3] = tint.r;
      haloColors[haloIndex * 3 + 1] = tint.g;
      haloColors[haloIndex * 3 + 2] = tint.b;
      // Population decides the glow, so the eye is drawn to where the knowledge actually is.
      haloSizes[haloIndex] = 120 + Math.sqrt(count) * 74;
      haloIndex += 1;
    }
    const haloGeometry = new THREE.BufferGeometry();
    haloGeometry.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));
    haloGeometry.setAttribute('color', new THREE.BufferAttribute(haloColors, 3));
    haloGeometry.setAttribute('size', new THREE.BufferAttribute(haloSizes, 1));
    const haloMaterial = new THREE.ShaderMaterial({
      uniforms: { map: { value: makeHaloTexture() }, uOpacity: { value: props.lowPower ? 0.3 : 0.7 } },
      vertexShader: `
        attribute float size;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (420.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D map;
        uniform float uOpacity;
        varying vec3 vColor;
        void main() {
          float a = texture2D(map, gl_PointCoord).a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, 1.0) * a * uOpacity;
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexColors: true
    });
    const haloLayer = new THREE.Points(haloGeometry, haloMaterial);
    scene.add(haloLayer);

    const camera = new THREE.PerspectiveCamera(52, width / height, 1, 4000);
    camera.position.set(0, 60, cameraState.current.distance);

    const geometry = new THREE.SphereGeometry(1, props.lowPower ? 8 : 14, props.lowPower ? 6 : 10);
    // Instanced spheres take their colour from InstancedMesh.instanceColor. Enabling
    // `vertexColors` here would make the shader read a geometry colour attribute that does not
    // exist, which resolves to black and hides every category colour.
    const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 });
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(layout.length, 1));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const indexOf = new Map<string, number>();
    layout.forEach((entry, i) => {
      indexOf.set(entry.node.id, i);
      dummy.position.copy(entry.position);
      dummy.scale.setScalar(entry.radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.copy(entry.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);

    /*
     * Halo layer: one additive point cloud. A single draw call, per-node colour and size, depth-tested
     * so the bloom sits behind the core instead of washing the cluster out.
     */
    // Only the hubs carry a bloom: fewer, larger points cost less fill and read closer to the
    // reference treatment than a halo on every leaf node.
    const glowEntries = layout.filter((entry) => entry.node.degree >= 1);
    const glowGeometry = new THREE.BufferGeometry();
    const glowPositions = new Float32Array(Math.max(glowEntries.length, 1) * 3);
    const glowColors = new Float32Array(Math.max(glowEntries.length, 1) * 3);
    const glowSizes = new Float32Array(Math.max(glowEntries.length, 1));
    glowEntries.forEach((entry, i) => {
      glowPositions[i * 3] = entry.position.x;
      glowPositions[i * 3 + 1] = entry.position.y;
      glowPositions[i * 3 + 2] = entry.position.z;
      glowColors[i * 3] = entry.color.r;
      glowColors[i * 3 + 1] = entry.color.g;
      glowColors[i * 3 + 2] = entry.color.b;
      glowSizes[i] = entry.radius * (props.lowPower ? 5 : 11);
    });
    glowGeometry.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
    glowGeometry.setAttribute('color', new THREE.BufferAttribute(glowColors, 3));
    glowGeometry.setAttribute('size', new THREE.BufferAttribute(glowSizes, 1));
    const glowTexture = makeGlowTexture();
    const glowMaterial = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture }, uOpacity: { value: props.lowPower ? 0.3 : 0.52 } },
      vertexShader: `
        attribute float size;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (320.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D map;
        uniform float uOpacity;
        varying vec3 vColor;
        void main() {
          float a = texture2D(map, gl_PointCoord).a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, 1.0) * a * uOpacity;
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexColors: true
    });
    const glowLayer = new THREE.Points(glowGeometry, glowMaterial);
    scene.add(glowLayer);

    /*
     * Edges, weighted by meaning. A link inside a district is structure and is drawn clearly; a link
     * that crosses districts is a connection and is drawn faintly. Previously every edge had the same
     * brightness, which turned ten districts into one grey tangle of long chords.
     */
    const positions = new Float32Array(props.edges.length * 6);
    const colors = new Float32Array(props.edges.length * 6);
    const intra = new THREE.Color(0x3fd0e6).multiplyScalar(0.55);
    const cross = new THREE.Color(0x2a7d92).multiplyScalar(0.16);
    props.edges.forEach((edge, i) => {
      const a = layout[indexOf.get(edge.source) ?? -1];
      const b = layout[indexOf.get(edge.target) ?? -1];
      if (!a || !b) return;
      positions.set([a.position.x, a.position.y, a.position.z, b.position.x, b.position.y, b.position.z], i * 6);
      const c = a.node.category === b.node.category ? intra : cross;
      colors.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
    });
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    edgeGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const edgeMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending });
    scene.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));

    // Path highlight line (reused for tracing)
    const pathGeometry = new THREE.BufferGeometry();
    pathGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 64), 3));
    const pathLine = new THREE.Line(pathGeometry, new THREE.LineBasicMaterial({ color: 0x35e6ff, transparent: true, opacity: 0.95 }));
    pathLine.visible = false;
    scene.add(pathLine);

    // Labels for the strongest hubs only.
    const labels: THREE.Sprite[] = [];
    const labelBudget = props.lowPower ? 8 : 18;
    const hubNodes = [...layout].sort((a, b) => b.node.degree - a.node.degree).slice(0, labelBudget);
    for (const entry of hubNodes) {
      const sprite = makeLabelSprite(entry.node.title, categoryColor(entry.node.category, categories));
      sprite.position.copy(entry.position).add(new THREE.Vector3(0, -(entry.radius + 2.8), 0));
      sprite.visible = props.options.labels && props.nodes.length < 900;
      sprite.userData.nodeId = entry.node.id;
      scene.add(sprite);
      labels.push(sprite);
    }

    // Per-node motion state: base positions and a deterministic phase derived from
    // the node id, so the breathing motion is reproducible and stays node-stable.
    const basePositions = new Float32Array(layout.length * 3);
    const phases = new Float32Array(layout.length);
    layout.forEach((entry, i) => {
      basePositions[i * 3] = entry.position.x;
      basePositions[i * 3 + 1] = entry.position.y;
      basePositions[i * 3 + 2] = entry.position.z;
      phases[i] = (hashString(entry.node.id) % 1000) / 1000 * Math.PI * 2;
    });
    const breathe = !props.lowPower && !props.reducedMotion && layout.length <= 2000;

    /*
     * Relayout tween. Dragging the force sliders used to rebuild the whole scene and teleport every
     * node; now the previous positions are remembered by node id and the new layout is eased in from
     * them, so a relayout reads as the graph rearranging itself. New nodes fade in from their own
     * position rather than flying across the scene.
     */
    const previous = prevPositionsRef.current;
    const tweenFrom = new Float32Array(layout.length * 3);
    const tweenTo = new Float32Array(layout.length * 3);
    let tweenActive = previous.size > 0;
    layout.forEach((entry, i) => {
      const old = previous.get(entry.node.id);
      tweenFrom[i * 3] = old ? old[0] : entry.position.x;
      tweenFrom[i * 3 + 1] = old ? old[1] : entry.position.y;
      tweenFrom[i * 3 + 2] = old ? old[2] : entry.position.z;
      tweenTo[i * 3] = entry.position.x;
      tweenTo[i * 3 + 1] = entry.position.y;
      tweenTo[i * 3 + 2] = entry.position.z;
      if (!old) tweenActive = false;
    });
    const tweenStart = performance.now();
    const tweenMs = props.reducedMotion ? 1 : 620;
    prevPositionsRef.current = new Map(layout.map((e) => [e.node.id, [e.position.x, e.position.y, e.position.z] as [number, number, number]]));

    stateRef.current = { renderer, scene, camera, mesh, edgeGeometry, pathLine, labels, layout, indexOf, glowLayer, disposed: false };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;

    /*
     * Hover readout. The captions are budgeted to the strongest hubs; hovering is how the other hundred
     * nodes become legible. A plain DOM element is used instead of a sprite so the text stays crisp at
     * any zoom and costs nothing to redraw.
     */
    const tip = document.createElement('div');
    tip.className = 'galaxy-tip';
    tip.style.display = 'none';
    host.appendChild(tip);
    let hoveredIndex: number | null = null;
    let lastHoverAt = 0;
    let lastX = 0;
    let lastY = 0;
    let moved = 0;

    const onHoverMove = (e: PointerEvent): void => {
      if (dragging) return;
      const now = performance.now();
      if (now - lastHoverAt < 80) return; // raycasting a 126-node mesh is cheap, but not free
      lastHoverAt = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(mesh, false);
      const hit = hits[0];
      const index = hit && hit.instanceId !== undefined ? hit.instanceId : null;
      if (index === hoveredIndex) {
        if (index !== null) {
          tip.style.left = `${e.clientX - rect.left + 14}px`;
          tip.style.top = `${e.clientY - rect.top + 12}px`;
        }
        return;
      }
      // Restore the node that was hovered a moment ago.
      if (hoveredIndex !== null) {
        const prev = layout[hoveredIndex];
        if (prev) mesh.setColorAt(hoveredIndex, baseNodeColor(prev, highlightRef.current.selected, highlightRef.current.neighbours, optionsRef.current.focusMode, new THREE.Color()));
      }
      hoveredIndex = index;
      if (index === null) {
        tip.style.display = 'none';
      } else {
        const entry = layout[index];
        if (entry) {
          tip.textContent = `${entry.node.title} · ${entry.node.category} · ${entry.node.degree} link${entry.node.degree === 1 ? '' : 's'}`;
          tip.style.display = 'block';
          tip.style.left = `${e.clientX - rect.left + 14}px`;
          tip.style.top = `${e.clientY - rect.top + 12}px`;
          mesh.setColorAt(index, new THREE.Color(0xbdf6ff));
        }
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    renderer.domElement.addEventListener('pointermove', onHoverMove);

    const onPointerDown = (e: PointerEvent): void => {
      dragging = true;
      moved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent): void => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      lastX = e.clientX;
      lastY = e.clientY;
      cameraState.current.yaw -= dx * 0.005;
      cameraState.current.pitch = Math.max(-1.35, Math.min(1.35, cameraState.current.pitch + dy * 0.004));
      cameraState.current.autoRotate = false;
    };
    const onPointerUp = (e: PointerEvent): void => {
      dragging = false;
      renderer.domElement.releasePointerCapture(e.pointerId);
      if (moved > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(mesh, false);
      const hit = hits[0];
      if (hit && hit.instanceId !== undefined) {
        const entry = layout[hit.instanceId];
        if (entry) props.onSelect(entry.node.id, e.shiftKey);
      }
    };
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      cameraState.current.distance = Math.max(90, Math.min(1400, cameraState.current.distance + e.deltaY * 0.6));
      cameraState.current.autoRotate = false;
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    /*
     * Fit the camera to the bounds only when the set of nodes changes. Moving the force sliders used to
     * re-fit and yank the view; the composition should hold while the graph rearranges underneath it.
     */
    const bounds = new THREE.Box3();
    layout.forEach((entry) => bounds.expandByPoint(entry.position));
    const size = bounds.getSize(new THREE.Vector3()).length() || 200;
    const nodeSetKey = `${layout.length}:${layout.reduce((acc, e) => (acc * 33 + hashString(e.node.id)) % 2147483647, 7)}`;
    if (nodeSetKey !== lastNodeSetRef.current) {
      cameraState.current.distance = Math.min(1500, Math.max(200, size * 0.6));
      lastNodeSetRef.current = nodeSetKey;
    }

    let frames = 0;
    let lastStat = performance.now();
    let drawAccum = 0;
    let running = true;
    let slowSeconds = 0;
    let degraded = false;

    const render = (): void => {
      if (!running || stateRef.current?.disposed) return;
      const started = performance.now();
      const cs = cameraState.current;
      if (cs.autoRotate && !props.reducedMotion) cs.yaw += 0.0012;
      const target = cs.target;
      const cam = camera;
      const cp = Math.cos(cs.pitch);
      cam.position.set(
        target.x + Math.sin(cs.yaw) * cp * cs.distance,
        target.y + Math.sin(cs.pitch) * cs.distance,
        target.z + Math.cos(cs.yaw) * cp * cs.distance
      );
      cam.lookAt(target);

      if (animRef.current) {
        const a = animRef.current;
        const t = Math.min(1, (performance.now() - a.t0) / 700);
        const ease = 1 - Math.pow(1 - t, 3);
        cameraState.current.target.lerpVectors(a.from, a.to, ease);
        cameraState.current.distance = a.fromDist + (a.toDist - a.fromDist) * ease;
        if (t >= 1) animRef.current = null;
      }

      if (props.options.reflex && !props.reducedMotion) {
        const pulse = 1 + Math.sin(performance.now() * 0.0016) * 0.03;
        mesh.scale.setScalar(pulse);
      } else {
        mesh.scale.setScalar(1);
      }

      if (tweenActive) {
        const t = Math.min(1, (performance.now() - tweenStart) / tweenMs);
        const ease = 1 - Math.pow(1 - t, 3);
        for (let i = 0; i < layout.length * 3; i += 1) {
          basePositions[i] = tweenFrom[i]! + (tweenTo[i]! - tweenFrom[i]!) * ease;
        }
        // Labels ride along with their node, otherwise captions detach mid-flight.
        for (let k = 0; k < labels.length; k += 1) {
          const sprite = labels[k]!;
          const id = (sprite.userData.nodeId as string | undefined) ?? null;
          const idx = id ? indexOf.get(id) : undefined;
          if (idx === undefined) continue;
          sprite.position.set(basePositions[idx * 3]!, basePositions[idx * 3 + 1]! - (layout[idx]!.radius + 2.8), basePositions[idx * 3 + 2]!);
        }
        const tweenEdgePos = edgeGeometry.attributes.position as THREE.BufferAttribute | undefined;
        if (tweenEdgePos) {
          for (let e = 0; e < props.edges.length; e += 1) {
            const edge = props.edges[e]!;
            const ia = indexOf.get(edge.source);
            const ib = indexOf.get(edge.target);
            if (ia === undefined || ib === undefined) continue;
            tweenEdgePos.setXYZ(e * 2, basePositions[ia * 3]!, basePositions[ia * 3 + 1]!, basePositions[ia * 3 + 2]!);
            tweenEdgePos.setXYZ(e * 2 + 1, basePositions[ib * 3]!, basePositions[ib * 3 + 1]!, basePositions[ib * 3 + 2]!);
          }
          tweenEdgePos.needsUpdate = true;
        }
        // The glow cloud follows its nodes too, or the bloom is left behind.
        const glowAttr = glowGeometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        if (glowAttr) {
          let gi = 0;
          for (const entry of glowEntries) {
            const idx = indexOf.get(entry.node.id);
            if (idx === undefined) continue;
            glowAttr.setXYZ(gi, basePositions[idx * 3]!, basePositions[idx * 3 + 1]!, basePositions[idx * 3 + 2]!);
            gi += 1;
          }
          glowAttr.needsUpdate = true;
        }
        if (t >= 1) tweenActive = false;
      }

      // Living nodes: a small deterministic float + scale breath. Positions stay
      // within ±1.5 units so labels and edges remain attached. Cheap: one matrix
      // write per node per frame, skipped entirely in reduced-motion/low-power.
      if (breathe) {
        const t = performance.now() * 0.001;
        const active = optionsRef.current.reflex ? 1 : 0.55;
        for (let i = 0; i < layout.length; i += 1) {
          const ph = phases[i]!;
          const w = Math.sin(t * 0.55 + ph);
          dummy.position.set(
            basePositions[i * 3]! + Math.sin(t * 0.37 + ph * 1.7) * 1.1 * active,
            basePositions[i * 3 + 1]! + w * 1.5 * active,
            basePositions[i * 3 + 2]! + Math.cos(t * 0.42 + ph) * 1.1 * active
          );
          dummy.scale.setScalar(layout[i]!.radius * (1 + w * 0.035 * active));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;

        // Edges follow the breathing nodes on the same cheap path (272 segments is well under budget).
        const edgePos = edgeGeometry.attributes.position as THREE.BufferAttribute | undefined;
        if (!tweenActive && edgePos) {
          for (let e = 0; e < props.edges.length; e += 1) {
            const edge = props.edges[e]!;
            const ia = indexOf.get(edge.source);
            const ib = indexOf.get(edge.target);
            if (ia === undefined || ib === undefined) continue;
            edgePos.setXYZ(e * 2, basePositions[ia * 3]! + Math.sin(t * 0.37 + phases[ia]! * 1.7) * 1.1 * active, basePositions[ia * 3 + 1]! + Math.sin(t * 0.55 + phases[ia]!) * 1.5 * active, basePositions[ia * 3 + 2]! + Math.cos(t * 0.42 + phases[ia]!) * 1.1 * active);
            edgePos.setXYZ(e * 2 + 1, basePositions[ib * 3]! + Math.sin(t * 0.37 + phases[ib]! * 1.7) * 1.1 * active, basePositions[ib * 3 + 1]! + Math.sin(t * 0.55 + phases[ib]!) * 1.5 * active, basePositions[ib * 3 + 2]! + Math.cos(t * 0.42 + phases[ib]!) * 1.1 * active);
          }
          edgePos.needsUpdate = true;
        }
      }

      // Real activity pulses: brighten a node for ~1.6s after a genuine backend
      // knowledge event, then restore its resting colour. Runs in every power mode:
      // the colour write is per-pulsed node only.
      if (activityRef.current.size > 0) {
        const now = performance.now();
        const bright = new THREE.Color(0xdafcff);
        const base = new THREE.Color();
        const highlight = new THREE.Color(0xbdf6ff);
        let colorDirty = false;
        for (const [nodeId, at] of activityRef.current) {
          const i = indexOf.get(nodeId);
          if (i === undefined) continue;
          const age = now - at;
          if (age > 1600) {
            activityRef.current.delete(nodeId);
            const entry = layout[i]!;
            mesh.setColorAt(i, baseNodeColor(entry, highlightRef.current.selected, highlightRef.current.neighbours, optionsRef.current.focusMode, base));
            colorDirty = true;
            continue;
          }
          const k = age < 250 ? age / 250 : Math.max(0, 1 - (age - 250) / 1350);
          base.copy(layout[i]!.color);
          const sel = highlightRef.current;
          if (sel.selected.has(nodeId)) base.copy(highlight);
          mesh.setColorAt(i, base.lerp(bright, k));
          colorDirty = true;
        }
        if (colorDirty && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      renderer.render(scene, camera);
      drawAccum += performance.now() - started;

      frames += 1;
      const now = performance.now();
      if (now - lastStat > 1000) {
        const fps = Math.round((frames * 1000) / (now - lastStat));
        props.onFrameStats?.({ fps, drawMs: +(drawAccum / frames).toFixed(2), nodes: layout.length, edges: props.edges.length });
        frames = 0;
        drawAccum = 0;
        lastStat = now;

        /*
         * Adaptive tier. Measured, not assumed: after two consecutive slow seconds the renderer drops
         * to 1x pixel ratio and hides captions, which is the difference between a usable graph and a
         * stuttering one on a modest machine. It never silently claims a higher quality than it draws.
         */
        if (fps < 24) slowSeconds += 1;
        else slowSeconds = 0;
        if (slowSeconds >= 2 && !degraded) {
          degraded = true;
          renderer.setPixelRatio(1);
          renderer.setSize(host.clientWidth || width, host.clientHeight || height, false);
          for (const label of labels) label.visible = false;
        }
      }
      requestAnimationFrame(render);
    };
    requestAnimationFrame(render);

    const onResize = (): void => {
      const w = host.clientWidth || width;
      const h = host.clientHeight || height;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(host);

    stateRef.current = { renderer, scene, camera, mesh, edgeGeometry, pathLine, labels, layout, indexOf, glowLayer, disposed: false };

    return () => {
      running = false;
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onHoverMove);
      if (tip.parentElement === host) host.removeChild(tip);
      renderer.domElement.removeEventListener('wheel', onWheel);
      mesh.geometry.dispose();
      material.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      const glow = stateRef.current?.glowLayer;
      if (glow) {
        glow.geometry.dispose();
        (glow.material as THREE.ShaderMaterial).dispose();
        glowTexture.dispose();
      }
      edgeGeometry.dispose();
      labels.forEach((l) => {
        l.material.map?.dispose();
        l.material.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
      if (stateRef.current) stateRef.current.disposed = true;
      stateRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, props.edges, props.lowPower]);

  // Selection / neighbour highlighting (mutates instance colours only).
  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    const selected = new Set(props.selectedIds);
    const neighbours = new Set<string>();
    for (const edge of props.edges) {
      if (selected.has(edge.source)) neighbours.add(edge.target);
      if (selected.has(edge.target)) neighbours.add(edge.source);
    }
    highlightRef.current = { selected, neighbours };
    const base = new THREE.Color();
    state.layout.forEach((entry, i) => {
      state.mesh.setColorAt(i, baseNodeColor(entry, selected, neighbours, props.options.focusMode, base));
    });
    if (state.mesh.instanceColor) state.mesh.instanceColor.needsUpdate = true;

    // Path tracing between the two most recent selections.
    const ids = props.selectedIds;
    if (ids.length === 2 && ids[0] && ids[1]) {
      const path = findPath(props.edges, ids[0], ids[1]);
      if (path.length > 1) {
        const points: number[] = [];
        for (const id of path.slice(0, 64)) {
          const entry = state.layout[state.indexOf.get(id) ?? -1];
          if (entry) points.push(entry.position.x, entry.position.y, entry.position.z);
        }
        const attr = state.pathLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        arr.fill(0);
        arr.set(points.slice(0, arr.length));
        attr.needsUpdate = true;
        state.pathLine.geometry.setDrawRange(0, points.length / 3);
        state.pathLine.visible = true;
      } else {
        state.pathLine.visible = false;
      }
    } else {
      state.pathLine.visible = false;
    }
  }, [props.selectedIds, props.edges, props.options.focusMode]);

  // Labels / holo toggles
  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    const visible = props.options.labels && props.nodes.length < 900;
    state.labels.forEach((l) => (l.visible = visible));
  }, [props.options.labels, props.nodes.length]);

  // View presets and fly-to-source.
  useEffect(() => {
    if (props.view === 'top') {
      cameraState.current.pitch = 1.32;
      cameraState.current.yaw = 0;
      cameraState.current.autoRotate = false;
    } else if (props.view === 'orbit') {
      cameraState.current.pitch = 0.22;
      cameraState.current.autoRotate = true;
    } else if (props.view === 'fit') {
      cameraState.current.pitch = 0.22;
      cameraState.current.autoRotate = false;
      const bounds = new THREE.Box3();
      stateRef.current?.layout.forEach((entry) => bounds.expandByPoint(entry.position));
      const size = bounds.getSize(new THREE.Vector3()).length() || 200;
      animRef.current = {
        from: cameraState.current.target.clone(),
        to: new THREE.Vector3(0, 0, 0),
        fromDist: cameraState.current.distance,
        toDist: Math.min(1200, Math.max(160, size * 0.95)),
        t0: performance.now()
      };
    }
  }, [props.view]);

  useEffect(() => {
    if (!props.focusId) return;
    const state = stateRef.current;
    if (!state) return;
    const entry = state.layout[state.indexOf.get(props.focusId) ?? -1];
    if (!entry) return;
    animRef.current = {
      from: cameraState.current.target.clone(),
      to: entry.position.clone(),
      fromDist: cameraState.current.distance,
      toDist: Math.max(110, Math.min(240, cameraState.current.distance * 0.55)),
      t0: performance.now()
    };
    cameraState.current.autoRotate = false;
  }, [props.focusId]);

  return <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} aria-label="Knowledge galaxy 3D view" role="img" />;
}

function findPath(edges: GraphEdge[], from: string, to: string): string[] {
  const adjacency = new Map<string, string[]>();
  for (const e of edges) {
    adjacency.set(e.source, [...(adjacency.get(e.source) ?? []), e.target]);
    adjacency.set(e.target, [...(adjacency.get(e.target) ?? []), e.source]);
  }
  const queue: string[] = [from];
  const prev = new Map<string, string | null>([[from, null]]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === to) break;
    for (const next of adjacency.get(current) ?? []) {
      if (prev.has(next)) continue;
      prev.set(next, current);
      queue.push(next);
    }
  }
  if (!prev.has(to)) return [];
  const path: string[] = [];
  let cursor: string | null = to;
  while (cursor) {
    path.unshift(cursor);
    cursor = prev.get(cursor) ?? null;
  }
  return path;
}
