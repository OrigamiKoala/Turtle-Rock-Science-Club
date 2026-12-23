import * as THREE from 'three';
import { glow, std } from './materials';

/** A pointer event already turned into world terms. */
export interface Ptr {
  ray: THREE.Ray;
  /** pointer in pixels */
  px: number;
  py: number;
  dx: number;
  dy: number;
  camera: THREE.Camera;
  size: { w: number; h: number };
}

/**
 * Something on a table you can press, turn or drag. Every control can also be
 * worked without the 3D pointer: `press` and `nudge` drive the list of plain
 * buttons in the page, which is what keyboard and switch users get.
 */
export interface Control {
  id: string;
  label: string;
  hits: THREE.Object3D[];
  enabled?: () => boolean;
  down?: (p: Ptr) => void;
  drag?: (p: Ptr) => void;
  up?: (p: Ptr) => void;
  press?: () => void;
  nudge?: (dir: 1 | -1) => void;
  value?: () => string;
  /** highlight while hovered */
  hover?: (on: boolean) => void;
  /** leave out of the page's button list */
  hidden?: boolean;
  cursor?: string;
}

const FONT = '"Hedvig Letters Serif", Georgia, serif';

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number): number {
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (g.measureText(next).width > maxW && line) {
        g.fillText(line, x, y);
        y += lh;
        line = word;
      } else line = next;
    }
    g.fillText(line, x, y);
    y += lh;
  }
  return y;
}

export const font = (px: number, weight = 400) => `${weight} ${px}px ${FONT}`;

/** Text printed straight on a surface: a transparent plane lying in the xz plane, or upright. */
export function decal(text: string, size: number, color = '#2b2f31', opts: { align?: 'center' | 'left'; upright?: boolean; maxW?: number } = {}) {
  const ppm = 2400;
  const px = Math.round(size * ppm);
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font(px);
  const lines = text.split('\n');
  const w = Math.ceil(Math.max(...lines.map((l) => probe.measureText(l).width)) + px * 0.5);
  const h = Math.ceil(px * 1.3 * lines.length);
  const tex = canvasTexture(w, h, (g) => {
    g.font = font(px);
    g.fillStyle = color;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.strokeStyle = color;
    g.lineWidth = px * 0.035;
    lines.forEach((l, i) => {
      g.fillText(l, w / 2, px * 0.68 + i * px * 1.3);
      g.strokeText(l, w / 2, px * 0.68 + i * px * 1.3);
    });
  });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w / ppm, h / ppm),
    new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  if (!opts.upright) mesh.rotation.x = -Math.PI / 2;
  if (opts.align === 'left') mesh.geometry.translate(w / ppm / 2, 0, 0);
  mesh.renderOrder = 1;
  return mesh;
}

/** A lit display. Call `paint` only when what it shows changes. */
export class Screen {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  constructor(
    public wm: number,
    public hm: number,
    public w = 1024,
    public h = Math.round((1024 * hm) / wm),
    power = 1.15,
    frame = true,
  ) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = this.h;
    this.g = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(wm, hm),
      new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.5, envMapIntensity: 0.25, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: power }),
    );
    this.mesh.userData.fit = true;
    if (frame) {
      const b = 0.018;
      const f = new THREE.Mesh(roundedBox(wm + b * 2, hm + b * 2, 0.03, 0.008), std('#111214', 0.4, 0.5));
      f.position.z = -0.0162;
      this.mesh.add(f);
    }
  }
  paint(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
    const { g, w, h } = this;
    g.save();
    draw(g, w, h);
    g.restore();
    this.tex.needsUpdate = true;
  }
}

/** Box with softened edges. */
export function roundedBox(w: number, h: number, d: number, r = 0.005, seg = 2) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const g = new THREE.BoxGeometry(w, h, d, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  const half = new THREE.Vector3(w / 2, h / 2, d / 2);
  const N = seg * 2 + 1;
  // grid lines go to the edges of the rounding, not evenly across the face
  const remap = (t: number, hs: number) => {
    const i = Math.round((t / (2 * hs) + 0.5) * N);
    const k = seg + 0.5;
    const s = i <= seg ? -1 : 1;
    const q = i <= seg ? (seg - i) / seg : (i - seg - 1) / seg;
    void k;
    return s * (hs - r + r * q);
  };
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.set(remap(v.x, half.x), remap(v.y, half.y), remap(v.z, half.z));
    c.set(
      THREE.MathUtils.clamp(v.x, -half.x + r, half.x - r),
      THREE.MathUtils.clamp(v.y, -half.y + r, half.y - r),
      THREE.MathUtils.clamp(v.z, -half.z + r, half.z - r),
    );
    v.sub(c);
    if (v.lengthSq() < 1e-14) continue;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    v.multiplyScalar(r).add(c);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

export const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
};

