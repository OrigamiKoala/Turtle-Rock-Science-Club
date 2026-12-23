import { REAGENTS, calculateTitrationState, getIndicatorColor } from '../../titration/chem';
import { glass, glow, liquid, std } from '../engine/materials';
import { Ptr, Station, StationHost, StationSpec, TOP } from '../engine/Station';
import { Screen, decal, font, mesh, roundedBox } from '../engine/widgets';
import { ELEMENTS, El, FORMULA, REACTIONS, REACTION_GOALS, SYMBOLS, react } from '../sims';
import { THREE, UI, V, ball, clear, clamp, plot, rod, span } from './parts';

const COLORS: Record<El, string> = { H: '#e9ecec', C: '#2c2f33', N: '#2f56c9', O: '#c62a22' };
const RADII: Record<El, number> = { H: 0.045, C: 0.066, N: 0.063, O: 0.061 };
const PEGS: Record<El, number> = { H: 1, C: 4, N: 3, O: 2 };
const LONE: Record<El, number> = { H: 0, C: 0, N: 1, O: 2 };
const plastic = (c: string) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.15 });

interface Atom {
  el: El;
  p: THREE.Vector3;
  v: THREE.Vector3;
  node: THREE.Group;
  /** directions of free pegs and unshared pairs, kept as points on a little sphere */
  arms: { d: THREE.Vector3; peg: THREE.Object3D; free: boolean }[];
  home: THREE.Vector3;
}
interface Bond {
  a: Atom;
  b: Atom;
  n: number;
  rods: THREE.Mesh[];
}
const KITS: { atoms: El[]; name: string }[] = [
  { atoms: ['C', 'H', 'H', 'H', 'H'], name: 'CH4' },
  { atoms: ['O', 'H', 'H'], name: 'H2O' },
  { atoms: ['C', 'O', 'O'], name: 'CO2' },
];

