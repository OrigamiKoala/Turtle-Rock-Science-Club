/**
 * The rules behind the museum tables. Pure functions: no DOM, no three.js,
 * so scripts/check-museum.mjs can run every puzzle without a browser.
 */

// ---------------------------------------------------------------- light

export interface Optic {
  kind: 'mirror' | 'glass' | 'wall' | 'target';
  x: number;
  y: number;
  /** degrees, counterclockwise */
  rot: number;
  /** mirror / wall length, or target radius */
  size?: number;
  /** glass outline around (0,0), counterclockwise */
  poly?: [number, number][];
}
export interface Ray2 {
  x: number;
  y: number;
  dx: number;
  dy: number;
}
export interface LightPath {
  pts: [number, number][];
  /** index into optics, when the light ends on a target */
  hit: number;
}

/** Two-term fit for SF11 flint glass; a bigger index at the violet end. */
export const glassIndex = (nm: number) => 1.747 + 14900 / (nm * nm);

const D2R = Math.PI / 180;
const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

export function opticEdges(o: Optic): [number, number, number, number][] {
  const c = Math.cos(o.rot * D2R);
  const s = Math.sin(o.rot * D2R);
  const at = (x: number, y: number): [number, number] => [o.x + x * c - y * s, o.y + x * s + y * c];
  if (o.poly) return o.poly.map((p, i) => [...at(...p), ...at(...o.poly![(i + 1) % o.poly!.length])] as [number, number, number, number]);
  const h = (o.size ?? 0.2) / 2;
  return [[...at(-h, 0), ...at(h, 0)] as [number, number, number, number]];
}

/** Follow one color of light until it leaves the table. Snell's law at glass, equal angles at mirrors. */
export function traceLight(src: Ray2, nm: number, optics: Optic[], bound: { x: number; y: number }, maxHits = 24): LightPath {
  let { x, y, dx, dy } = src;
  const pts: [number, number][] = [[x, y]];
  let inside = -1;
  const n = glassIndex(nm);
  for (let k = 0; k < maxHits; k++) {
    let best = Infinity;
    let which = -1;
    let nx = 0;
    let ny = 0;
    optics.forEach((o, i) => {
      if (o.kind === 'target') {
        const ox = x - o.x;
        const oy = y - o.y;
        const b = ox * dx + oy * dy;
        const d = b * b - (ox * ox + oy * oy - (o.size ?? 0.05) ** 2);
        if (d > 0) {
          const t = -b - Math.sqrt(d);
          if (t > 1e-5 && t < best) [best, which] = [t, i];
        }
        return;
      }
      for (const [ax, ay, bx, by] of opticEdges(o)) {
        const ex = bx - ax;
        const ey = by - ay;
        const den = cross(dx, dy, ex, ey);
        if (Math.abs(den) < 1e-12) continue;
        const t = cross(ax - x, ay - y, ex, ey) / den;
        const u = cross(ax - x, ay - y, dx, dy) / den;
        if (t > 1e-5 && u >= 0 && u <= 1 && t < best) {
          best = t;
          which = i;
          const l = Math.hypot(ex, ey);
          nx = ey / l;
          ny = -ex / l;
        }
      }
    });
    const tEdge = Math.min(dx > 0 ? (bound.x - x) / dx : dx < 0 ? (-bound.x - x) / dx : Infinity, dy > 0 ? (bound.y - y) / dy : dy < 0 ? (-bound.y - y) / dy : Infinity);
    if (tEdge < best) {
      pts.push([x + dx * tEdge, y + dy * tEdge]);
      return { pts, hit: -1 };
    }
    x += dx * best;
    y += dy * best;
    pts.push([x, y]);
    const o = optics[which];
    if (o.kind === 'target') return { pts, hit: which };
    if (o.kind === 'wall') return { pts, hit: -1 };
    let c = dx * nx + dy * ny;
    if (c > 0) [nx, ny, c] = [-nx, -ny, -c];
    if (o.kind === 'mirror') {
      dx -= 2 * c * nx;
      dy -= 2 * c * ny;
    } else {
      const eta = inside === which ? n : 1 / n;
      const k2 = 1 - eta * eta * (1 - c * c);
      if (k2 < 0) {
        dx -= 2 * c * nx;
        dy -= 2 * c * ny;
      } else {
        const m = -eta * c - Math.sqrt(k2);
        dx = eta * dx + m * nx;
        dy = eta * dy + m * ny;
        inside = inside === which ? -1 : which;
      }
    }
    const l = Math.hypot(dx, dy);
    dx /= l;
    dy /= l;
  }
  return { pts, hit: -1 };
}

