import { CircuitState, WIRE_LENGTH, createCircuitState, getBulbBrightness, isLoopClosed, stepSimulation } from '../../circuits/physics';
import { glass, glow, std } from '../engine/materials';
import { Station, StationHost, StationSpec, TOP } from '../engine/Station';
import { Screen, decal, font, mesh, onPlane, roundedBox } from '../engine/widgets';
import { BEAMS, BEAM_GOAL, LIGHT_BOUND, LIGHT_PUZZLES, Optic, TUBE, beamAt, beamHeight, opticEdges, traceLight } from '../sims';
import { D2R, THREE, Trail, UI, V, ball, circlePts, clear, rod, span } from './parts';

// ------------------------------------------------------------------ laser table

const LZ = -0.2;
const LY = TOP + 0.085;

/** Mirrors and glass you turn by hand; every ray is traced with Snell's law. */
export class Lightbender extends Station {
  private optics: Optic[] = [];
  private nodes: THREE.Group[] = [];
  private table = new THREE.Group();
  private beams: THREE.InstancedMesh[] = [];
  private lamps: { m: THREE.MeshStandardMaterial; want: number; color: string }[] = [];
  private laser: THREE.Group;
  private knobs: { group: THREE.Group; sync: () => void }[] = [];
  private held = 0;
  private solved = false;
  private dirty = true;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 2.3, 1.35], look: [0, 0.86, -0.12] };
    this.fit = [[-1.37, 0.94, -0.75], [1.37, 0.94, -0.75], [-1.37, 0.94, 0.5], [1.37, 0.94, 0.5]];
    this.table.position.set(0, 0, LZ);
    this.root.add(this.table);
    const bench = mesh(roundedBox(2.74, 0.016, 1.42, 0.006), std('#17191b', 0.55, 0.4), 0, TOP + 0.008, 0);
    this.table.add(bench);
    // threaded holes of an optics bench
    const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0045, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#030303' }), 27 * 14);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 27; i++) for (let j = 0; j < 14; j++) holes.setMatrixAt(i * 14 + j, m4.makeTranslation((i - 13) * 0.1, TOP + 0.0165, (j - 6.5) * 0.1));
    this.table.add(holes);
    this.laser = new THREE.Group();
    this.laser.add(mesh(roundedBox(0.2, 0.062, 0.062, 0.006), std('#2c3034', 0.35, 0.8), -0.1, 0, 0), rod(0.012, 0.02, std('#b9bcbd', 0.25, 0.95), 0.004, 0, 0));
    this.laser.children[1].rotation.z = Math.PI / 2;
    this.laser.add(mesh(roundedBox(0.09, 0.05, 0.05, 0.004), std('#17191b', 0.5, 0.5), -0.1, -0.045, 0));
    this.table.add(this.laser);
    for (let i = 0; i < 3; i++) {
      const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), glow('#ff3b20', 9), 26);
      im.frustumCulled = false;
      im.count = 0;
      this.table.add(im);
      this.beams.push(im);
    }
    this.button(1.18, { id: 'reset', label: 'Start over', text: 'Start Over', color: '#b5532d', press: () => this.setStep(this.step) });
  }
  setStep(i: number) {
    this.step = i;
    this.solved = false;
    this.held = 0;
    const p = LIGHT_PUZZLES[i];
    this.optics = p.optics.map((o) => ({ ...o }));
    this.nodes.forEach((n) => this.table.remove(n));
    this.knobs.forEach((k) => this.deck.remove(k.group));
    this.controls = this.controls.filter((c) => c.id === 'reset');
    this.knobs = [];
    this.lamps = [];
    const steel = std('#8d9396', 0.3, 0.95);
    const black = std('#1c1f21', 0.5, 0.5);
    this.nodes = this.optics.map((o, k) => {
      const g = new THREE.Group();
      g.position.set(o.x, 0, -o.y);
      const ci = p.want.indexOf(k);
      if (o.kind === 'mirror') {
        g.add(rod(0.05, 0.012, steel, 0, TOP + 0.022, 0), rod(0.009, 0.04, steel, 0, TOP + 0.045, 0));
        const mir = std('#f4f8fa', 0.02, 1);
        g.add(mesh(roundedBox(o.size!, 0.085, 0.008, 0.001), mir, 0, LY + 0.004, 0), mesh(roundedBox(o.size! + 0.012, 0.01, 0.018, 0.003), black, 0, TOP + 0.034, 0));
      } else if (o.kind === 'wall') g.add(mesh(roundedBox(o.size!, 0.14, 0.02, 0.003), std('#6d2f22', 0.8), 0, TOP + 0.086, 0));
      else if (o.kind === 'glass') {
        const sh = new THREE.Shape(o.poly!.map(([x, y]) => new THREE.Vector2(x, y)));
        const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 });
        geo.rotateX(-Math.PI / 2);
        const gm = new THREE.MeshPhysicalMaterial({ color: '#cfe9ec', roughness: 0.02, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
        const b = mesh(geo, gm, 0, TOP + 0.05, 0);
        b.renderOrder = 5;
        g.add(rod(0.09, 0.03, black, 0, TOP + 0.031, 0), b);
        const eg = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: '#bfe6ee', transparent: true, opacity: 0.55 }));
        eg.position.copy(b.position);
        g.add(eg);
      } else {
        const c = p.colors[Math.max(0, ci)].hex;
        const lm = glow(c, 0.12);
        g.add(rod(o.size!, 0.1, black, 0, TOP + 0.066, 0), rod(o.size! * 0.8, 0.012, lm, 0, TOP + 0.122, 0));
        const cap = mesh(new THREE.TorusGeometry(o.size!, 0.003, 10, 40), glow(c, 1.2), 0, TOP + 0.118, 0);
        cap.rotation.x = Math.PI / 2;
        g.add(cap);
        const lb = decal(p.colors.length > 1 ? ['Red', 'Green', 'Blue'][ci] : 'Sensor', 0.05, '#dfe5e2');
        lb.position.set(o.size! + 0.085, TOP + 0.018, 0);
        g.add(lb);
        this.lamps.push({ m: lm, want: ci, color: c });
      }
      this.table.add(g);
      return g;
    });
    p.turn.forEach((k, n) => {
      const o = this.optics[k];
      const label = o.kind === 'mirror' ? `Mirror ${n + 1}` : 'Glass';
      const step = i === 2 ? 0.5 : 1;
      const span360 = o.kind === 'mirror' ? 180 : i === 2 ? 120 : 180;
      const kn = this.knob(p.turn.length > 1 ? -0.55 + n * 0.6 : -0.1, { id: `turn${n}`, label, text: `Turn ${label}`, min: 0, max: span360, step, wrap: true, r: 0.055, get: () => ((o.rot % span360) + span360) % span360, set: (v) => ((o.rot = v), (this.dirty = true)), fmt: (v) => `${v.toFixed(i === 2 ? 1 : 0)}°` });
      this.knobs.push(kn);
      if (o.kind === 'mirror') {
        const lb = decal(String(n + 1), 0.055, '#dfe5e2');
        lb.position.set(o.x + 0.13, TOP + 0.018, -o.y + 0.13);
        this.nodes.push(lb as unknown as THREE.Group);
        this.table.add(lb);
      }
      // turn it directly on the table too
      let a0 = 0;
      let acc = 0;
      const ang = (q: THREE.Vector3) => Math.atan2(-(q.z + o.y), q.x - o.x) / D2R;
      const tmp = V();
      this.controls.push({
        id: `grab${n}`,
        label: '',
        hidden: true,
        hits: [this.nodes[k]],
        cursor: 'grab',
        down: (q) => {
          const w = onPlane(q, this.table, LY, tmp);
          if (w) a0 = ang(w);
          acc = o.rot;
        },
        drag: (q) => {
          const w = onPlane(q, this.table, LY, tmp);
          if (!w || Math.hypot(w.x - o.x, w.z + o.y) < 0.03) return;
          let d = ang(w) - a0;
          d = ((((d + 180) % 360) + 360) % 360) - 180;
          a0 += d;
          acc += d;
          const v = Math.round((((acc % span360) + span360) % span360) / step) * step;
          if (v !== o.rot) {
            o.rot = v;
            this.dirty = true;
            kn.sync();
            this.host.sfx('tick');
            this.host.touch();
          }
        },
      });
    });
    this.laser.position.set(p.src.x, LY, -p.src.y);
    this.laser.rotation.y = Math.atan2(p.src.dy, p.src.dx);
    this.dirty = true;
    this.host.touch();
  }
  private ok = false;
  update(dt: number) {
    if (this.dirty) {
      this.dirty = false;
      const p = LIGHT_PUZZLES[this.step];
      const paths = p.colors.map((c) => traceLight(p.src, c.nm, this.optics, LIGHT_BOUND));
      this.ok = paths.every((q, i) => q.hit === p.want[i]);
      this.optics.forEach((o, i) => o.kind !== 'target' && (this.nodes[i].rotation.y = o.rot * D2R));
      const o = new THREE.Object3D();
      this.beams.forEach((b, i) => {
        const q = paths[i];
        b.count = q ? q.pts.length - 1 : 0;
        if (!q) return;
        (b.material as THREE.MeshStandardMaterial).emissive.set(p.colors[i].hex);
        for (let k = 0; k < b.count; k++) {
          o.scale.set(0.0028, 1, 0.0028);
          span(o, V(q.pts[k][0], LY + i * 0.0008, -q.pts[k][1]), V(q.pts[k + 1][0], LY + i * 0.0008, -q.pts[k + 1][1]));
          o.updateMatrix();
          b.setMatrixAt(k, o.matrix);
        }
        b.instanceMatrix.needsUpdate = true;
      });
      this.lamps.forEach((l) => (l.m.emissiveIntensity = paths[l.want].hit === p.want[l.want] ? 7 : 0.12));
      this.held = 0;
    }
    if (this.ok && !this.solved) {
      this.held += dt;
      if (this.held > 0.6) {
        this.solved = true;
        this.solve();
      }
    }
  }
  /** for the walk-through test */
  edges() {
    return this.optics.flatMap(opticEdges);
  }
}