/** Snap-together atoms. Shapes are not stored anywhere: electron pairs repel and the model settles. */
export class Molecule extends Station {
  private atoms: Atom[] = [];
  private bonds: Bond[] = [];
  private holder = new THREE.Group();
  private grab: { a: Atom; plane: THREE.Plane; off: THREE.Vector3 } | null = null;
  private spin = 0;
  private spinV = 0;
  private settled = 0;
  private done = false;
  private pick: [number, number] = [0, 1];
  private screen = new Screen(0.62, 0.36, 900, 522, 1.0);
  private C = V(0, TOP + 0.36, -0.12);
  private halo: THREE.Mesh;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 1.95, 1.5], look: [0, 1.14, -0.14] };
    this.holder.position.copy(this.C);
    this.root.add(this.holder);
    const tray = mesh(roundedBox(1.5, 0.014, 0.8, 0.006), std('#5c6468', 0.85), 0, TOP + 0.007, -0.14);
    this.root.add(tray);
    this.halo = mesh(new THREE.TorusGeometry(0.34, 0.004, 12, 96), glow('#8fe07a', 0.2), 0, TOP + 0.02, -0.12);
    this.halo.rotation.x = Math.PI / 2;
    this.root.add(this.halo);
    this.screen.mesh.position.set(0.93, TOP + 0.26, -0.42);
    this.screen.mesh.rotation.set(-0.16, -0.42, 0, 'YXZ');
    this.root.add(this.screen.mesh);
    this.root.add(rod(0.012, 0.1, std('#1a1b1d', 0.4, 0.7), 0.93, TOP + 0.045, -0.44));
    this.button(0.5, { id: 'reset', label: 'Take apart', text: 'Take Apart', color: '#b5532d', press: () => this.setStep(this.step) });
    this.slider(-0.35, { id: 'spin', label: 'Spin', text: 'Turn the Model', len: 0.6, min: -180, max: 180, step: 1, get: () => this.spin, set: (v) => (this.spin = v), fmt: (v) => `${v}°` });
    // the same thing without dragging
    const nm = (i: number) => (this.atoms[i] ? `${{ H: 'hydrogen', C: 'carbon', N: 'nitrogen', O: 'oxygen' }[this.atoms[i].el]} ${i + 1}` : '');
    for (const k of [0, 1] as const)
      this.controls.push({ id: `pick${k}`, label: k ? 'Second atom' : 'First atom', hits: [], nudge: (d) => (this.pick[k] = (this.pick[k] + d + this.atoms.length) % this.atoms.length), value: () => nm(this.pick[k]) });
    this.controls.push({ id: 'join', label: 'Join these two', hits: [], press: () => this.join(this.atoms[this.pick[0]], this.atoms[this.pick[1]]) });
  }

  setStep(i: number) {
    this.step = i;
    this.done = false;
    this.settled = 0;
    this.holder.clear();
    this.controls = this.controls.filter((c) => !c.id.startsWith('atom'));
    this.bonds = [];
    this.pick = [0, 1];
    this.spin = 0;
    const kit = KITS[i].atoms;
    this.atoms = kit.map((el, k) => {
      const node = new THREE.Group();
      node.add(ball(RADII[el], plastic(COLORS[el]), 0, 0, 0, 40));
      const a = kit.length === 3 ? (k - 1) * 0.36 : 0;
      const home = k === 0 ? V(0, 0, 0) : kit.length === 3 ? V(a || -0.36, -0.14, 0.14) : V([-0.5, -0.33, 0.33, 0.5][k - 1], [-0.02, -0.2, -0.2, -0.02][k - 1], 0.1);
      if (kit.length === 3 && k > 0) home.x = k === 1 ? -0.4 : 0.4;
      const arms = Array.from({ length: PEGS[el] + LONE[el] }, (_, j) => {
        const free = j < PEGS[el];
        const g = Math.acos(1 - (2 * (j + 0.5)) / (PEGS[el] + LONE[el]));
        const f = j * 2.4 + 0.3;
        const d = V(Math.sin(g) * Math.cos(f), Math.cos(g), Math.sin(g) * Math.sin(f));
        const peg = free ? rod(0.009, 0.05, std('#c9cccd', 0.3, 0.85)) : ball(0.03, new THREE.MeshPhysicalMaterial({ color: '#9fd8ff', transparent: true, opacity: 0, depthWrite: false, roughness: 0.2 }), 0, 0, 0, 20);
        peg.castShadow = free;
        node.add(peg);
        return { d, peg, free };
      });
      node.position.copy(home);
      this.holder.add(node);
      const at: Atom = { el, p: home.clone(), v: V(), node, arms, home };
      this.controls.push({
        id: `atom${k}`,
        label: '',
        hidden: true,
        hits: [node.children[0]],
        cursor: 'grab',
        down: (p) => this.take(at, p),
        drag: (p) => this.pull(p),
        up: () => this.drop(),
        hover: (on) => ((node.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>).material.emissive.set(on ? '#2a3320' : '#000000')),
      });
      return at;
    });
    this.host.touch();
    this.paint();
  }
  private take(a: Atom, p: Ptr) {
    const n = p.camera.getWorldDirection(V());
    const w = a.node.getWorldPosition(V());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, w);
    const hit = p.ray.intersectPlane(plane, V());
    this.grab = { a, plane, off: hit ? w.sub(hit) : V() };
  }
  private pull(p: Ptr) {
    if (!this.grab) return;
    const hit = p.ray.intersectPlane(this.grab.plane, V());
    if (!hit) return;
    this.holder.worldToLocal(hit.add(this.grab.off));
    hit.x = clamp(hit.x, -0.75, 0.75);
    hit.y = clamp(hit.y, -0.28, 0.55);
    hit.z = clamp(hit.z, -0.45, 0.45);
    this.grab.a.p.copy(hit);
    this.grab.a.v.set(0, 0, 0);
  }
  private drop() {
    const g = this.grab;
    this.grab = null;
    if (!g) return;
    let best: Atom | null = null;
    let bd = 1;
    for (const o of this.atoms) {
      if (o === g.a) continue;
      const reach = RADII[o.el] + RADII[g.a.el] + 0.075;
      const d = o.p.distanceTo(g.a.p) / reach;
      if (d < bd) [bd, best] = [d, o];
    }
    if (best) this.join(g.a, best);
  }
  private free(a: Atom) {
    return PEGS[a.el] - this.bonds.reduce((n, b) => n + (b.a === a || b.b === a ? b.n : 0), 0);
  }
  private join(a: Atom, b: Atom) {
    if (a === b) return;
    if (!this.free(a) || !this.free(b)) {
      this.host.say('One of those atoms has no peg left, so they will not connect.');
      this.host.sfx('thud');
      return;
    }
    let bond = this.bonds.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
    if (!bond) {
      bond = { a, b, n: 0, rods: [] };
      this.bonds.push(bond);
    }
    bond.n++;
    const r = rod(0.011, 1, std('#c9cccd', 0.3, 0.85));
    bond.rods.push(r);
    this.holder.add(r);
    for (const q of [a, b]) {
      const other = q === a ? b : a;
      const dir = other.p.clone().sub(q.p).normalize();
      const arm = q.arms.filter((x) => x.free).sort((x, y) => y.d.dot(dir) - x.d.dot(dir))[0];
      arm.free = false;
      arm.peg.visible = false;
      q.arms = q.arms.filter((x) => x !== arm);
    }
    this.settled = 0;
    this.host.sfx('click');
    this.paint();
  }
  private whole() {
    if (this.atoms.some((a) => this.free(a) > 0)) return false;
    const seen = new Set([this.atoms[0]]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const b of this.bonds) if (seen.has(b.a) !== seen.has(b.b)) (seen.add(b.a), seen.add(b.b), (grew = true));
    }
    return seen.size === this.atoms.length;
  }
  /** Everything that sticks out of an atom pushes everything else that sticks out of it. */
  private relax(dt: number) {
    const f = new Map(this.atoms.map((a) => [a, V()]));
    const d = V();
    for (const b of this.bonds) {
      d.subVectors(b.b.p, b.a.p);
      const L = d.length() || 1e-4;
      const want = RADII[b.a.el] + RADII[b.b.el] + (b.n === 2 ? 0.075 : 0.095);
      d.multiplyScalar(((L - want) * 90) / L);
      f.get(b.a)!.add(d);
      f.get(b.b)!.sub(d);
    }
    for (const a of this.atoms) {
      const ds: { u: THREE.Vector3; w: number; atom?: Atom; arm?: Atom['arms'][number] }[] = [];
      for (const b of this.bonds) {
        const o = b.a === a ? b.b : b.b === a ? b.a : null;
        if (o) ds.push({ u: o.p.clone().sub(a.p).normalize(), w: 1, atom: o });
      }
      for (const arm of a.arms) ds.push({ u: arm.d, w: arm.free ? 1 : 1.32, arm });
      const push = ds.map(() => V());
      for (let i = 0; i < ds.length; i++)
        for (let j = i + 1; j < ds.length; j++) {
          d.subVectors(ds[i].u, ds[j].u);
          const q = d.length() + 0.05;
          if (q < 0.1) d.set(Math.sin(i * 7 + 1), Math.cos(j * 5), Math.sin(j + i)).normalize();
          d.multiplyScalar((ds[i].w * ds[j].w) / (q * q * q));
          push[i].add(d);
          push[j].sub(d);
        }
      ds.forEach((q, i) => {
        const g = push[i];
        g.addScaledVector(q.u, -g.dot(q.u));
        if (q.arm) q.arm.d.addScaledVector(g, Math.min(0.3, dt * 6)).normalize();
        else if (q.atom) {
          f.get(q.atom)!.addScaledVector(g, 1.3);
          f.get(a)!.addScaledVector(g, -1.3);
        }
      });
    }
    const joined = new Set(this.bonds.flatMap((b) => [b.a, b.b]));
    let speed = 0;
    for (const a of this.atoms) {
      if (this.grab?.a === a) continue;
      const g = f.get(a)!;
      if (!joined.has(a)) g.add(d.subVectors(a.home, a.p).multiplyScalar(14));
      a.v.addScaledVector(g, dt).multiplyScalar(Math.exp(-dt * 7));
      a.p.addScaledVector(a.v, dt);
      speed = Math.max(speed, a.v.length());
    }
    if (joined.size && !this.grab) {
      const c = V();
      joined.forEach((a) => c.add(a.p));
      c.divideScalar(joined.size).multiplyScalar(Math.min(1, dt * 4));
      joined.forEach((a) => a.p.sub(c));
    }
    return speed;
  }
  private angle(): number | null {
    const mid = this.atoms[0];
    const o = this.bonds.map((b) => (b.a === mid ? b.b : b.b === mid ? b.a : null)).filter(Boolean) as Atom[];
    if (o.length < 2) return null;
    let s = 0;
    let n = 0;
    for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++, n++) s += o[i].p.clone().sub(mid.p).angleTo(o[j].p.clone().sub(mid.p));
    return (s / n) * (180 / Math.PI);
  }
  private shown = '';
  update(dt: number, t: number, active: boolean) {
    const h = Math.min(dt, 0.033) / 3;
    let v = 0;
    for (let i = 0; i < 3; i++) v = this.relax(h);
    const whole = this.whole();
    this.settled = whole && v < 0.02 && !this.grab ? this.settled + dt : 0;
    if (whole && !this.grab && !this.host.reduceMotion) this.spinV += (0.5 - this.spinV) * dt;
    else this.spinV *= Math.exp(-dt * 6);
    this.holder.rotation.y += this.spinV * dt;
    if (this.spin !== this.spinAt) {
      this.holder.rotation.y += ((this.spin - this.spinAt) * Math.PI) / 180;
      this.spinAt = this.spin;
      this.spinV = 0;
    }
    for (const a of this.atoms) {
      a.node.position.copy(a.p);
      const r = RADII[a.el];
      for (const arm of a.arms) {
        arm.peg.position.copy(arm.d).multiplyScalar(r + (arm.free ? 0.022 : 0.004));
        arm.peg.quaternion.setFromUnitVectors(V(0, 1, 0), arm.d);
        if (!arm.free) {
          const m = (arm.peg as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
          m.opacity += ((this.done ? 0.5 : 0) - m.opacity) * Math.min(1, dt * 2);
          arm.peg.visible = m.opacity > 0.02;
          arm.peg.scale.set(1, 1.5, 1);
        }
      }
    }
    for (const b of this.bonds) {
      const side = b.n === 2 ? 0.017 : 0;
      const d = V().subVectors(b.b.p, b.a.p);
      const s = V(0, 0, 1).cross(d).normalize().multiplyScalar(side);
      b.rods.forEach((r, i) => span(r, b.a.p.clone().addScaledVector(s, i ? -1 : 1), b.b.p.clone().addScaledVector(s, i ? -1 : 1)));
    }
    (this.halo.material as THREE.MeshStandardMaterial).emissiveIntensity = whole ? 2.2 + 0.6 * Math.sin(t * 3) : 0.15;
    if (this.settled > 1 && !this.done) {
      this.done = true;
      this.solve();
      this.paint();
    }
    if (active) {
      const a = this.angle();
      const s = `${a ? a.toFixed(0) : ''}${whole}${this.done}`;
      if (s !== this.shown) this.paint();
      this.shown = s;
    }
  }
  private spinAt = 0;
  private paint() {
    const a = this.angle();
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(44);
      g.fillStyle = UI.mute;
      g.fillText('Pegs still open', 44, 74);
      g.fillText('Angle between bonds', 44, 280);
      g.font = font(104);
      g.fillStyle = UI.text;
      g.fillText(String(this.atoms.reduce((n, q) => n + this.free(q), 0)), 44, 182);
      g.fillStyle = a ? UI.green : UI.mute;
      g.fillText(a ? `${a.toFixed(0)}°` : 'none yet', 44, 390);
      if (this.done) {
        g.font = font(40);
        g.fillStyle = UI.amber;
        g.fillText(['Methane', 'Water', 'Carbon dioxide'][this.step], 44, 478);
      }
    });
  }
}