export interface LightPuzzle {
  src: Ray2;
  colors: { nm: number; hex: string }[];
  optics: Optic[];
  /** optics the visitor can turn */
  turn: number[];
  /** target index for each color */
  want: number[];
}
const RED = { nm: 650, hex: '#ff3b20' };
const GREEN = { nm: 530, hex: '#35ff55' };
const BLUE = { nm: 450, hex: '#3f6cff' };
const slab: [number, number][] = [[-0.28, -0.11], [0.28, -0.11], [0.28, 0.11], [-0.28, 0.11]];
const tri = (s: number): [number, number][] => [0, 1, 2].map((i) => [s * Math.cos((90 + i * 120) * D2R), s * Math.sin((90 + i * 120) * D2R)] as [number, number]);

/** x to the right, y away from the visitor; metres from the middle of the lit area */
export const LIGHT_BOUND = { x: 1.36, y: 0.72 };
export const LIGHT_PUZZLES: LightPuzzle[] = [
  {
    src: { x: -1.16, y: -0.42, dx: 1, dy: 0 },
    colors: [RED],
    optics: [
      { kind: 'mirror', x: 0.35, y: -0.42, rot: 80, size: 0.3 },
      { kind: 'mirror', x: 0.35, y: 0.45, rot: 10, size: 0.3 },
      { kind: 'wall', x: -0.3, y: 0.05, rot: 0, size: 0.8 },
      { kind: 'target', x: -0.95, y: 0.45, rot: 0, size: 0.075 },
    ],
    turn: [0, 1],
    want: [3],
  },
  {
    src: { x: -1.16, y: 0, dx: 1, dy: 0 },
    colors: [RED],
    optics: [
      { kind: 'glass', x: -0.1, y: 0, rot: 90, poly: slab },
      { kind: 'target', x: 1.05, y: 0.15, rot: 0, size: 0.04 },
    ],
    turn: [0],
    want: [1],
  },
  {
    src: { x: -1.1, y: 0.62, dx: Math.cos(-62 * D2R), dy: Math.sin(-62 * D2R) },
    colors: [RED, GREEN, BLUE],
    optics: [
      { kind: 'glass', x: -0.81, y: 0.073, rot: 0, poly: tri(0.27) },
      { kind: 'target', x: 1.12, y: 0.217, rot: 0, size: 0.04 },
      { kind: 'target', x: 1.12, y: 0.321, rot: 0, size: 0.04 },
      { kind: 'target', x: 1.12, y: 0.492, rot: 0, size: 0.04 },
    ],
    turn: [0],
    want: [1, 2, 3],
  },
];
export function runLight(p: LightPuzzle, optics = p.optics): { paths: LightPath[]; solved: boolean } {
  const paths = p.colors.map((c) => traceLight(p.src, c.nm, optics, LIGHT_BOUND));
  return { paths, solved: paths.every((q, i) => q.hit === p.want[i]) };
}

// ---------------------------------------------------------------- pendulum

/** hours for the Earth to turn once against the stars */
export const SIDEREAL_DAY = 23.934;
/** degrees per hour the swing line turns over the floor; positive is clockwise seen from above */
export const swingTurn = (latDeg: number) => (360 / SIDEREAL_DAY) * Math.sin(latDeg * D2R);
export const hoursPerTurn = (latDeg: number) => {
  const r = Math.abs(swingTurn(latDeg));
  return r < 1e-6 ? Infinity : 360 / r;
};

// ---------------------------------------------------------------- charged beams

