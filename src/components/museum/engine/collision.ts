import layout from '../layout.json';

/** Walkable floor and obstacles, as plain rectangles. No DOM, no three.js: scripts/check-museum.mjs runs this too. */
export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
export type RoomId = 'atrium' | 'matter' | 'life' | 'energy' | 'computing' | 'space';
export const RADIUS = 0.32;

const rect = (x: number, z: number, w: number, d: number, rot = 0): Rect => {
  const quarter = Math.abs(Math.round(rot / 90)) % 2 === 1;
  const hx = (quarter ? d : w) / 2;
  const hz = (quarter ? w : d) / 2;
  return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
};

export const ROOM_RECTS = Object.fromEntries(
  Object.entries(layout.rooms).map(([k, r]) => [k, { x0: r.x[0], x1: r.x[1], z0: r.z[0], z1: r.z[1] }]),
) as Record<RoomId, Rect>;

const walk: Rect[] = [
  ...Object.values(ROOM_RECTS).map((r) => ({ x0: r.x0 + RADIUS, x1: r.x1 - RADIUS, z0: r.z0 + RADIUS, z1: r.z1 - RADIUS })),
  ...layout.doors.map((d) => {
    const lo = d.c - d.w / 2 + RADIUS + 0.06;
    const hi = d.c + d.w / 2 - RADIUS - 0.06;
    const a = d.at[0] - RADIUS - 0.02;
    const b = d.at[1] + RADIUS + 0.02;
    return d.axis === 'x' ? { x0: a, x1: b, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: a, z1: b };
  }),
];

const postOf = (s: { x: number; z: number; rot: number; w: number; d: number }): Rect => {
  const a = (s.rot * Math.PI) / 180;
  const lx = -s.w / 2 - 0.42;
  const lz = s.d / 2 - 0.12;
  return rect(s.x + lx * Math.cos(a) + lz * Math.sin(a), s.z - lx * Math.sin(a) + lz * Math.cos(a), 0.64, 0.34, s.rot);
};

export const OBSTACLES: Rect[] = [
  ...layout.stations.map((s) => rect(s.x, s.z, s.w, s.d, s.rot)),
  ...layout.stations.filter((s) => s.form === 'table').map(postOf),
  ...layout.heroes.map((h) => rect(h.x, h.z, h.w, h.d)),
  ...layout.cases.map((c) => rect(c.x, c.z, c.w, c.d, c.rot)),
  ...layout.benches.map((b) => rect(b.x, b.z, b.w, 0.52, b.rot)),
  ...layout.planters.map((p) => rect(p.x, p.z, 1.0, 1.0)),
];

export function canStand(x: number, z: number): boolean {
  if (!walk.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) return false;
  return !OBSTACLES.some((o) => {
    const dx = Math.max(o.x0 - x, 0, x - o.x1);
    const dz = Math.max(o.z0 - z, 0, z - o.z1);
    return dx * dx + dz * dz < RADIUS * RADIUS;
  });
}

/** Slide along whatever is in the way instead of stopping dead. */
export function move(x: number, z: number, dx: number, dz: number): [number, number] {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12));
  for (let i = 0; i < steps; i++) {
    const nx = x + dx / steps;
    const nz = z + dz / steps;
    if (canStand(nx, nz)) {
      x = nx;
      z = nz;
    } else if (canStand(nx, z)) x = nx;
    else if (canStand(x, nz)) z = nz;
  }
  return [x, z];
}

export function roomAt(x: number, z: number): RoomId {
  let best: RoomId = 'atrium';
  let bd = Infinity;
  for (const [k, r] of Object.entries(ROOM_RECTS) as [RoomId, Rect][]) {
    const d = Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** Spot in front of something with a front, where a visitor stands to use it. */
export function standPoint(s: { x: number; z: number; rot: number; d: number }, gap = 0.75): { x: number; z: number; yaw: number } {
  const a = (s.rot * Math.PI) / 180;
  const f = s.d / 2 + gap;
  return { x: s.x + Math.sin(a) * f, z: s.z + Math.cos(a) * f, yaw: a };
}