// ------------------------------------------------------------------ titration

/** Burette over flask. pH and dye color come from the Titration Lab's solver. */
export class Titration extends Station {
  private tap = 0;
  private vol = 0;
  private conc = 0.1;
  private sample = 25;
  private guess = 0.1;
  private curve: [number, number][] = [];
  private pH = 1;
  private pink = 0;
  private flash = 0;
  private stirred = 0;
  private falling: { m: THREE.Mesh; y: number }[] = [];
  private column: THREE.Mesh;
  private flask: THREE.MeshPhysicalMaterial;
  private body: THREE.Mesh;
  private puff: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  private bar: THREE.Mesh;
  private stream: THREE.Mesh;
  private valve: THREE.Mesh;
  private screen = new Screen(1.34, 0.8, 1280, 764, 1.05);
  private kTap;
  private kGuess;
  private judged = false;
  private X = -0.3;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0.05, 1.62, 1.22], look: [0.08, 1.24, -0.6] };
    this.fit = [[this.X - 0.15, 0.92, 0], [this.X, 1.95, -0.2]];
    const { X } = this;
    const Z = -0.14;
    const steel = std('#c4c8ca', 0.25, 0.95);
    const g = this.root;
    g.add(mesh(roundedBox(0.3, 0.022, 0.24, 0.006), std('#e8e6df', 0.35), X, TOP + 0.011, Z - 0.06));
    g.add(rod(0.007, 0.98, steel, X, TOP + 0.5, Z - 0.13));
    for (const y of [0.56, 0.8]) g.add(mesh(roundedBox(0.018, 0.018, 0.13, 0.004), std('#24272a', 0.5, 0.5), X, TOP + y, Z - 0.066));
    const tube = rod(0.0135, 0.56, glass(0.2), X, TOP + 0.71, Z);
    tube.renderOrder = 6;
    tube.castShadow = false;
    this.column = rod(0.0108, 1, liquid('#dff2f5', 0.55), X, 0, Z);
    this.column.renderOrder = 5;
    g.add(tube, this.column);
    for (let i = 0; i <= 10; i++) {
      const t = mesh(new THREE.TorusGeometry(0.0138, 0.0006, 6, 32, i % 5 ? 2 : 6.28), std('#26454c', 0.6), X, TOP + 0.97 - i * 0.05, Z);
      t.rotation.x = Math.PI / 2;
      g.add(t);
    }
    this.valve = mesh(roundedBox(0.012, 0.052, 0.014, 0.003), std('#d0442f', 0.35), X, TOP + 0.415, Z + 0.02);
    g.add(rod(0.013, 0.03, std('#f1f0ea', 0.4), X, TOP + 0.415, Z), this.valve, rod(0.0025, 0.05, glass(0.5), X, TOP + 0.38, Z, 0.005));
    // conical flask as a lathe, with its contents as a smaller lathe
    const prof = (k: number, top: number) => [[0, 0.004], [0.088 * k, 0.004], [0.094 * k, 0.012], ...(top > 0.13 ? [[0.024 * k, 0.15], [0.021 * k, 0.17], [0.021 * k, top], [0.027 * k, top + 0.004]] : [[0.094 * k - ((0.07 * k) / 0.138) * (top - 0.012), top], [0, top]])].map(([x, y]) => new THREE.Vector2(x, y));
    const fl = new THREE.Mesh(new THREE.LatheGeometry(prof(1, 0.22), 64), glass(0.17));
    fl.position.set(X, TOP + 0.024, Z);
    fl.renderOrder = 6;
    this.flask = liquid('#eef6f6', 0.34);
    this.body = new THREE.Mesh(new THREE.LatheGeometry(prof(0.965, 0.075), 64), this.flask);
    this.body.position.set(X, TOP + 0.026, Z);
    this.body.renderOrder = 4;
    this.puff = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 16), new THREE.MeshPhysicalMaterial({ color: '#e91e63', transparent: true, opacity: 0, depthWrite: false }));
    this.puff.position.set(X, TOP + 0.09, Z);
    this.puff.renderOrder = 5;
    this.bar = mesh(new THREE.CapsuleGeometry(0.005, 0.03, 6, 12), std('#f3f3f0', 0.3), X, TOP + 0.036, Z);
    this.bar.rotation.z = Math.PI / 2;
    this.stream = rod(0.0014, 0.27, liquid('#e6f6f8', 0.7), X, TOP + 0.235, Z);
    this.stream.visible = false;
    g.add(fl, this.body, this.puff, this.bar, this.stream);
    for (const [i, c, n] of [[0, '#c9b06a', 'Base 0.100'], [1, '#b7d2d6', 'Acid']] as const) {
      const x = 0.12 + i * 0.17;
      g.add(rod(0.05, 0.14, liquid(c, 0.5), x, TOP + 0.075, -0.32), rod(0.054, 0.17, glass(0.16), x, TOP + 0.09, -0.32), rod(0.022, 0.05, std('#1e2224', 0.5), x, TOP + 0.2, -0.32));
      const l = decal(n, 0.022, '#e8e4d8');
      l.position.set(x, TOP + 0.003, -0.235);
      g.add(l);
    }
    this.screen.mesh.position.set(0.52, 1.9, -0.53);
    g.add(this.screen.mesh);

    this.kTap = this.slider(-0.62, { id: 'tap', label: 'Tap', text: 'Tap: Closed to Open', len: 0.4, min: 0, max: 10, step: 1, get: () => this.tap, set: (v) => (this.tap = v), fmt: (v) => (v === 0 ? 'closed' : `${v} of 10`) });
    this.button(-0.2, { id: 'drop', label: 'One drop', text: 'One Drop', color: '#3f8fd0', press: () => (this.shut(), this.add(0.05)) });
    this.button(0.05, { id: 'fresh', label: 'Fresh flask', text: 'Fresh Flask', color: '#b5532d', press: () => this.refill() });
    this.kGuess = this.knob(0.5, { id: 'guess', label: 'Acid strength', text: 'Acid Strength', min: 0.02, max: 0.2, step: 0.001, get: () => this.guess, set: (v) => ((this.guess = v), this.paint()), fmt: (v) => v.toFixed(3), enabled: () => this.step === 1 });
    this.button(0.86, { id: 'check', label: 'Check', text: 'Check', enabled: () => this.step === 1, press: () => this.check() });
  }
  setStep(i: number) {
    this.step = i;
    this.kGuess.group.visible = i === 1;
    this.sample = i ? 20 : 25;
    if (i) this.conc = [0.137, 0.082, 0.156, 0.118][Math.floor(Math.random() * 4)];
    else this.conc = 0.1;
    this.guess = 0.05;
    this.kGuess.sync();
    this.refill();
  }
  private refill() {
    this.vol = 0;
    this.curve = [];
    this.judged = false;
    this.shut();
    this.recalc();
  }
  private shut() {
    this.tap = 0;
    this.kTap?.sync();
  }
  private recalc() {
    this.pH = calculateTitrationState({ analyte: REAGENTS.hcl, analyteConc: this.conc, analyteVolumeMl: this.sample, titrant: REAGENTS.naoh, titrantConc: 0.1, titrantVolumeMl: this.vol }).pH;
    this.pink = getIndicatorColor('phenolphthalein', this.pH).fractionBase;
    this.curve.push([this.vol, this.pH]);
    this.paint();
  }
  private add(ml: number) {
    if (this.vol >= 50) return;
    this.vol = Math.min(50, this.vol + ml);
    this.flash = Math.min(1, this.flash + 0.8);
    this.host.sfx('drop');
    this.recalc();
    this.stirred = 0;
  }
  private acc = 0;
  update(dt: number, t: number) {
    if (this.tap > 0) {
      this.acc += dt * 0.055 * Math.pow(this.tap, 1.75);
      if (this.acc >= 0.05) {
        const n = Math.floor(this.acc / 0.05) * 0.05;
        this.acc -= n;
        this.vol = Math.min(50, this.vol + n);
        this.flash = 1;
        this.recalc();
        if (this.tap < 4) this.host.sfx('drop');
        if (this.vol >= 50) this.shut();
      }
      this.stirred = 0;
    } else this.stirred += dt;
    this.stream.visible = this.tap > 3;
    this.valve.rotation.z = (this.tap / 10) * (Math.PI / 2);
    const h = 0.52 * (1 - this.vol / 50) + 0.004;
    this.column.scale.y = h;
    this.column.position.y = TOP + 0.44 + h / 2;
    this.body.scale.y = 0.75 + this.vol / 70;
    if (!this.host.reduceMotion) this.bar.rotation.y = t * 9;
    this.flash = Math.max(0, this.flash - dt * (1.6 - 1.2 * Math.min(1, this.vol / ((this.conc * this.sample) / 0.1))));
    this.puff.material.opacity = this.pink > 0.5 ? 0 : this.flash * 0.6;
    this.puff.scale.setScalar(0.6 + (1 - this.flash) * 1.4);
    const f = this.pink;
    this.flask.color.set('#eef6f6').lerp(new THREE.Color('#e0145f'), Math.min(1, f * 1.25));
    this.flask.opacity = 0.34 + f * 0.45;
    if (this.step === 0 && this.stirred > 0.9 && !this.judged && this.vol > 0) {
      if (this.pink > 0.12) {
        this.judged = true;
        const over = this.vol - 25;
        if (over < 0.32) {
          this.host.say(`The pink stays. You used ${this.vol.toFixed(2)} mL.`);
          this.solve();
        } else this.host.say(`The pink stays, but it is very dark. You went about ${over.toFixed(1)} mL past the change. Take a fresh flask and creep up on it.`);
      }
    }
  }
  private check() {
    const need = (this.conc * this.sample) / 0.1;
    if (this.pink < 0.12) return this.host.say('The flask has not turned pink yet, so you do not know how much base it needs.');
    if (this.vol - need > 0.6) return this.host.say('That flask went far past the color change. Its volume will not give you a good answer.');
    const e = (this.guess - this.conc) / this.conc;
    if (Math.abs(e) < 0.03) {
      this.host.say(`The label under the bottle says ${this.conc.toFixed(3)}. Your number is within 3%.`);
      this.solve();
    } else this.host.say(e > 0 ? 'With that strength, the acid would have needed more base than you used.' : 'With that strength, the acid would have turned pink sooner than it did.');
  }
  private paint() {
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(38);
      g.fillStyle = UI.mute;
      g.fillText('Base added', 50, 64);
      g.fillText('pH', 480, 64);
      g.font = font(76);
      g.fillStyle = UI.text;
      g.fillText(`${this.vol.toFixed(2)} mL`, 50, 144);
      g.fillText(this.pH.toFixed(2), 480, 144);
      if (this.step === 1) {
        g.font = font(38);
        g.fillStyle = UI.mute;
        g.fillText('Your answer', 830, 64);
        g.font = font(76);
        g.fillStyle = UI.amber;
        g.fillText(this.guess.toFixed(3), 830, 144);
      }
      const ax = plot(g, { x: 90, y: 180, w: w - 140, h: h - 290 }, [0, 50], [0, 14], [{ pts: this.curve, color: '#ff86b4', w: 7 }]);
      g.font = font(28);
      g.fillStyle = UI.mute;
      for (const q of [0, 7, 14]) g.fillText(String(q), 44, ax.Y(q) + (q ? 22 : 0));
      g.textAlign = 'center';
      for (const q of [0, 10, 20, 30, 40, 50]) g.fillText(String(q), ax.X(q), h - 72);
      g.textAlign = 'left';
      g.fillText(this.step ? 'Acid in the flask: 20.0 mL, strength unknown. Base: 0.100' : 'Acid in the flask: 25.0 mL. Base: 0.100 moles per liter', 90, h - 24);
    });
  }
}