export const BEAMS = [
  { id: 'A', charge: -1 },
  { id: 'B', charge: 0 },
  { id: 'C', charge: 1 },
  { id: 'D', charge: 2 },
] as const;
export const TUBE = { plateL: 0.5, gap: 0.24, drift: 0.62 };
/**
 * Height at the screen for a beam that crosses the plates. Every beam has the same energy
 * (K = 800 eV), so mass drops out: y = -q V L (L/2 + D) / (2 K d). `volts` is the top plate
 * measured from the bottom one, so a negative beam (q < 0) rises toward a positive top plate.
 */
export const BEAM_GOAL = 0.105;
export function beamHeight(charge: number, volts: number, K = 800) {
  const { plateL: L, gap: d, drift: D } = TUBE;
  return (-charge * volts * L * (L / 2 + D)) / (2 * K * d);
}
/** height inside or after the plates, x measured from the start of the plates */
export function beamAt(charge: number, volts: number, x: number, K = 800) {
  const { plateL: L, gap: d } = TUBE;
  const a = (-charge * volts) / (2 * K * d);
  if (x <= 0) return 0;
  if (x <= L) return (a * x * x) / 2;
  return (a * L * L) / 2 + a * L * (x - L);
}

// ---------------------------------------------------------------- reactions

export type El = 'H' | 'C' | 'N' | 'O';
export interface Reaction {
  name: string;
  /** formula, atoms, count in one round */
  left: { f: string; label: string; n: number }[];
  right: { f: string; label: string; n: number }[];
}
export const FORMULA: Record<string, Partial<Record<El, number>>> = {
  H2: { H: 2 },
  O2: { O: 2 },
  N2: { N: 2 },
  H2O: { H: 2, O: 1 },
  NH3: { N: 1, H: 3 },
  CH4: { C: 1, H: 4 },
  CO2: { C: 1, O: 2 },
};
export const REACTIONS: Reaction[] = [
  { name: 'Water', left: [{ f: 'H2', label: 'Hydrogen', n: 2 }, { f: 'O2', label: 'Oxygen', n: 1 }], right: [{ f: 'H2O', label: 'Water', n: 2 }] },
  { name: 'Ammonia', left: [{ f: 'N2', label: 'Nitrogen', n: 1 }, { f: 'H2', label: 'Hydrogen', n: 3 }], right: [{ f: 'NH3', label: 'Ammonia', n: 2 }] },
  { name: 'Burning methane', left: [{ f: 'CH4', label: 'Methane', n: 1 }, { f: 'O2', label: 'Oxygen', n: 2 }], right: [{ f: 'CO2', label: 'Carbon dioxide', n: 1 }, { f: 'H2O', label: 'Water', n: 2 }] },
];
export function react(r: Reaction, amounts: number[]) {
  const rounds = Math.min(...r.left.map((l, i) => Math.floor(amounts[i] / l.n)));
  return { rounds, left: r.left.map((l, i) => amounts[i] - rounds * l.n), made: r.right.map((p) => rounds * p.n) };
}
export const REACTION_GOALS: ((amounts: number[], out: ReturnType<typeof react>) => boolean)[] = [
  (_a, o) => o.rounds >= 2 && o.left.every((n) => n === 0),
  (_a, o) => o.made[0] === 4 && o.left.every((n) => n === 0),
  (a, o) => a[0] === 3 && o.left.every((n) => n === 0),
];

// ---------------------------------------------------------------- island

export interface Pop {
  grass: number;
  rabbits: number;
  foxes: number;
}
/**
 * Grass regrows toward 100, rabbits eat grass, foxes eat rabbits; both eaters fill up
 * (type II response) and both die off without food. Numbers below one animal are gone.
 */