// ---------------------------------------------------------------- controls

export function pushButton(o: {
  id: string;
  label: string;
  color?: string;
  r?: number;
  text?: string;
  ink?: string;
  press: () => void;
  enabled?: () => boolean;
  value?: () => string;
}): { group: THREE.Group; control: Control; lamp: (on: boolean) => void } {
  const r = o.r ?? 0.034;
  const g = new THREE.Group();
  const collar = mesh(new THREE.CylinderGeometry(r * 1.32, r * 1.38, 0.012, 40), std('#6c7174', 0.42, 0.75), 0, 0.006, 0);
  const capMat = std(o.color ?? '#d9a72e', 0.32, 0, { emissive: o.color ?? '#d9a72e', emissiveIntensity: 0.12 });
  const pts = [[0, 0.016], [r * 0.7, 0.0155], [r * 0.92, 0.0125], [r, 0.007], [r, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  const cap = mesh(new THREE.LatheGeometry(pts.reverse(), 40), capMat, 0, 0.012, 0);
  g.add(collar, cap);
  if (o.text) {
    const t = decal(o.text, 0.031, o.ink);
    t.position.set(0, 0.0015, r * 1.38 + 0.024);
    g.add(t);
  }
  let base = 0.12;
  let hov = false;
  const refresh = () => (capMat.emissiveIntensity = base + (hov ? 0.35 : 0));
  const release = () => (cap.position.y = 0.012);
  const control: Control = {
    id: o.id,
    label: o.label,
    hits: [cap, collar],
    enabled: o.enabled,
    value: o.value,
    down: () => {
      cap.position.y = 0.005;
    },
    up: release,
    press: () => {
      cap.position.y = 0.005;
      setTimeout(release, 120);
      o.press();
    },
    hover: (on) => {
      hov = on;
      refresh();
    },
  };
  return {
    group: g,
    control,
    lamp: (on) => {
      base = on ? 0.75 : 0.12;
      refresh();
    },
  };
}

const tmpV = new THREE.Vector3();

export function knob(o: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (v: number) => void;
  fmt?: (v: number) => string;
  /** radians of travel from min to max */
  sweep?: number;
  /** goes round and round instead of stopping */
  wrap?: boolean;
  r?: number;
  text?: string;
  ink?: string;
  enabled?: () => boolean;
}): { group: THREE.Group; control: Control; sync: () => void } {
  const r = o.r ?? 0.045;
  const sweep = o.wrap ? Math.PI * 2 : (o.sweep ?? Math.PI * 1.5);
  const g = new THREE.Group();
  const body = new THREE.Group();
  const prof = [[0, 0.036], [r * 0.78, 0.036], [r * 0.86, 0.033], [r * 0.9, 0.028], [r, 0.004], [r, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  const capMat = std('#24272a', 0.38, 0.55);
  const cap = mesh(new THREE.LatheGeometry(prof.reverse(), 48), capMat);
  const line = mesh(roundedBox(0.005, 0.003, r * 0.7, 0.001), glow('#ffe2ae', 1.3), 0, 0.0365, -r * 0.42);
  body.add(cap, line);
  const ring = mesh(new THREE.TorusGeometry(r * 1.22, 0.0022, 8, 64), std('#8b9092', 0.4, 0.8), 0, 0.002, 0);
  ring.rotation.x = Math.PI / 2;
  g.add(body, ring);
  const tickM = std('#4a4f52', 0.8);
  for (let i = 0; i <= 10; i++) {
    if (o.wrap && i === 10) break;
    const a = o.wrap ? (i / 10) * Math.PI * 2 : -sweep / 2 + (i / 10) * sweep;
    const t = mesh(new THREE.BoxGeometry(0.0022, 0.0006, 0.009), tickM, Math.sin(a) * r * 1.42, 0.0006, -Math.cos(a) * r * 1.42);
    t.rotation.y = -a;
    t.castShadow = false;
    g.add(t);
  }
  if (o.text) {
    const t = decal(o.text, 0.031, o.ink);
    t.position.set(0, 0.0015, r * 1.5 + 0.026);
    g.add(t);
  }
  const angle = () => {
    const u = (o.get() - o.min) / (o.max - o.min);
    return o.wrap ? u * Math.PI * 2 : -sweep / 2 + u * sweep;
  };
  const sync = () => {
    body.rotation.y = -angle();
  };
  sync();
  const clampSet = (v: number) => {
    const span = o.max - o.min;
    if (o.wrap) v = o.min + ((((v - o.min) % span) + span) % span);
    v = THREE.MathUtils.clamp(v, o.min, o.max);
    o.set(Math.round(v / o.step) * o.step);
    sync();
  };
  let last = 0;
  let acc = 0;
  const ang = (p: Ptr) => {
    tmpV.setFromMatrixPosition(g.matrixWorld).project(p.camera);
    const cx = ((tmpV.x + 1) / 2) * p.size.w;
    const cy = ((1 - tmpV.y) / 2) * p.size.h;
    return Math.atan2(p.px - cx, cy - p.py);
  };
  const control: Control = {
    id: o.id,
    label: o.label,
    hits: [cap],
    enabled: o.enabled,
    cursor: 'grab',
    down: (p) => {
      last = ang(p);
      acc = o.get();
    },
    drag: (p) => {
      const a = ang(p);
      let d = a - last;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      last = a;
      acc += (d / sweep) * (o.max - o.min);
      if (!o.wrap) acc = THREE.MathUtils.clamp(acc, o.min, o.max);
      clampSet(acc);
    },
    nudge: (dir) => clampSet(o.get() + dir * o.step),
    value: () => (o.fmt ? o.fmt(o.get()) : String(o.get())),
    hover: (on) => {
      capMat.emissive.set(on ? '#3a3a30' : '#000000');
    },
  };
  return { group: g, control, sync };
}

export function slider(o: {
  id: string;
  label: string;
  len: number;
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (v: number) => void;
  fmt?: (v: number) => string;
  text?: string;
  ink?: string;
  color?: string;
  enabled?: () => boolean;
}): { group: THREE.Group; control: Control; sync: () => void } {
  const g = new THREE.Group();
  const slot = mesh(roundedBox(o.len + 0.03, 0.004, 0.014, 0.0018), std('#0c0d0e', 0.7, 0.3), 0, 0.001, 0);
  const plate = mesh(roundedBox(o.len + 0.05, 0.004, 0.05, 0.0018), std('#4b5053', 0.45, 0.6), 0, -0.0005, 0);
  const hMat = std(o.color ?? '#24272a', 0.35, 0.2);
  const handle = mesh(roundedBox(0.026, 0.026, 0.046, 0.005), hMat, 0, 0.016, 0);
  const mark = mesh(new THREE.BoxGeometry(0.003, 0.001, 0.03), glow('#ffe2ae', 1.3), 0, 0.0135, 0);
  handle.add(mark);
  g.add(plate, slot, handle);
  if (o.text) {
    const t = decal(o.text, 0.031, o.ink);
    t.position.set(0, 0.0015, 0.046);
    g.add(t);
  }
  const sync = () => {
    handle.position.x = ((o.get() - o.min) / (o.max - o.min) - 0.5) * o.len;
  };
  sync();
  const put = (v: number) => {
    o.set(Math.round(THREE.MathUtils.clamp(v, o.min, o.max) / o.step) * o.step);
    sync();
  };
  const plane = new THREE.Plane();
  const nrm = new THREE.Vector3();
  let grab = 0;
  const at = (p: Ptr) => {
    nrm.set(0, 1, 0).transformDirection(g.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(nrm, tmpV.setFromMatrixPosition(g.matrixWorld));
    const hit = p.ray.intersectPlane(plane, tmpV);
    return hit ? g.worldToLocal(hit).x : null;
  };
  const control: Control = {
    id: o.id,
    label: o.label,
    hits: [handle, slot, plate],
    enabled: o.enabled,
    cursor: 'ew-resize',
    down: (p) => {
      const x = at(p);
      grab = x !== null && Math.abs(x - handle.position.x) < 0.03 ? x - handle.position.x : 0;
      control.drag!(p);
    },
    drag: (p) => {
      const x = at(p);
      if (x !== null) put(o.min + ((x - grab) / o.len + 0.5) * (o.max - o.min));
    },
    nudge: (dir) => put(o.get() + dir * o.step),
    value: () => (o.fmt ? o.fmt(o.get()) : String(o.get())),
    hover: (on) => hMat.emissive.set(on ? '#33332a' : '#000000'),
  };
  return { group: g, control, sync };
}

/** Where a ray crosses a horizontal plane, in some object's local frame. */
export function onPlane(p: Ptr, frame: THREE.Object3D, y: number, out = new THREE.Vector3()): THREE.Vector3 | null {
  const n = new THREE.Vector3(0, 1, 0).transformDirection(frame.matrixWorld);
  const o = new THREE.Vector3(0, y, 0).applyMatrix4(frame.matrixWorld);
  const hit = p.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, o), out);
  return hit ? frame.worldToLocal(hit) : null;
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of mats) {
      for (const v of Object.values(mt)) if (v instanceof THREE.CanvasTexture) v.dispose();
      mt.dispose();
    }
  });
}