// ------------------------------------------------------------------ reaction chamber

const SHAPES: Record<string, { el: El; p: [number, number, number] }[]> = {
  H2: [{ el: 'H', p: [-0.6, 0, 0] }, { el: 'H', p: [0.6, 0, 0] }],
  O2: [{ el: 'O', p: [-0.85, 0, 0] }, { el: 'O', p: [0.85, 0, 0] }],
  N2: [{ el: 'N', p: [-0.8, 0, 0] }, { el: 'N', p: [0.8, 0, 0] }],
  H2O: [{ el: 'O', p: [0, 0.2, 0] }, { el: 'H', p: [-1.0, -0.6, 0] }, { el: 'H', p: [1.0, -0.6, 0] }],
  NH3: [{ el: 'N', p: [0, 0.3, 0] }, ...[0, 1, 2].map((i) => ({ el: 'H' as El, p: [1.1 * Math.cos(i * 2.094), -0.25, 1.1 * Math.sin(i * 2.094)] as [number, number, number] }))],
  CH4: [{ el: 'C', p: [0, 0, 0] }, ...([[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]] as const).map((q) => ({ el: 'H' as El, p: q.map((v) => v * 0.72) as [number, number, number] }))],
  CO2: [{ el: 'C', p: [0, 0, 0] }, { el: 'O', p: [-1.35, 0, 0] }, { el: 'O', p: [1.35, 0, 0] }],
};
const VDW: Record<El, number> = { H: 0.62, C: 0.98, N: 0.94, O: 0.92 };
const ATOM_MATS = {} as Record<El, THREE.Material>;
export function molecule(f: string, k: number) {
  const g = new THREE.Group();
  for (const a of SHAPES[f]) g.add(ball(VDW[a.el] * k, (ATOM_MATS[a.el] ??= plastic(COLORS[a.el])), a.p[0] * k, a.p[1] * k, a.p[2] * k, 24));
  return g;
}
interface Floater {
  f: string;
  o: THREE.Group;
  v: THREE.Vector3;
  w: THREE.Vector3;
  to?: THREE.Vector3;
  dead?: boolean;
}