// ------------------------------------------------------------------ circuit board

/** corners of the loop on the table, starting at the battery's plus side, x/z in metres */
const LOOP: [number, number][] = [[-0.98, 0.1], [-0.98, -0.42], [0.98, -0.42], [0.98, 0.18], [-0.98, 0.18], [-0.98, 0.1]];
const SEG = LOOP.slice(1).map((p, i) => Math.hypot(p[0] - LOOP[i][0], p[1] - LOOP[i][1]));
const LEN = SEG.reduce((a, b) => a + b, 0);
function onLoop(u: number): [number, number] {
  let s = (((u % 1) + 1) % 1) * LEN;
  for (let i = 0; i < SEG.length; i++) {
    if (s <= SEG[i]) {
      const k = s / SEG[i];
      return [LOOP[i][0] + (LOOP[i + 1][0] - LOOP[i][0]) * k, LOOP[i][1] + (LOOP[i + 1][1] - LOOP[i][1]) * k];
    }
    s -= SEG[i];
  }
  return LOOP[0];
}
const uAt = (x: number, back: boolean) => (back ? 0.52 + (x + 0.98) : 0.52 + 1.96 + 0.6 + (0.98 - x)) / LEN;
const WY = TOP + 0.05;

/** A loop of clear tube full of beads, driven by the Circuit Loop engine. */
export class Circuits extends Station {
  private s: CircuitState = createCircuitState();
  private beads: THREE.InstancedMesh;
  private blades: THREE.Group[] = [];
  private bulbs: { fil: THREE.MeshStandardMaterial; halo: THREE.Sprite; group: THREE.Group }[] = [];
  private strip: THREE.Group;
  private meters: Screen[] = [];
  private screen = new Screen(1.24, 0.62, 1240, 620, 1.05);
  private bright = 0;
  private read = false;
  private tried = new Set<string>();
  private closedFor = 0;
  private done = false;
  private tube: THREE.Group;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 1.95, 1.12], look: [0, 1.06, -0.4] };
    this.fit = [[-1.2, 0.93, 0.28], [1.2, 0.93, 0.28], [-1.2, 0.93, -0.5], [1.2, 0.93, -0.5]];
    const g = this.root;
    g.add(mesh(roundedBox(2.4, 0.02, 0.8, 0.008), std('#e6e0d0', 0.6), 0, TOP + 0.01, -0.12));
    this.tube = new THREE.Group();
    g.add(this.tube);
    const cu = std('#c77b45', 0.32, 0.95);
    this.beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0125, 16, 12), glow('#ffcf5a', 1.6), 80);
    this.beads.frustumCulled = false;
    g.add(this.beads);
    // battery
    const bat = new THREE.Group();
    bat.position.set(-0.98, WY + 0.02, -0.16);
    const cell = rod(0.052, 0.24, std('#20262a', 0.35, 0.3));
    const top = rod(0.0525, 0.06, std('#d08a2e', 0.3, 0.6), 0, 0.092, 0);
    const nub = rod(0.017, 0.018, std('#d9dcdd', 0.25, 0.95), 0, 0.129, 0);
    bat.add(cell, top, nub);
    bat.rotation.x = -Math.PI / 2;
    g.add(bat);
    // switches: A before the bulb, B after it
    for (const [i, x, z, u] of [[0, -0.55, -0.42, 0], [1, 0.5, 0.18, 0]] as const) {
      void u;
      const sw = new THREE.Group();
      sw.position.set(x, WY, z);
      sw.add(mesh(roundedBox(0.2, 0.022, 0.07, 0.004), std('#2a2523', 0.55), 0, -0.018, 0));
      for (const q of [-0.075, 0.075]) sw.add(mesh(roundedBox(0.016, 0.04, 0.03, 0.002), cu, q, 0.008, 0));
      const bl = new THREE.Group();
      bl.position.set(-0.075, 0.018, 0);
      bl.add(mesh(roundedBox(0.16, 0.007, 0.022, 0.002), cu, 0.08, 0, 0), rod(0.009, 0.05, std('#8a2f22', 0.4), 0.185, 0, 0));
      bl.children[1].rotation.z = Math.PI / 2;
      sw.add(bl);
      this.blades.push(bl);
      g.add(sw);
      const l = decal(i ? 'Switch 2' : 'Switch 1', 0.036, '#1d2224');
      l.position.set(x, TOP + 0.0215, z + 0.06);
      g.add(l);
      const hit = mesh(new THREE.BoxGeometry(0.3, 0.16, 0.12), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0.03, 0.05, 0);
      hit.castShadow = hit.receiveShadow = false;
      sw.add(hit);
      this.controls.push({
        id: `sw${i + 1}`,
        label: `Switch ${i + 1}`,
        hits: [hit],
        press: () => this.toggle(i ? 'switchB' : 'switchA'),
        value: () => ((i ? this.s.switchB : this.s.switchA) ? 'closed' : 'open'),
      });
    }
    // bulbs
    for (const x of [0.12, 0.62]) {
      const b = new THREE.Group();
      b.position.set(x, WY, -0.42);
      const brass = std('#c49a4a', 0.3, 0.95);
      b.add(rod(0.05, 0.03, std('#1f2224', 0.5), 0, -0.01, 0), rod(0.024, 0.045, brass, 0, 0.03, 0));
      const env = new THREE.Mesh(new THREE.LatheGeometry([[0.02, 0], [0.022, 0.02], [0.036, 0.045], [0.05, 0.075], [0.052, 0.1], [0.042, 0.13], [0.022, 0.148], [0, 0.152]].map(([a, y]) => new THREE.Vector2(a, y)), 48), glass(0.13));
      env.position.y = 0.05;
      env.renderOrder = 6;
      const fil = glow('#ffb45c', 0);
      const path = new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => V(-0.024 + (i / 59) * 0.048, 0.135 + 0.0045 * Math.sin(i * 1.3), 0.0045 * Math.cos(i * 1.3))));
      const f = mesh(new THREE.TubeGeometry(path, 160, 0.0011, 6), fil);
      f.castShadow = false;
      for (const q of [-0.024, 0.024]) b.add(rod(0.0012, 0.09, std('#888', 0.4, 0.9), q, 0.09, 0));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: '#ffc07a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.position.y = 0.135;
      halo.scale.setScalar(0.62);
      b.add(env, f, halo);
      g.add(b);
      this.bulbs.push({ fil, halo, group: b });
    }
    // copper strip that bridges the gap in step 3
    this.strip = new THREE.Group();
    this.strip.add(mesh(roundedBox(0.25, 0.01, 0.03, 0.003), cu, 0, 0, 0), rod(0.012, 0.03, std('#1f2224', 0.5), 0, 0.02, 0));
    g.add(this.strip);
    const sh = mesh(new THREE.BoxGeometry(0.3, 0.12, 0.12), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    sh.castShadow = sh.receiveShadow = false;
    this.strip.add(sh);
    this.controls.push({ id: 'strip', label: 'Copper strip', hits: [sh], enabled: () => this.step === 2, press: () => this.toggle('jumperConnected'), value: () => (this.s.jumperConnected ? 'in the gap' : 'beside the gap') });
    // meters
    for (const x of [-0.24, 0.86]) {
      const m = new Screen(0.17, 0.1, 340, 200, 1.1);
      m.mesh.position.set(x, WY + 0.1, -0.47);
      m.mesh.rotation.x = -0.3;
      g.add(m.mesh, rod(0.006, 0.06, std('#24272a', 0.4, 0.7), x, WY + 0.02, -0.48));
      this.meters.push(m);
    }
    this.screen.mesh.position.set(0.42, 1.98, -0.53);
    g.add(this.screen.mesh);
    this.button(-0.35, { id: 'read', label: 'Read meters', text: 'Read Meters', color: '#3f8fd0', enabled: () => this.step === 1, press: () => this.readMeters() });
    this.button(0.35, { id: 'open', label: 'Open all switches', text: 'Open All', color: '#58666b', press: () => ((this.s = { ...this.s, switchA: false, switchB: false }), this.changed()) });
  }
  setStep(i: number) {
    this.step = i;
    this.s = { ...createCircuitState(), stage: i === 0 ? 2 : i === 1 ? 3 : 4, switchA: false, switchB: false, hasBulb2: i === 2 };
    this.read = false;
    this.done = false;
    this.tried.clear();
    this.closedFor = 0;
    this.bulbs[1].group.visible = i === 2;
    this.strip.visible = i === 2;
    this.meters.forEach((m) => (m.mesh.visible = i === 1));
    this.layTube();
    this.changed();
  }
  private layTube() {
    this.tube.clear();
    const gl = glass(0.16);
    const cu = std('#c77b45', 0.35, 0.9);
    const gaps: [number, number, number][] = [[-0.55, -0.42, 0.075], [0.5, 0.18, 0.075]];
    if (this.step === 2) gaps.push([-0.35, 0.18, 0.1]);
    const line = (a: [number, number], b: [number, number]) => {
      const t = rod(0.018, 1, gl, 0, 0, 0, 0.018, 20);
      const w = rod(0.0035, 1, cu, 0, 0, 0, 0.0035, 10);
      t.castShadow = false;
      t.renderOrder = 4;
      span(t, V(a[0], WY, a[1]), V(b[0], WY, b[1]));
      span(w, V(a[0], WY - 0.012, a[1]), V(b[0], WY - 0.012, b[1]));
      this.tube.add(t, w);
    };
    for (let i = 0; i < LOOP.length - 1; i++) {
      const [a, b] = [LOOP[i], LOOP[i + 1]];
      if (a[1] !== b[1]) {
        line(a, b);
        continue;
      }
      const s = Math.sign(b[0] - a[0]);
      const cuts = gaps.filter((q) => q[1] === a[1]).sort((p, q) => s * (p[0] - q[0]));
      let x = a[0];
      for (const c of cuts) {
        line([x, a[1]], [c[0] - s * c[2], a[1]]);
        x = c[0] + s * c[2];
      }
      line([x, a[1]], b);
    }
    for (const p of LOOP.slice(1, 5)) this.tube.add(ball(0.0185, gl, p[0], WY, p[1], 20));
  }
  private toggle(k: 'switchA' | 'switchB' | 'jumperConnected') {
    this.s = { ...this.s, [k]: !this.s[k] };
    this.host.sfx('thud');
    this.changed();
  }
  private changed() {
    const s = this.s;
    const on = isLoopClosed(s);
    if (this.step === 0) {
      if (s.switchA !== s.switchB) this.tried.add(s.switchA ? 'A' : 'B');
      if (s.switchA !== s.switchB) this.host.say(`Only switch ${s.switchA ? 1 : 2} is closed. The beads jiggle, but they go nowhere.`);
    }
    if (!on) this.closedFor = 0;
    this.paint();
    this.host.touch();
  }
  private readMeters() {
    if (!isLoopClosed(this.s)) return this.host.say('Both meters say 0. Nothing is moving yet.');
    this.read = true;
    this.host.say(`First meter: ${this.s.meter1Rate} beads per second. Second meter: ${this.s.meter2Rate}.`);
    this.paint();
    if (!this.done) {
      this.done = true;
      this.solve();
    }
  }
  private tmp = new THREE.Object3D();
  private paintT = 0;
  update(dt: number) {
    this.s = stepSimulation(this.s, dt);
    const on = isLoopClosed(this.s);
    this.s.charges.forEach((c, i) => {
      const u = c.pos / WIRE_LENGTH;
      const [x, z] = onLoop(u);
      this.tmp.position.set(x, WY, z);
      // beads inside the battery, a switch or the gap are hidden by the part itself
      const inBat = x === -0.98 && z > -0.29 && z < -0.03;
      const gap = (Math.abs(x + 0.55) < 0.085 && z < -0.4) || (Math.abs(x - 0.5) < 0.085 && z > 0.17) || (this.step === 2 && Math.abs(x + 0.35) < 0.105 && z > 0.17);
      this.tmp.scale.setScalar(inBat || (gap && !on) ? 0.001 : gap ? 0.7 : 1);
      this.tmp.updateMatrix();
      this.beads.setMatrixAt(i, this.tmp.matrix);
    });
    this.beads.instanceMatrix.needsUpdate = true;
    const k = 1 - Math.exp(-dt * 14);
    [this.s.switchA, this.s.switchB].forEach((c, i) => (this.blades[i].rotation.z += ((c ? 0 : 0.95) - this.blades[i].rotation.z) * k));
    const sx = -0.35;
    this.strip.position.lerp(this.s.jumperConnected ? V(sx, WY + 0.006, 0.18) : V(sx, TOP + 0.03, 0.02), k);
    const b = getBulbBrightness(this.s);
    this.bright += (b - this.bright) * (1 - Math.exp(-dt * 9));
    // the engine's dimmer bulb gets half the flow; light falls off faster than flow
    const L = Math.pow(this.bright, 2.4);
    for (const q of this.bulbs) {
      q.fil.emissiveIntensity = L * 60;
      q.fil.emissive.set('#ff8a30').lerp(new THREE.Color('#ffd9a0'), this.bright);
      q.halo.material.opacity = L * 0.55;
    }
    if (on) this.closedFor += dt;
    this.paintT += dt;
    if (on && this.paintT > 0.25 && this.step === 1) {
      this.paintT = 0;
      this.paint();
    }
    if (on && this.closedFor > 0.9 && !this.done && this.step !== 1) {
      if (this.step === 0 && !this.tried.size) {
        // switches were closed so fast that neither was seen alone; still fine
      }
      this.done = true;
      this.solve();
    }
  }
  private paint() {
    const s = this.s;
    const on = isLoopClosed(s);
    this.meters.forEach((m, i) =>
      m.paint((g, w, h) => {
        clear(g, w, h);
        g.fillStyle = UI.mute;
        g.font = font(38);
        g.fillText(i ? 'after bulb' : 'before bulb', 20, 48);
        g.fillStyle = UI.green;
        g.font = font(110);
        g.fillText(String(i ? s.meter2Rate : s.meter1Rate), 20, 158);
      }),
    );
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.lineWidth = 9;
      g.strokeStyle = on ? UI.amber : '#55696c';
      const x0 = 110;
      const x1 = w - 110;
      const y0 = 150;
      const y1 = 430;
      const seg = (a: number, b: number, c: number, d: number) => {
        g.beginPath();
        g.moveTo(a, b);
        g.lineTo(c, d);
        g.stroke();
      };
      const sw = (x: number, y: number, closed: boolean, name: string) => {
        g.save();
        g.strokeStyle = closed ? UI.green : UI.red;
        seg(x - 50, y, x + 50, closed ? y : y - 54);
        g.fillStyle = UI.text;
        g.font = font(28);
        g.textAlign = 'center';
        g.fillText(`${name}: ${closed ? 'closed' : 'open'}`, x, y + 48);
        g.restore();
      };
      seg(x0, y0, 280, y0);
      seg(380, y0, x1, y0);
      seg(x1, y0, x1, y1);
      seg(x1, y1, 860, y1);
      if (this.step === 2) {
        seg(760, y1, 460, y1);
        seg(340, y1, x0, y1);
        if (s.jumperConnected) seg(340, y1, 460, y1);
        else {
          g.fillStyle = UI.red;
          g.font = font(28);
          g.fillText('gap', 378, y1 + 10);
        }
      } else seg(760, y1, x0, y1);
      seg(x0, y0, x0, 250);
      seg(x0, 330, x0, y1);
      seg(x0 - 40, 250, x0 + 40, 250);
      g.lineWidth = 18;
      seg(x0 - 20, 330, x0 + 20, 330);
      g.lineWidth = 9;
      sw(330, y0, s.switchA, 'Switch 1');
      sw(810, y1, s.switchB, 'Switch 2');
      for (const x of this.step === 2 ? [650, 900] : [650]) {
        g.beginPath();
        g.arc(x, y0, 46, 0, 7);
        g.fillStyle = on ? (this.step === 2 ? '#a3742c' : '#ffd98a') : UI.bg;
        g.fill();
        g.stroke();
        seg(x - 32, y0 - 32, x + 32, y0 + 32);
        seg(x + 32, y0 - 32, x - 32, y0 + 32);
      }
      g.fillStyle = UI.text;
      g.font = font(40);
      g.fillText(on ? `Beads moving: ${s.meter1Rate} per second everywhere` : 'Beads moving: 0 per second', 110, h - 46);
      if (this.step === 1 && !this.read) {
        g.fillStyle = UI.bg;
        g.fillRect(100, h - 100, w - 200, 80);
        g.fillStyle = UI.text;
        g.fillText('Look at the two meters on the board', 110, h - 46);
      }
    });
  }
}
let halo: THREE.CanvasTexture | null = null;
function haloTex() {
  if (halo) return halo;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,.9)');
  r.addColorStop(0.15, 'rgba(255,255,255,.35)');
  r.addColorStop(0.5, 'rgba(255,255,255,.07)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return (halo = new THREE.CanvasTexture(c));
}