export function stepIsland(p: Pop, dt: number): Pop {
  const eatG = (4.2 * p.grass) / (p.grass + 32);
  const eatR = (9 * p.rabbits) / (p.rabbits + 55);
  const g = p.grass + dt * (1.5 * (p.grass + 0.6) * (1 - p.grass / 100) - (eatG * p.rabbits) / 3.6);
  const r = p.rabbits + dt * (0.62 * eatG * p.rabbits - 1.0 * p.rabbits - eatR * p.foxes);
  const f = p.foxes + dt * (0.115 * eatR * p.foxes - 0.42 * p.foxes);
  return { grass: Math.max(0, Math.min(100, g)), rabbits: r < 1 ? 0 : r, foxes: f < 0.8 ? 0 : f };
}
export function runIsland(p: Pop, years: number): Pop[] {
  const out = [p];
  const dt = 0.01;
  for (let i = 1; i <= Math.round(years / dt); i++) {
    p = stepIsland(p, dt);
    if (i % 10 === 0) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- critters

export type Geno = 'BB' | 'Bb' | 'bb';
/** one letter from each parent, each letter equally likely */
export function pup(a: Geno, b: Geno, rnd: () => number): Geno {
  const x = a[rnd() < 0.5 ? 0 : 1];
  const y = b[rnd() < 0.5 ? 0 : 1];
  return (x === 'B' || y === 'B' ? (x === y ? 'BB' : 'Bb') : 'bb') as Geno;
}
export const isTeal = (g: Geno) => g !== 'bb';

// ---------------------------------------------------------------- earthquakes

export const VP = 6.5;
export const VS = 3.5;
/** seconds between the first and second shake at a distance in km */
export const shakeGap = (km: number) => km * (1 / VS - 1 / VP);
export const gapToKm = (s: number) => s / (1 / VS - 1 / VP);
/** map is 300 km by 150 km */
export const QUAKE_MAP = { w: 300, h: 150 };
export const SEISMO = [
  { name: 'Pine Ridge', x: 58, y: 112 },
  { name: 'Salt Bay', x: 238, y: 118 },
  { name: 'Mesa Town', x: 146, y: 28 },
];
export function makeQuake(rnd: () => number) {
  // keep away from the stations and the edges so three circles always cross clearly
  for (;;) {
    const q = { x: 40 + rnd() * 220, y: 25 + rnd() * 100 };
    if (SEISMO.every((s) => Math.hypot(s.x - q.x, s.y - q.y) > 34)) return q;
  }
}

// ---------------------------------------------------------------- rover

export type Cmd = 'F' | 'L' | 'R';
export interface RoverMap {
  rows: string[];
  start: { x: number; y: number; dir: number };
  slots: number;
  loop: boolean;
}
/** # rock, . sand, G goal. dir 0 = up the map, 1 = right, 2 = down, 3 = left */
export const ROVER_MAPS: RoverMap[] = [
  { rows: ['..#...', '..#.G.', '..#.#.', '......', '.##...'], start: { x: 0, y: 4, dir: 0 }, slots: 12, loop: false },
  { rows: ['....#G', '...#..', '..#..#', '.#..#.', '...#..'], start: { x: 1, y: 4, dir: 1 }, slots: 5, loop: true },
  { rows: ['...#...#G', '.#.#.#.#.', '.#...#...'], start: { x: 0, y: 2, dir: 0 }, slots: 12, loop: true },
];
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export type RoverStep = { x: number; y: number; dir: number; cmd: number; bump: boolean };
export function runRover(m: RoverMap, prog: Cmd[], limit = 90): { steps: RoverStep[]; ok: boolean } {
  let { x, y, dir } = m.start;
  const steps: RoverStep[] = [];
  if (!prog.length) return { steps, ok: false };
  for (let i = 0; i < limit; i++) {
    if (i >= prog.length && !m.loop) break;
    const cmd = i % prog.length;
    const c = prog[cmd];
    if (c === 'F') {
      const nx = x + DIRS[dir][0];
      const ny = y + DIRS[dir][1];
      const cell = m.rows[ny]?.[nx];
      if (cell === undefined || cell === '#') {
        steps.push({ x, y, dir, cmd, bump: true });
        return { steps, ok: false };
      }
      x = nx;
      y = ny;
    } else dir = (dir + (c === 'R' ? 1 : 3)) % 4;
    steps.push({ x, y, dir, cmd, bump: false });
    if (m.rows[y][x] === 'G') return { steps, ok: true };
  }
  return { steps, ok: false };
}

// ---------------------------------------------------------------- balance

export function shuffled(n: number, rnd: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i + 1);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const inOrder = (a: number[]) => a.every((v, i) => i === 0 || a[i - 1] < v);

// ---------------------------------------------------------------- atoms

export const ELEMENTS = ['', 'Hydrogen', 'Helium', 'Lithium', 'Beryllium', 'Boron', 'Carbon', 'Nitrogen', 'Oxygen', 'Fluorine', 'Neon'];
export const SYMBOLS = ['', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne'];

// ---------------------------------------------------------------- stars

export const LINES: Record<string, number[]> = {
  H: [410.2, 434.0, 486.1, 656.3],
  He: [447.1, 501.6, 587.6, 667.8],
  Na: [589.0, 589.6],
  Ca: [393.4, 396.8],
};
export const C_KMS = 299792.458;
/** what a moving source's line looks like to us; positive speed is moving away */
export const shiftLine = (nm: number, kms: number) => nm * (1 + kms / C_KMS);

// ---------------------------------------------------------------- cave (same numbers as the arcade game in the Virtual Lab)

export const CAVE = { W: 800, HUD: 30, PLAY: 430, TICK: 75, STEP: 11, CLAMP: 11, ACCEL: 11 / 8, VY0: -7, SHIP_X: 160, SHIP_R: 8, GAP: 370, BLOCK_H: 45, BLOCK_EVERY: 40, MARGIN: 16 };
export class CaveSim {
  cols: { top: number; bot: number }[] = [];
  blocks: { x: number; y: number }[] = [];
  y = CAVE.HUD + CAVE.PLAY / 2;
  vy = CAVE.VY0;
  dist = 0;
  dead = false;
  trail: number[] = [];
  private gap = CAVE.GAP;
  private delta = 0;
  private n = 0;
  constructor(private rnd: () => number = Math.random) {
    const mid = CAVE.HUD + CAVE.PLAY / 2;
    const count = Math.ceil(CAVE.W / CAVE.STEP) + 2;
    for (let i = 0; i < count; i++) this.cols.push({ top: mid - this.gap / 2, bot: mid + this.gap / 2 });
  }
  tick(thrust: boolean) {
    if (this.dead) return;
    const C = CAVE;
    this.vy = Math.max(-C.CLAMP, Math.min(C.CLAMP, this.vy + (thrust ? -C.ACCEL : C.ACCEL)));
    this.y += this.vy;
    this.dist += C.STEP;
    this.trail.push(this.y);
    if (this.trail.length > 16) this.trail.shift();
    this.cols.shift();
    if (this.n % 10 === 9) this.gap = Math.max(120, this.gap - 1.5);
    if (this.rnd() < 0.1) this.delta = (this.rnd() * 10 - 5) * 1.4;
    const last = this.cols[this.cols.length - 1];
    let top = last.top + this.delta;
    const lo = C.HUD + C.MARGIN;
    const hi = C.HUD + C.PLAY - C.MARGIN - this.gap;
    if (top < lo || top > hi) this.delta = -this.delta;
    top = Math.max(lo, Math.min(hi, top));
    this.cols.push({ top, bot: top + this.gap });
    this.n++;
    for (const b of this.blocks) b.x -= C.STEP;
    this.blocks = this.blocks.filter((b) => b.x > -20);
    if (this.n % C.BLOCK_EVERY === 0) this.blocks.push({ x: C.W + 10, y: top + this.rnd() * (this.gap - C.BLOCK_H) });
    const c = this.cols[Math.round(C.SHIP_X / C.STEP)];
    if (this.y - C.SHIP_R < c.top || this.y + C.SHIP_R > c.bot) this.dead = true;
    for (const b of this.blocks)
      if (Math.abs(b.x - C.SHIP_X) < C.SHIP_R + 5 && this.y + C.SHIP_R > b.y && this.y - C.SHIP_R < b.y + C.BLOCK_H) this.dead = true;
  }
}

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