/** Pour in whole molecules, press Spark, and see what is left. */
export class Crucible extends Station {
  private amt = [2, 2];
  private flo: Floater[] = [];
  private queue: { t: number; at: THREE.Vector3; take: Floater[]; fired: boolean }[] = [];
  private fused = false;
  private phase: 'load' | 'run' | 'done' = 'load';
  private t = 0;
  private box = V(0.3, 0.27, 0.22);
  private C = V(0.05, TOP + 0.45, -0.18);
  private cage = new THREE.Group();
  private flash: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private screen = new Screen(1.1, 0.86, 1100, 860, 1.05);
  private dials;
  private names: THREE.Mesh[] = [];

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0.15, 1.72, 1.3], look: [0.18, 1.34, -0.6] };
    this.fit = [[-0.3, 1.75, -0.18], [0.4, 0.92, 0.1]];
    this.cage.position.copy(this.C);
    this.root.add(this.cage);
    const steel = std('#8d9396', 0.3, 0.95);
    const g = this.root;
    g.add(rod(0.36, 0.05, std('#2a2d30', 0.4, 0.8), this.C.x, TOP + 0.025, this.C.z, 0.35, 72), rod(0.345, 0.03, steel, this.C.x, TOP + 0.065, this.C.z, 0.345, 72));
    const jar = rod(0.33, 0.66, glass(0.1), this.C.x, TOP + 0.41, this.C.z, 0.33, 72);
    jar.castShadow = false;
    jar.renderOrder = 6;
    g.add(jar, rod(0.345, 0.03, steel, this.C.x, TOP + 0.755, this.C.z, 0.345, 72), rod(0.05, 0.05, std('#2a2d30', 0.4, 0.8), this.C.x, TOP + 0.79, this.C.z));
    for (const q of [-1, 1]) g.add(rod(0.004, 0.16, std('#b87333', 0.3, 1), this.C.x + q * 0.02, TOP + 0.15, this.C.z));
    this.flash = ball(0.09, glow('#ffd9a0', 0), 0, 0, 0) as typeof this.flash;
    this.flash.material.transparent = true;
    this.flash.material.blending = THREE.AdditiveBlending;
    this.flash.material.depthWrite = false;
    this.flash.castShadow = false;
    this.cage.add(this.flash);
    this.screen.mesh.position.set(0.88, 1.9, -0.53);
    g.add(this.screen.mesh);
    this.dials = [0, 1].map((i) =>
      this.knob(-0.62 + i * 0.36, { id: `amt${i}`, label: i ? 'Second gas' : 'First gas', min: 0, max: 8, step: 1, get: () => this.amt[i], set: (v) => this.setAmt(i, v), fmt: (v) => `${v} ${REACTIONS[this.step].left[i].label.toLowerCase()}` }),
    );
    this.button(0.18, { id: 'spark', label: 'Spark', text: 'Spark', color: '#d9632e', r: 0.042, press: () => this.spark() });
    this.button(0.5, { id: 'empty', label: 'Start over', text: 'Start Over', color: '#58666b', press: () => this.load() });
  }
  setStep(i: number) {
    this.step = i;
    this.amt = i === 0 ? [4, 4] : [1, 1];
    this.dials.forEach((d, k) => {
      d.control.label = REACTIONS[i].left[k].label;
      d.sync();
    });
    this.names.forEach((n) => this.deck.remove(n));
    this.names = REACTIONS[i].left.map((l, k) => {
      const n = decal(l.label, 0.021);
      n.position.set(-0.62 + k * 0.36, 0.0015, 0.0945);
      this.deck.add(n);
      return n;
    });
    this.load();
  }
  private setAmt(i: number, v: number) {
    if (v === this.amt[i] && this.phase === 'load') return;
    this.amt[i] = v;
    this.load();
  }
  private spawn(f: string, at?: THREE.Vector3): Floater {
    const o = molecule(f, 0.03);
    const p = at ?? V((Math.random() - 0.5) * 2 * this.box.x * 0.72, (Math.random() - 0.5) * 2 * this.box.y, (Math.random() - 0.5) * 2 * this.box.z);
    o.position.copy(p);
    o.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    this.cage.add(o);
    const q: Floater = { f, o, v: V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.3), w: V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2) };
    this.flo.push(q);
    return q;
  }
  private load() {
    this.phase = 'load';
    this.queue = [];
    this.flo.forEach((q) => this.cage.remove(q.o));
    this.flo = [];
    REACTIONS[this.step].left.forEach((l, i) => {
      for (let n = 0; n < this.amt[i]; n++) this.spawn(l.f);
    });
    this.paint();
  }
  private spark() {
    if (this.phase !== 'load') this.load();
    const r = REACTIONS[this.step];
    const out = react(r, this.amt);
    if (!out.rounds) {
      this.host.sfx('zap');
      return this.host.say(this.amt.some((a) => !a) ? 'One of the gases is missing, so nothing happens.' : 'There is not enough of one gas for even one round.');
    }
    const pool = [...this.flo];
    for (let k = 0; k < out.rounds; k++) {
      const take: Floater[] = [];
      for (const l of r.left)
        for (let n = 0; n < l.n; n++) take.push(pool.splice(pool.findIndex((q) => q.f === l.f), 1)[0]);
      this.queue.push({ t: 0.2 + k * 0.45, at: V((Math.random() - 0.5) * 0.24, (Math.random() - 0.5) * 0.26, (Math.random() - 0.5) * 0.16), take, fired: false });
    }
    this.phase = 'run';
    this.t = 0;
    this.host.sfx('zap');
    this.paint();
  }
  update(dt: number) {
    const m = this.flash.material;
    m.emissiveIntensity *= Math.exp(-dt * 7);
    this.flash.visible = m.emissiveIntensity > 0.05;
    if (this.phase === 'run') {
      this.t += dt;
      for (const q of this.queue) {
        if (q.fired) continue;
        if (this.t > q.t) q.take.forEach((f) => (f.to = q.at));
        if (this.t > q.t + 0.5) {
          q.fired = true;
          q.take.forEach((f) => ((f.dead = true), this.cage.remove(f.o)));
          this.flo = this.flo.filter((f) => !f.dead);
          for (const p of REACTIONS[this.step].right)
            for (let n = 0; n < p.n; n++) {
              const f = this.spawn(p.f, q.at.clone().add(V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.05)));
              f.v.copy(f.o.position).sub(q.at).multiplyScalar(26);
            }
          this.flash.position.copy(q.at);
          m.emissiveIntensity = 14;
          this.host.sfx('soft');
          this.paint();
        }
      }
      if (this.queue.every((q) => q.fired) && this.t > this.queue[this.queue.length - 1].t + 1.3) {
        this.phase = 'done';
        this.queue = [];
        const r = REACTIONS[this.step];
        const out = react(r, this.amt);
        const left = r.left.map((l, i) => (out.left[i] ? `${out.left[i]} ${l.label.toLowerCase()}` : '')).filter(Boolean);
        this.host.say(`Made ${r.right.map((p, i) => `${out.made[i]} ${p.label.toLowerCase()}`).join(' and ')}. ${left.length ? `Left over: ${left.join(' and ')}.` : 'Nothing is left over.'}`);
        if (REACTION_GOALS[this.step](this.amt, out)) this.solve();
        this.paint();
      }
    }
    const d = V();
    for (const q of this.flo) {
      if (q.to) {
        d.subVectors(q.to, q.o.position);
        q.o.position.addScaledVector(d, Math.min(1, dt * 7));
        continue;
      }
      if (this.host.reduceMotion) q.v.multiplyScalar(0.97);
      const sp = q.v.length();
      if (sp > 0.4) q.v.multiplyScalar(Math.exp(-dt * 3));
      else if (sp < 0.1 && !this.host.reduceMotion) q.v.multiplyScalar(1 + dt);
      q.o.position.addScaledVector(q.v, dt);
      const p = q.o.position;
      const rr = Math.hypot(p.x, p.z);
      if (rr > 0.265) {
        const nx = p.x / rr;
        const nz = p.z / rr;
        const vn = q.v.x * nx + q.v.z * nz;
        if (vn > 0) ((q.v.x -= 2 * vn * nx), (q.v.z -= 2 * vn * nz));
      }
      if (Math.abs(p.y) > this.box.y) {
        p.y = clamp(p.y, -this.box.y, this.box.y);
        q.v.y = -Math.sign(p.y) * Math.abs(q.v.y);
      }
      q.o.rotation.x += q.w.x * dt;
      q.o.rotation.y += q.w.y * dt;
    }
  }
  private paint() {
    const r = REACTIONS[this.step];
    const count = (f: string) => this.flo.filter((q) => q.f === f).length;
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(38);
      g.fillStyle = UI.mute;
      g.fillText('In the jar now', 50, 68);
      let y = 136;
      for (const s of [...r.left, ...r.right]) {
        const n = count(s.f);
        let x = 50;
        for (const [el, c] of Object.entries(FORMULA[s.f]))
          for (let i = 0; i < c!; i++) {
            g.fillStyle = COLORS[el as El];
            g.strokeStyle = '#7f8f90';
            g.lineWidth = 3;
            g.beginPath();
            g.arc(x + 18, y - 14, 18, 0, 7);
            g.fill();
            g.stroke();
            x += 32;
          }
        g.font = font(46);
        g.fillStyle = n ? UI.text : UI.mute;
        g.fillText(s.label, 240, y);
        g.textAlign = 'right';
        g.fillText(String(n), w - 60, y);
        g.textAlign = 'left';
        y += 78;
      }
      g.fillStyle = UI.grid;
      g.fillRect(50, y - 26, w - 100, 3);
      y += 44;
      g.font = font(38);
      g.fillStyle = UI.mute;
      g.fillText('Atoms, counted one by one', 50, y);
      y += 74;
      const els = [...new Set([...r.left].flatMap((l) => Object.keys(FORMULA[l.f])))] as El[];
      els.forEach((e, i) => {
        const total = this.flo.reduce((n, q) => n + (FORMULA[q.f][e] ?? 0), 0);
        const x = 50 + i * 330;
        g.fillStyle = COLORS[e];
        g.beginPath();
        g.arc(x + 24, y - 16, 24, 0, 7);
        g.fill();
        g.stroke();
        g.font = font(56);
        g.fillStyle = UI.text;
        g.fillText(`${e}  ${total}`, x + 66, y + 4);
      });
    });
  }
}