// ------------------------------------------------------------------ vacuum tube

const TY = TOP + 0.34;
const TZ = -0.2;
const X0 = -0.62;
const GOAL_Y = BEAM_GOAL;

/** A beam between two charged plates. Heights come from beamHeight() in sims.ts. */
export class Deflector extends Station {
  private volts = 0;
  private beam = 0;
  private units = 1;
  private marks: (number | null)[] = [null, null, null];
  private path = new Trail('#7dffb8', 0.005);
  private spot: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private ring: THREE.Mesh;
  private ghost: { id: string; y: number }[] = [];
  private plates: THREE.MeshStandardMaterial[] = [];
  private screen = new Screen(1.2, 0.7, 1200, 700, 1.05);
  private held = 0;
  private won = false;
  private kUnits;
  private kV;
  private lamps: ((on: boolean) => void)[] = [];
  private signs: THREE.Group[] = [];

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0.02, 1.62, 1.2], look: [0.02, 1.26, -0.5] };
    this.fit = [[-0.98, 1.3, -0.1], [0.66, 1.55, -0.1]];
    const g = this.root;
    const steel = std('#9aa0a3', 0.28, 0.95);
    const dark = std('#1c1f21', 0.45, 0.6);
    // neck, bulb and screen of the tube
    const prof = [[0.055, -0.98], [0.055, -0.72], [0.15, -0.6], [0.17, -0.5], [0.17, 0.1], [0.24, 0.42], [0.27, 0.56], [0.27, 0.6]].map(([r, x]) => new THREE.Vector2(r, x));
    const env = new THREE.Mesh(new THREE.LatheGeometry(prof, 72), glass(0.075));
    env.rotation.z = -Math.PI / 2;
    env.position.set(0, TY, TZ);
    env.renderOrder = 6;
    g.add(env);
    const face = mesh(new THREE.CylinderGeometry(0.268, 0.268, 0.008, 72), new THREE.MeshStandardMaterial({ color: '#21332b', roughness: 0.75, transparent: true, opacity: 0.82, side: THREE.DoubleSide }), 0.6, TY, TZ);
    face.rotation.z = Math.PI / 2;
    g.add(face);
    for (const x of [-0.8, 0.32]) {
      g.add(mesh(roundedBox(0.05, x < 0 ? 0.27 : 0.12, 0.09, 0.008), dark, x, TOP + (x < 0 ? 0.135 : 0.06), TZ));
      const r = x < 0 ? 0.057 : 0.222;
      const band = mesh(new THREE.TorusGeometry(r, 0.009, 12, 64), dark, x, TY, TZ);
      band.rotation.y = Math.PI / 2;
      g.add(band);
    }
    const gun = rod(0.032, 0.16, steel, -0.86, TY, TZ);
    gun.rotation.z = Math.PI / 2;
    g.add(gun, ball(0.012, glow('#ff9a4a', 5), -0.775, TY, TZ, 16));
    for (const q of [1, -1]) {
      const m = std('#b9bec0', 0.25, 0.95, { emissive: '#000' });
      this.plates.push(m);
      g.add(mesh(roundedBox(TUBE.plateL, 0.008, 0.16, 0.002), m, X0 + 0.12 + TUBE.plateL / 2, TY + (q * TUBE.gap) / 2, TZ));
      const sg = new THREE.Group();
      for (const [i, tx] of ['+', '−'].entries()) {
        const d = decal(tx, 0.09, i ? '#7ab8ff' : '#ffb27a', { upright: true });
        d.userData.sign = i;
        sg.add(d);
      }
      sg.position.set(X0 + 0.12 + TUBE.plateL / 2, TY + q * 0.215, TZ + 0.06);
      g.add(sg);
      this.signs.push(sg);
    }
    this.spot = ball(0.011, glow('#a9ffd0', 12), 0.594, TY, TZ, 20) as typeof this.spot;
    this.spot.castShadow = false;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0028, 10, 40), glow('#ffc857', 3));
    this.ring.rotation.y = Math.PI / 2;
    this.ring.position.set(0.594, TY + GOAL_Y, TZ);
    g.add(this.path.line, this.spot, this.ring);
    this.screen.mesh.position.set(0.52, 2.12, -0.53);
    this.screen.mesh.scale.setScalar(0.86);
    g.add(this.screen.mesh);
    BEAMS.forEach((b, i) => {
      const bt = this.button(-1.02 + i * 0.16, { id: `beam${b.id}`, label: `Beam ${b.id}`, text: b.id, color: '#3f8fd0', r: 0.026, enabled: () => this.allowed(i), value: () => (this.beam === i ? 'on' : 'off'), press: () => this.fire(i) });
      this.lamps.push(bt.lamp);
    });
    this.kV = this.knob(-0.2, { id: 'volts', label: 'Plates', text: 'Plate Voltage', min: -120, max: 120, step: 4, r: 0.05, get: () => this.volts, set: (v) => ((this.volts = v), this.move()), fmt: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} V on top` });
    [0, 1, 2].forEach((i) =>
      this.button(0.16 + i * 0.17, { id: `sign${i}`, label: `Charge of ${BEAMS[i].id}`, text: `${BEAMS[i].id}: + 0 −`, color: '#d9a72e', r: 0.026, enabled: () => this.step === 1, value: () => (this.marks[i] === null ? 'not set' : this.marks[i]! > 0 ? '+' : this.marks[i]! < 0 ? '−' : '0'), press: () => ((this.marks[i] = this.marks[i] === null ? 1 : this.marks[i] === 1 ? 0 : this.marks[i] === 0 ? -1 : 1), this.paint()) }),
    );
    this.kUnits = this.knob(0.32, { id: 'units', label: 'Units of charge', text: 'Units of Charge', min: 1, max: 5, step: 1, get: () => this.units, set: (v) => ((this.units = v), this.paint()), enabled: () => this.step === 2 });
    this.button(0.86, { id: 'check', label: 'Check', text: 'Check', enabled: () => this.step > 0, press: () => this.check() });
  }
  private allowed(i: number) {
    return this.step === 0 ? i === 0 : this.step === 1 ? i < 3 : i >= 2;
  }
  setStep(i: number) {
    this.step = i;
    this.volts = 0;
    this.kV.sync();
    this.marks = [null, null, null];
    this.units = 1;
    this.kUnits.sync();
    this.ghost = [];
    this.won = false;
    this.held = 0;
    this.ring.visible = i === 0;
    // show only the deck parts this step uses
    for (const c of this.controls) {
      const p = c.hits[0]?.parent;
      const grp = p?.parent === this.deck ? p : p?.parent;
      if (!grp) continue;
      if (c.id.startsWith('sign')) grp.visible = i === 1;
      if (c.id === 'units') grp.visible = i === 2;
      if (c.id === 'check') grp.visible = i > 0;
      if (c.id.startsWith('beam')) grp.visible = this.allowed(BEAMS.findIndex((b) => `beam${b.id}` === c.id));
    }
    this.fire(i === 2 ? 2 : 0);
  }
  private fire(i: number) {
    this.beam = i;
    this.lamps.forEach((l, k) => l(k === i));
    this.move();
  }
  private y() {
    return beamHeight(BEAMS[this.beam].charge, this.volts);
  }
  private move() {
    const c = BEAMS[this.beam].charge;
    const pts: THREE.Vector3[] = [V(-0.775, TY, TZ)];
    const px = X0 + 0.12;
    let stop = false;
    for (let i = 0; i <= 40; i++) {
      const x = (i / 40) * (TUBE.plateL + TUBE.drift);
      const y = beamAt(c, this.volts, x);
      if (x <= TUBE.plateL && Math.abs(y) > TUBE.gap / 2) {
        stop = true;
        break;
      }
      pts.push(V(px + x, TY + y, TZ));
    }
    this.path.set(pts);
    const e = pts[pts.length - 1];
    this.hitPlate = stop || Math.abs(e.y - TY) > 0.262;
    this.spot.position.copy(e);
    this.held = 0;
    this.plates.forEach((m, i) => {
      const v = (i ? -1 : 1) * this.volts;
      m.emissive.set(v > 0 ? '#ff7a2e' : '#2f7dff');
      m.emissiveIntensity = Math.abs(v) / 200;
      this.signs[i].children.forEach((d) => (d.visible = v !== 0 && (d.userData.sign === 0) === v > 0));
    });
    this.paint();
  }
  private hitPlate = false;
  update(dt: number) {
    if (this.step === 0 && !this.won && Math.abs(this.y() - GOAL_Y) < 0.017) {
      this.held += dt;
      if (this.held > 0.7) {
        this.won = true;
        this.host.say(`Beam A went toward the ${this.volts > 0 ? 'top plate, which is positive' : 'bottom plate'}.`);
        this.solve();
      }
    }
  }
  private check() {
    if (this.step === 1) {
      if (this.marks.some((m) => m === null)) return this.host.say('One of the beams has no charge set yet.');
      const bad = this.marks.filter((m, i) => m !== BEAMS[i].charge).length;
      if (bad) return this.host.say(`${bad === 1 ? 'One of the three does' : bad === 2 ? 'Two of the three do' : 'None of the three'} ${bad === 3 ? 'fit' : 'not fit'} what the beams do between the plates.`);
    } else if (this.units !== 2) return this.host.say(`A piece with ${this.units === 1 ? '1 unit' : `${this.units} units`} would bend ${this.units === 1 ? 'the same as C' : `${this.units} times as far as C`}.`);
    if (!this.won) {
      this.won = true;
      this.solve();
    }
  }
  private paint() {
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(38);
      g.fillStyle = UI.mute;
      g.fillText('Beam', 50, 70);
      g.fillText('Top plate', 260, 70);
      g.fillText('Height on the screen', 640, 70);
      g.font = font(84);
      g.fillStyle = UI.text;
      g.fillText(BEAMS[this.beam].id, 50, 160);
      g.fillText(`${this.volts > 0 ? '+' : this.volts < 0 ? '−' : ''}${Math.abs(this.volts)} V`, 260, 160);
      g.fillStyle = UI.green;
      const y = this.y() * 100;
      g.fillText(this.hitPlate ? 'off the screen' : `${y > 0.05 ? '+' : y < -0.05 ? '−' : ''}${Math.abs(y).toFixed(1)} cm`, 640, 160);
      // the last reading of every beam, side by side
      const yy = this.hitPlate ? NaN : y;
      const id = BEAMS[this.beam].id;
      this.ghost = [...this.ghost.filter((q) => q.id !== id), { id, y: yy }].sort((a, b) => (a.id < b.id ? -1 : 1));
      const cy = 430;
      g.strokeStyle = UI.grid;
      g.lineWidth = 3;
      for (const k of [-20, -10, 0, 10, 20]) {
        g.beginPath();
        g.moveTo(150, cy - k * 9);
        g.lineTo(w - 50, cy - k * 9);
        g.stroke();
        g.fillStyle = UI.mute;
        g.font = font(28);
        g.fillText(k ? `${k > 0 ? '+' : '−'}${Math.abs(k)} cm` : '0', 40, cy - k * 9 + 9);
      }
      const list = BEAMS.filter((_, i) => this.allowed(i));
      list.forEach((b, i) => {
        const x = 260 + i * (this.step === 0 ? 0 : 250);
        const q = this.ghost.find((v) => v.id === b.id);
        g.font = font(40);
        g.fillStyle = b.id === id ? UI.text : UI.mute;
        g.fillText(b.id, x - 12, h - 26);
        if (q && !Number.isNaN(q.y)) {
          g.fillStyle = b.id === id ? UI.green : '#4e8063';
          g.beginPath();
          g.arc(x, cy - q.y * 9, 15, 0, 7);
          g.fill();
        }
        const m = this.step === 1 ? this.marks[i] : null;
        if (m !== null) {
          g.fillStyle = UI.amber;
          g.fillText(m > 0 ? '+' : m < 0 ? '−' : '0', x + 44, h - 26);
        }
      });
      if (this.step === 2) {
        g.fillStyle = UI.amber;
        g.font = font(40);
        g.fillText(`Your answer: ${this.units}`, 820, h - 26);
      }
    });
  }
}
export { circlePts };