// ------------------------------------------------------------------ atom terminal

/** Three dials and an old terminal. The full Ariadne Console opens from here. */
export class Ariadne extends Station {
  private n = [1, 0, 1];
  private atom = new THREE.Group();
  private nuc = new THREE.Group();
  private els: { m: THREE.Mesh; r: number; a: number; tilt: number }[] = [];
  private screen = new Screen(0.33, 0.25, 660, 500, 1.3, false);
  private won = false;
  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0.02, 1.52, 1.08], look: [0.06, 1.12, -0.4] };
    this.fit = [[-0.4, 1.45, 0.1], [0.75, 1.4, -0.1]];
    this.atom.position.set(0.6, TOP + 0.27, -0.12);
    this.root.add(this.atom);
    this.atom.add(this.nuc);
    this.root.add(rod(0.2, 0.03, std('#24272a', 0.4, 0.7), 0.6, TOP + 0.015, -0.12, 0.2, 64));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.255, 48, 32), glass(0.07));
    dome.renderOrder = 6;
    this.atom.add(dome);
    this.screen.mesh.position.set(-0.062, TOP + 0.262, 0.2);
    this.root.add(this.screen.mesh);
    const kinds = [['Red Parts', '#d2382c'], ['Gray Parts', '#9aa0a3'], ['Blue Parts', '#3f8fe0']];
    kinds.forEach(([label], i) =>
      this.knob(-0.46 + i * 0.34, { id: `part${i}`, label, text: label, min: 0, max: 10, step: 1, get: () => this.n[i], set: (v) => this.setN(i, v) }),
    );
    this.button(0.62, { id: 'check', label: 'Check', text: 'Check', press: () => this.check() });
  }
  setStep(i: number) {
    this.step = i;
    this.won = false;
    if (i === 0) this.n = [1, 0, 1];
    this.build();
  }
  private setN(i: number, v: number) {
    if (v === this.n[i]) return;
    this.n[i] = v;
    this.build();
  }
  private check() {
    const [p, n, e] = this.n;
    if (this.step === 0) {
      if (p === 8) this.win();
      else this.host.say(p ? `The screen says ${ELEMENTS[p]}.` : 'With no red parts, there is no element at all.');
    } else if (p !== 6) this.host.say(`This is ${p ? ELEMENTS[p].toLowerCase() : 'nothing'}, not carbon.`);
    else if (p + n !== 14) this.host.say(`The mass is ${p + n}, not 14.`);
    else if (e !== p) this.host.say(`It carries a charge of ${p - e > 0 ? '+' : '−'}${Math.abs(p - e)}.`);
    else this.win();
  }
  private win() {
    if (this.won) return;
    this.won = true;
    this.solve();
  }
  private build() {
    const [p, n, e] = this.n;
    this.nuc.clear();
    const red = plastic('#d2382c');
    const gray = plastic('#9aa0a3');
    const tot = p + n;
    const R = 0.021;
    for (let i = 0; i < tot; i++) {
      // spread points through a small ball so the parts pack together
      const u = (i + 0.5) / tot;
      const r = tot === 1 ? 0 : R * 0.98 * Math.cbrt(tot) * Math.cbrt(u) * 0.98;
      const th = Math.acos(1 - 2 * ((i * 0.618034) % 1));
      const f = i * 2.39996;
      // alternate kinds as long as both last
      const isP = Math.floor(((i + 1) * p) / tot) > Math.floor((i * p) / tot);
      this.nuc.add(ball(R, isP ? red : gray, r * Math.sin(th) * Math.cos(f), r * Math.cos(th), r * Math.sin(th) * Math.sin(f), 24));
    }
    this.els.forEach((q) => this.atom.remove(q.m));
    const blue = glow('#4aa3ff', 2.6);
    this.els = Array.from({ length: e }, (_, i) => {
      const inner = i < 2;
      const m = ball(0.0105, blue, 0, 0, 0, 16);
      m.castShadow = false;
      this.atom.add(m);
      return { m, r: inner ? 0.12 : 0.215, a: inner ? i * Math.PI : ((i - 2) / Math.max(1, e - 2)) * Math.PI * 2, tilt: inner ? 0.5 : (i % 4) * 0.8 };
    });
    this.screen.paint((g, w, h) => {
      g.fillStyle = '#04130a';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#7dffa0';
      g.font = '30px ui-monospace, Menlo, Consolas, monospace';
      g.fillText('ARIADNE // SAMPLE', 36, 60);
      g.font = '66px ui-monospace, Menlo, Consolas, monospace';
      g.fillText(p ? ELEMENTS[p].toUpperCase() : '— NONE —', 36, 170);
      g.font = '36px ui-monospace, Menlo, Consolas, monospace';
      const q = p - e;
      g.fillText(`SYMBOL  ${p ? SYMBOLS[p] : '-'}`, 36, 250);
      g.fillText(`MASS    ${p + n}`, 36, 304);
      g.fillText(`CHARGE  ${q > 0 ? '+' : q < 0 ? '−' : ''}${Math.abs(q)}`, 36, 358);
      g.fillStyle = '#2f8a4d';
      g.font = '26px ui-monospace, Menlo, Consolas, monospace';
      g.fillText('not to scale: a real atom is about', 36, 424);
      g.fillText('20,000 times wider than its center', 36, 458);
    });
  }
  update(dt: number, t: number) {
    void dt;
    const k = this.host.reduceMotion ? 0 : t;
    this.nuc.rotation.y = k * 0.3;
    for (const q of this.els) {
      const a = q.a + k * (q.r < 0.15 ? 1.3 : 0.7);
      q.m.position.set(q.r * Math.cos(a), q.r * Math.sin(a) * Math.sin(q.tilt), q.r * Math.sin(a) * Math.cos(q.tilt));
    }
  }
}
