import { std, glow, glass } from '../engine/materials';
import { Station, StationHost, StationSpec, TOP } from '../engine/Station';
import { Screen, decal, font, mesh, onPlane, roundedBox } from '../engine/widgets';
import { Geno, Pop, QUAKE_MAP, SEISMO, gapToKm, isTeal, makeQuake, pup, runIsland, shakeGap } from '../sims';
import { THREE, Trail, UI, V, ball, circlePts, clamp, clear, plot, rod } from './parts';

/** smooth value noise, enough for small terrain */
function noise(x: number, y: number) {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = x - xi;
  const v = y - yi;
  const f = (t: number) => t * t * (3 - 2 * t);
  const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * f(u);
  const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * f(u);
  return a + (b - a) * f(v);
}
const fbm = (x: number, y: number, o = 4) => {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < o; i++, a *= 0.5, x = x * 2.03 + 7, y = y * 2.03 + 3) s += a * noise(x, y);
  return s;
};

// ------------------------------------------------------------------ island

const YEARS = 40;
const IC = V(-0.42, TOP, -0.2);
const land = (x: number, z: number) => {
  const r = Math.hypot(x / 0.98, z / 0.8);
  const e = 1 - r + (fbm(x * 3 + 5, z * 3 + 9) - 0.47) * 0.75;
  return e < 0.04 ? -0.02 : Math.min(0.13, (e - 0.04) * 0.2 + Math.max(0, fbm(x * 2.2, z * 2.2) - 0.5) * 0.35);
};

/** Grass, rabbits and foxes on a model island. One animal on the table is one animal in the model. */
export class Island extends Station {
  private start = { rabbits: 20, foxes: 4 };
  private hist: Pop[] | null = null;
  private t = 0;
  private play = false;
  private spots: THREE.Vector3[] = [];
  private grass: THREE.InstancedMesh;
  private rab: THREE.InstancedMesh[];
  private fox: THREE.InstancedMesh[];
  private rabP: { p: THREE.Vector3; a: number; ph: number }[] = [];
  private foxP: { p: THREE.Vector3; a: number; ph: number }[] = [];
  private screen = new Screen(1.02, 0.62, 1160, 705, 1.05);
  private sR;
  private sF;
  private tint: THREE.MeshStandardMaterial;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0.05, 2.15, 1.5], look: [0.05, 0.92, -0.18] };
    this.fit = [[IC.x - 1.08, 0.95, IC.z + 0.82], [IC.x + 1.08, 0.95, IC.z - 0.82]];
    const g = this.root;
    const sea = mesh(roundedBox(2.12, 0.02, 1.62, 0.006), new THREE.MeshPhysicalMaterial({ color: '#14505e', roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }), IC.x, TOP + 0.012, IC.z);
    g.add(sea);
    for (const [w, d, x, z] of [[2.2, 0.04, 0, 0.83], [2.2, 0.04, 0, -0.83], [0.04, 1.7, 1.08, 0], [0.04, 1.7, -1.08, 0]]) g.add(mesh(roundedBox(w, 0.05, d, 0.006), std('#5b4330', 0.5), IC.x + x, TOP + 0.025, IC.z + z));
    const geo = new THREE.PlaneGeometry(2.0, 1.56, 150, 118).rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const y = land(p.getX(i), p.getZ(i));
      p.setY(i, y);
      const n = fbm(p.getX(i) * 9, p.getZ(i) * 9);
      if (y < 0.012) c.set('#c8b07c');
      else c.set('#8a7a4a').lerp(new THREE.Color('#6f6a55'), clamp((y - 0.07) * 14, 0, 1));
      c.multiplyScalar(0.72 + n * 0.5);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    this.tint = std('#ffffff', 0.95, 0, { vertexColors: true });
    const isl = mesh(geo, this.tint, IC.x, TOP + 0.02, IC.z);
    g.add(isl);
    // grass tufts
    const blade = new THREE.BufferGeometry();
    const vs: number[] = [];
    for (let k = 0; k < 7; k++) {
      const a = k * 0.9;
      const r = 0.006 + (k % 3) * 0.003;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const tx = x * 2.6;
      const tz = z * 2.6;
      const w = 0.0026;
      vs.push(x - w * Math.sin(a), 0, z + w * Math.cos(a), x + w * Math.sin(a), 0, z - w * Math.cos(a), tx, 0.026 + (k % 2) * 0.008, tz);
    }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(vs, 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(vs.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    let seed = 1;
    while (this.spots.length < 1500 && seed < 60000) {
      seed++;
      const r = (q: number) => {
        const s2 = Math.sin(seed * q) * 43758.5453;
        return s2 - Math.floor(s2);
      };
      const x = (r(12.9898) - 0.5) * 1.95;
      const z = (r(78.233) - 0.5) * 1.5;
      const y = land(x, z);
      if (y > 0.012) this.spots.push(V(IC.x + x, TOP + 0.019 + y, IC.z + z));
    }
    this.grass = new THREE.InstancedMesh(blade, std('#5f8f34', 0.85, 0, { side: THREE.DoubleSide }), this.spots.length);
    this.grass.receiveShadow = true;
    const o = new THREE.Object3D();
    this.spots.forEach((q, i) => {
      o.position.copy(q);
      o.rotation.y = i * 2.4;
      o.scale.setScalar(0.75 + ((i * 7) % 10) / 14);
      o.updateMatrix();
      this.grass.setMatrixAt(i, o.matrix);
      this.grass.setColorAt(i, c.set('#6f9d3c').lerp(new THREE.Color('#3f6f2a'), ((i * 13) % 17) / 17));
    });
    g.add(this.grass);
    const beast = (max: number, parts: [THREE.BufferGeometry, string][]) =>
      parts.map(([ge, co]) => {
        const m = new THREE.InstancedMesh(ge, std(co, 0.85), max);
        m.castShadow = true;
        m.frustumCulled = false;
        g.add(m);
        return m;
      });
    const el = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(1, 14, 10).scale(rx, ry, rz).translate(x, y, z);
    this.rab = beast(170, [
      [merge([el(0.008, 0.008, 0.012, 0, 0.009, 0), el(0.0055, 0.0055, 0.006, 0, 0.0155, 0.011), el(0.0016, 0.0075, 0.0025, -0.0025, 0.0245, 0.008), el(0.0016, 0.0075, 0.0025, 0.0025, 0.0245, 0.008)]), '#b59f86'],
      [el(0.0038, 0.0038, 0.0038, 0, 0.011, -0.0125), '#f3efe8'],
    ]);
    this.fox = beast(40, [
      [merge([el(0.011, 0.011, 0.024, 0, 0.022, 0), el(0.009, 0.009, 0.011, 0, 0.031, 0.026), el(0.004, 0.004, 0.009, 0, 0.028, 0.038), el(0.007, 0.007, 0.022, 0, 0.022, -0.04), ...[[-0.006, 0.014], [0.006, 0.014], [-0.006, -0.014], [0.006, -0.014]].map(([x, z]) => el(0.0028, 0.011, 0.0028, x, 0.01, z)), el(0.003, 0.007, 0.0025, -0.006, 0.042, 0.022), el(0.003, 0.007, 0.0025, 0.006, 0.042, 0.022)]), '#c4561b'],
      [merge([el(0.0045, 0.0045, 0.009, 0, 0.022, -0.06), el(0.006, 0.006, 0.008, 0, 0.02, 0.018)]), '#f2ece2'],
    ]);
    const mk = (n: number, seed0: number) =>
      Array.from({ length: n }, (_, i) => ({ p: this.spots[(i * seed0 + 11) % this.spots.length].clone(), a: i * 1.7, ph: i * 0.77 }));
    this.rabP = mk(170, 37);
    this.foxP = mk(40, 151);
    this.screen.mesh.position.set(1.0, TOP + 0.42, -0.5);
    this.screen.mesh.rotation.set(-0.12, -0.42, 0, 'YXZ');
    g.add(this.screen.mesh, rod(0.014, 0.12, std('#1a1b1d', 0.4, 0.7), 1.0, TOP + 0.05, -0.52));
    this.sR = this.slider(-0.85, { id: 'rabbits', label: 'Rabbits at the start', text: 'Rabbits at the Start', len: 0.5, min: 0, max: 80, step: 5, color: '#b59f86', get: () => this.start.rabbits, set: (v) => this.choose('rabbits', v) });
    this.sF = this.slider(-0.12, { id: 'foxes', label: 'Foxes at the start', text: 'Foxes at the Start', len: 0.5, min: 0, max: 20, step: 1, color: '#c4561b', get: () => this.start.foxes, set: (v) => this.choose('foxes', v) });
    this.button(0.55, { id: 'run', label: 'Run 40 years', text: 'Run 40 Years', color: '#4fae3b', r: 0.042, press: () => this.go() });
  }
  setStep(i: number) {
    this.step = i;
    this.start = i ? { rabbits: 10, foxes: 2 } : { rabbits: 20, foxes: 4 };
    this.sR.sync();
    this.sF.sync();
    this.halt();
  }
  private choose(k: 'rabbits' | 'foxes', v: number) {
    if (this.start[k] === v) return;
    this.start[k] = v;
    this.halt();
  }
  private halt() {
    this.hist = null;
    this.play = false;
    this.t = 0;
    this.place({ grass: 80, ...this.start });
    this.paint();
  }
  private go() {
    this.hist = runIsland({ grass: 80, ...this.start }, YEARS);
    this.t = 0;
    this.play = true;
  }
  private now: Pop = { grass: 80, rabbits: 20, foxes: 4 };
  private place(p: Pop) {
    this.now = p;
    this.grass.count = Math.round((p.grass / 100) * this.spots.length);
    this.tint.color.set('#ffffff').lerp(new THREE.Color('#9fc070'), p.grass / 130);
  }
  private o = new THREE.Object3D();
  private wander(list: typeof this.rabP, ms: THREE.InstancedMesh[], n: number, dt: number, t: number, speed: number, hop: number) {
    n = Math.min(list.length, Math.round(n));
    const o = this.o;
    for (let i = 0; i < n; i++) {
      const q = list[i];
      const go = this.host.reduceMotion ? 0 : Math.max(0, Math.sin(t * 0.7 + q.ph * 5));
      q.a += Math.sin(t * 0.9 + q.ph * 9) * dt * 1.6 * go;
      const nx = q.p.x + Math.sin(q.a) * speed * go * dt;
      const nz = q.p.z + Math.cos(q.a) * speed * go * dt;
      const y = land(nx - IC.x, nz - IC.z);
      if (y > 0.012) q.p.set(nx, TOP + 0.02 + y, nz);
      else q.a += dt * 5;
      o.position.copy(q.p);
      o.position.y += Math.abs(Math.sin(t * 9 + q.ph)) * hop * go;
      o.rotation.y = q.a;
      o.updateMatrix();
      for (const m of ms) m.setMatrixAt(i, o.matrix);
    }
    for (const m of ms) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }
  private painted = 0;
  update(dt: number, t: number) {
    if (this.play && this.hist) {
      const k0 = this.t;
      this.t = Math.min(YEARS, this.t + dt * 2.6);
      const i = Math.min(this.hist.length - 1, Math.floor(this.t * 10));
      this.place(this.hist[i]);
      if (Math.floor(this.t * 5) !== Math.floor(k0 * 5)) this.paint();
      if (this.t >= YEARS) {
        this.play = false;
        this.finish();
      }
    }
    this.wander(this.rabP, this.rab, this.now.rabbits, dt, t, 0.05, 0.012);
    this.wander(this.foxP, this.fox, this.now.foxes, dt, t, 0.085, 0.002);
    this.painted += dt;
  }
  private finish() {
    const h = this.hist!;
    const peak = Math.max(...h.map((p) => p.rabbits));
    const e = h[h.length - 1];
    const gone = (['rabbits', 'foxes'] as const).filter((k) => this.start[k] > 0 && e[k] === 0);
    const when = gone.map((k) => `The ${k} were gone after year ${Math.ceil(h.findIndex((p) => p[k] === 0) / 10)}`);
    this.host.say(`${when.length ? when.join('. ') + '. ' : ''}Most rabbits at one time: ${Math.round(peak)}. After 40 years: ${Math.round(e.rabbits)} rabbits and ${Math.round(e.foxes)} foxes.`);
    if (this.step === 0) {
      if (this.start.foxes === 0 && this.start.rabbits > 0) this.solve();
    } else if (this.start.foxes > 0 && this.start.rabbits > 0 && !gone.length && peak <= 110) this.solve();
    this.paint();
  }
  private paint() {
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      const hist = this.hist ?? [];
      const upto = this.hist ? hist.slice(0, Math.floor(this.t * 10) + 1) : [];
      const top = 160;
      const ser = (k: keyof Pop, color: string, m = 1) => ({ color, w: 7, pts: upto.map((p, i) => [i / 10, p[k] * m] as [number, number]) });
      const ax = plot(g, { x: 80, y: 150, w: w - 120, h: h - 230 }, [0, YEARS], [0, top], [ser('grass', '#7fc25a'), ser('rabbits', '#e3cdb2'), ser('foxes', '#ff8a4a')]);
      if (this.step === 1) {
        g.setLineDash([16, 12]);
        g.strokeStyle = UI.red;
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(80, ax.Y(110));
        g.lineTo(w - 40, ax.Y(110));
        g.stroke();
        g.setLineDash([]);
        g.font = font(28);
        g.fillStyle = UI.red;
        g.fillText('110 rabbits', w - 210, ax.Y(110) - 12);
      }
      g.font = font(28);
      g.fillStyle = UI.mute;
      for (const q of [0, 50, 100, 150]) g.fillText(String(q), 22, ax.Y(q) + 10);
      g.textAlign = 'center';
      for (const q of [0, 10, 20, 30, 40]) g.fillText(q === 40 ? '40 years' : String(q), ax.X(q) - (q === 40 ? 44 : 0), h - 34);
      g.textAlign = 'left';
      const p = this.now;
      [['Grass', `${Math.round(p.grass)}%`, '#7fc25a'], ['Rabbits', String(Math.round(p.rabbits)), '#e3cdb2'], ['Foxes', String(Math.round(p.foxes)), '#ff8a4a']].forEach(([k, v, c], i) => {
        const x = 80 + i * 350;
        g.fillStyle = c;
        g.fillRect(x, 40, 12, 80);
        g.font = font(30);
        g.fillText(k, x + 28, 64);
        g.font = font(54);
        g.fillStyle = UI.text;
        g.fillText(v, x + 28, 118);
      });
    });
  }
}
function merge(gs: THREE.BufferGeometry[]) {
  const pos: number[] = [];
  const nor: number[] = [];
  for (const g of gs) {
    const n = g.toNonIndexed();
    pos.push(...(n.attributes.position.array as Float32Array));
    nor.push(...(n.attributes.normal.array as Float32Array));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return o;
}

// ------------------------------------------------------------------ critters

const FAMILY: { id: string; g: Geno }[] = [
  { id: 'A', g: 'BB' },
  { id: 'B', g: 'Bb' },
  { id: 'C', g: 'Bb' },
  { id: 'D', g: 'bb' },
];
const TEAL = '#1f9c95';
const ORANGE = '#ee7f22';
function critter(color: string, k: number) {
  const g = new THREE.Group();
  const skin = new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 });
  const belly = std(new THREE.Color(color).lerp(new THREE.Color('#fff3dd'), 0.62), 0.6);
  const add = (r: number, x: number, y: number, z: number, m: THREE.Material, sx = 1, sy = 1, sz = 1) => {
    const o = ball(r * k, m, x * k, y * k, z * k, 28);
    o.scale.set(sx, sy, sz);
    g.add(o);
    return o;
  };
  add(0.05, 0, 0.045, 0, skin, 0.95, 0.86, 1.15);
  add(0.042, 0, 0.037, 0.018, belly, 0.8, 0.78, 1.05);
  add(0.036, 0, 0.098, 0.034, skin, 1.08, 0.95, 1);
  for (const q of [-1, 1]) {
    add(0.013, q * 0.017, 0.106, 0.062, std('#fbfbf7', 0.2));
    add(0.0075, q * 0.018, 0.106, 0.0715, std('#0b0d0e', 0.08));
    add(0.013, q * 0.03, 0.13, 0.022, skin, 0.6, 1.5, 0.5).rotation.z = -q * 0.35;
    add(0.016, q * 0.034, 0.012, 0.034, skin, 1, 0.7, 1.4);
    add(0.018, q * 0.036, 0.014, -0.026, skin, 1, 0.75, 1.3);
  }
  const tail = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.03, -0.045), V(0, 0.03, -0.085), V(0.01, 0.055, -0.11), V(0.012, 0.085, -0.105)].map((v) => v.multiplyScalar(k))), 24, 0.008 * k, 10), skin);
  g.add(tail);
  add(0.0105, 0.012, 0.087, -0.105, skin);
  return g;
}

/** Four parents with hidden pairs of color genes. A litter draws one gene from each parent. */
export class Critters extends Station {
  private pair: [number, number] = [0, 3];
  private slot = 0;
  private litter: { o: THREE.Group; ph: number }[] = [];
  private stat = new Map<string, [number, number]>();
  private marks = new Set<number>();
  private pads: THREE.MeshStandardMaterial[] = [];
  private folk: THREE.Group[] = [];
  private screen = new Screen(1.5, 0.84, 1360, 762, 1.05);
  private born = -1;
  private markBtns: { lamp: (on: boolean) => void; group: THREE.Group }[] = [];
  private won = false;
  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 1.72, 1.22], look: [0, 1.2, -0.55] };
    this.root.add(mesh(roundedBox(2.7, 0.02, 0.76, 0.008), std('#d9d2bf', 0.75), 0, TOP + 0.01, -0.13));
    FAMILY.forEach((f, i) => {
      const x = -1.13 + i * 0.36;
      const pm = glow('#8fe07a', 0.04);
      const ring = mesh(new THREE.TorusGeometry(0.105, 0.005, 10, 64), pm, x, TOP + 0.024, -0.22);
      ring.rotation.x = Math.PI / 2;
      this.pads.push(pm);
      const pad = rod(0.1, 0.01, std('#8a7c5d', 0.8), x, TOP + 0.024, -0.22, 0.1, 48);
      const c = critter(isTeal(f.g) ? TEAL : ORANGE, 1.15);
      c.position.set(x, TOP + 0.03, -0.225);
      c.rotation.y = 0.12;
      this.folk.push(c);
      this.root.add(ring, pad, c);
      const l = decal(f.id, 0.05);
      l.position.set(x, TOP + 0.0215, -0.075);
      this.root.add(l);
      this.controls.push({
        id: `parent${f.id}`,
        label: `Parent ${f.id}, ${isTeal(f.g) ? 'teal' : 'orange'}`,
        hits: [c, pad],
        press: () => this.choose(i),
        value: () => (this.pair.includes(i) ? 'in the pair' : 'resting'),
      });
      const b = this.button(x, { id: `mark${f.id}`, label: `${f.id} hides orange`, text: 'Hides Orange', color: ORANGE, r: 0.024, enabled: () => this.step === 1 && i < 3, value: () => (this.marks.has(i) ? 'marked' : 'not marked'), press: () => {
        if (this.marks.has(i)) this.marks.delete(i);
        else this.marks.add(i);
        b.lamp(this.marks.has(i));
      } });
      this.markBtns.push(b);
    });
    const nest = mesh(new THREE.CylinderGeometry(0.52, 0.5, 0.03, 72), std('#8d6f46', 0.95), 0.86, TOP + 0.03, -0.14);
    nest.scale.z = 0.62;
    const lip = mesh(new THREE.TorusGeometry(0.51, 0.02, 12, 90), std('#6f5433', 0.95), 0.86, TOP + 0.045, -0.14);
    lip.rotation.x = Math.PI / 2;
    lip.scale.y = 0.62;
    this.root.add(nest, lip);
    this.screen.mesh.position.set(0.52, 1.95, -0.53);
    this.root.add(this.screen.mesh);
    this.button(0.55, { id: 'litter', label: 'New litter', text: 'New Litter', color: '#4fae3b', r: 0.042, press: () => this.breed() });
    this.button(0.95, { id: 'check', label: 'Check', text: 'Check', enabled: () => this.step === 1, press: () => this.check() });
  }
  setStep(i: number) {
    this.step = i;
    this.won = false;
    this.pair = i === 0 ? [0, 1] : i === 1 ? [0, 3] : [1, 2];
    this.slot = 0;
    this.stat.clear();
    this.marks.clear();
    this.litter.forEach((l) => this.root.remove(l.o));
    this.litter = [];
    this.markBtns.forEach((b, k) => (b.lamp(false), (b.group.visible = i === 1 && k < 3)));
    const ck = this.controls.find((c) => c.id === 'check');
    if (ck?.hits[0].parent) ck.hits[0].parent.visible = i === 1;
    this.show();
  }
  private choose(i: number) {
    if (this.pair.includes(i)) return;
    this.pair[this.slot] = i;
    this.slot = 1 - this.slot;
    this.host.sfx('soft');
    this.show();
  }
  private key() {
    return [...this.pair].sort().map((i) => FAMILY[i].id).join(' and ');
  }
  private show() {
    this.pads.forEach((m, i) => (m.emissiveIntensity = this.pair.includes(i) ? 3 : 0.04));
    this.paint();
    this.host.touch();
  }
  private breed() {
    this.litter.forEach((l) => this.root.remove(l.o));
    const [a, b] = this.pair.map((i) => FAMILY[i].g);
    const kids = Array.from({ length: 8 }, () => pup(a, b, Math.random));
    this.litter = kids.map((k, i) => {
      const o = critter(isTeal(k) ? TEAL : ORANGE, 0.72);
      o.position.set(0.55 + (i % 4) * 0.2 + (i > 3 ? 0.03 : 0), TOP + 0.045, i > 3 ? -0.03 : -0.26);
      o.rotation.y = (Math.random() - 0.5) * 0.9;
      o.scale.setScalar(0.01);
      this.root.add(o);
      return { o, ph: i * 0.07 };
    });
    this.born = 0;
    const key = this.key();
    const t = this.stat.get(key) ?? [0, 0];
    const or = kids.filter((k) => !isTeal(k)).length;
    this.stat.set(key, [t[0] + 8, t[1] + or]);
    this.host.sfx('drop');
    this.host.say(or ? `This litter: ${8 - or} teal and ${or} orange.` : 'This litter: 8 teal.');
    this.show();
    if (this.step === 0 && or && this.pair.every((i) => isTeal(FAMILY[i].g))) this.win();
    if (this.step === 2 && key === 'B and C' && t[0] + 8 >= 60) this.win();
  }
  private win() {
    if (this.won) return;
    this.won = true;
    this.solve();
  }
  private check() {
    if (!this.stat.size) return this.host.say('Have a few litters first, so you have something to go on.');
    const right = [0, 1, 2].filter((i) => (FAMILY[i].g === 'Bb') === this.marks.has(i)).length;
    if (right === 3) this.win();
    else this.host.say(this.stat.size < 3 ? 'That does not fit yet. You have not tried every teal critter with a partner that could tell you.' : `${3 - right === 1 ? 'One of the three is' : `${3 - right} of the three are`} not right yet. Look at the counts on the screen again.`);
  }
  update(dt: number, t: number) {
    if (this.born >= 0 && this.born < 2) {
      this.born += dt;
      for (const l of this.litter) {
        const k = clamp((this.born - l.ph) * 3.4, 0.01, 1);
        l.o.scale.setScalar(1 - Math.pow(1 - k, 3) + 0.12 * Math.sin(k * Math.PI));
      }
    }
    if (this.host.reduceMotion) return;
    this.folk.forEach((f, i) => {
      f.scale.y = 1 + 0.012 * Math.sin(t * 2.2 + i);
      f.rotation.y = 0.12 + 0.12 * Math.sin(t * 0.5 + i * 2);
    });
    this.litter.forEach((l, i) => (l.o.position.y = TOP + 0.045 + Math.max(0, Math.sin(t * 3 + i * 1.9)) ** 8 * 0.02));
  }
  private paint() {
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(40);
      g.fillStyle = UI.mute;
      g.fillText('Pair now', 50, 70);
      g.font = font(70);
      g.fillStyle = UI.text;
      g.fillText(this.key(), 50, 148);
      g.font = font(34);
      g.fillStyle = UI.mute;
      g.fillText('Pair', 50, 224);
      g.fillText('Pups', 300, 224);
      g.fillText('Teal and orange, all litters', 450, 224);
      let y = 286;
      for (const [k, [n, o]] of [...this.stat].slice(-6)) {
        g.font = font(44);
        g.fillStyle = UI.text;
        g.fillText(k, 50, y);
        g.fillText(String(n), 300, y);
        const W = w - 640;
        g.fillStyle = TEAL;
        g.fillRect(450, y - 36, W * (1 - o / n), 44);
        g.fillStyle = ORANGE;
        g.fillRect(450 + W * (1 - o / n), y - 36, W * (o / n), 44);
        g.fillStyle = UI.text;
        g.fillText(`${Math.round((o / n) * 100)}%`, w - 150, y);
        y += 78;
      }
      if (!this.stat.size) {
        g.font = font(44);
        g.fillStyle = UI.mute;
        g.fillText('No litters yet', 50, 290);
      } else {
        g.font = font(30);
        g.fillStyle = UI.mute;
        g.textAlign = 'right';
        g.fillText('orange', w - 50, 224);
        g.textAlign = 'left';
      }
    });
  }
}

// ------------------------------------------------------------------ earthquake map

const MW = 1.5;
const MD = 0.75;
const MC = V(-0.3, TOP + 0.03, -0.17);
const relief = (kx: number, ky: number) => Math.max(0, fbm(kx / 42 + 3, ky / 42 + 1, 5) - 0.42) * 0.17 * clamp((kx - 6) / 40, 0.15, 1);

/** A relief map, three shaking towns and a pin. Distances come from the gap between two waves. */
export class EpicenterTable extends Station {
  private quake = { x: 100, y: 60 };
  private km = [60, 60, 60];
  private rings: Trail[];
  private pin = new THREE.Group();
  private pinAt = { x: 150, y: 75 };
  private frame = new THREE.Group();
  private screen = new Screen(1.86, 0.86, 1560, 720, 1.05);
  private dials;
  private waves: THREE.Mesh[] = [];
  private show = -1;
  private won = false;
  private cols = ['#ff9a5a', '#7ad3ff', '#d6a6ff'];
  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [-0.02, 1.95, 1.18], look: [0, 1.14, -0.46] };
    this.frame.position.copy(MC);
    this.root.add(this.frame);
    this.frame.add(mesh(roundedBox(MW + 0.06, 0.03, MD + 0.06, 0.006), std('#4a3526', 0.45), 0, -0.016, 0));
    const geo = new THREE.PlaneGeometry(MW, MD, 220, 110).rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const kx = (p.getX(i) / MW + 0.5) * 300;
      const ky = (p.getZ(i) / MD + 0.5) * 150;
      const y = relief(kx, ky);
      p.setY(i, y);
      const wet = fbm(kx / 42 + 3, ky / 42 + 1, 5) < 0.33;
      if (wet) c.set('#3f7f8c');
      else c.set('#93a566').lerp(new THREE.Color('#b89a68'), clamp(y * 45, 0, 1)).lerp(new THREE.Color('#e9e6df'), clamp((y - 0.034) * 60, 0, 1));
      c.multiplyScalar(0.82 + 0.3 * noise(kx / 3, ky / 3));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const land2 = mesh(geo, std('#fff', 0.9, 0, { vertexColors: true }), 0, 0.001, 0);
    this.frame.add(land2);
    this.rings = this.cols.map((q) => {
      const t = new Trail(q, 0.0055);
      this.frame.add(t.line);
      return t;
    });
    SEISMO.forEach((q, i) => {
      const a = this.at(q.x, q.y);
      const y = relief(q.x, q.y);
      const m = std(this.cols[i], 0.4);
      this.frame.add(mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.03, 24), m, a.x, y + 0.015, a.z), mesh(new THREE.ConeGeometry(0.017, 0.018, 24), std('#2a2d30', 0.4), a.x, y + 0.039, a.z));
      const l = decal(q.name, 0.042, '#14201f');
      l.position.set(a.x, y + 0.026, a.z + 0.042);
      this.frame.add(l);
    });
    const steel = std('#d3d6d7', 0.2, 0.95);
    this.pin.add(rod(0.0022, 0.12, steel, 0, 0.06, 0, 0.0005), ball(0.014, new THREE.MeshPhysicalMaterial({ color: '#d92c22', roughness: 0.2, clearcoat: 1 }), 0, 0.125, 0, 24));
    this.frame.add(this.pin);
    for (let i = 0; i < 2; i++) {
      const w = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: i ? '#ffffff' : '#fff1c4', transparent: true, opacity: 0.8, depthWrite: false }));
      w.visible = false;
      this.frame.add(w);
      this.waves.push(w);
    }
    const tmp = V();
    this.controls.push({
      id: 'pin',
      label: 'Pin',
      hidden: true,
      hits: [land2, ...(this.pin.children as THREE.Mesh[])],
      enabled: () => this.step === 1,
      cursor: 'crosshair',
      down: (q) => this.drag(q, tmp),
      drag: (q) => this.drag(q, tmp),
    });
    for (const [id, label, k] of [['pinx', 'Pin, west to east', 'x'], ['piny', 'Pin, north to south', 'y']] as const)
      this.controls.push({ id, label, hits: [], enabled: () => this.step === 1, nudge: (d) => this.movePin(this.pinAt.x + (k === 'x' ? d * 5 : 0), this.pinAt.y + (k === 'y' ? d * 5 : 0)), value: () => `${Math.round(this.pinAt[k])} km` });
    this.screen.mesh.position.set(0.42, 1.94, -0.58);
    this.root.add(this.screen.mesh);
    this.dials = SEISMO.map((q, i) =>
      this.knob(-1.08 + i * 0.4, { id: `ring${i}`, label: `${q.name} ring`, text: q.name, min: 0, max: 260, step: 2, r: 0.05, get: () => this.km[i], set: (v) => ((this.km[i] = v), this.redraw()), fmt: (v) => `${v} km` }),
    );
    this.button(0.25, { id: 'shake', label: 'Shake again', text: 'Shake Again', color: '#b5532d', press: () => this.shake() });
    this.button(0.65, { id: 'check', label: 'Check', text: 'Check', press: () => this.check() });
    this.button(1.05, { id: 'new', label: 'New earthquake', text: 'New Quake', color: '#58666b', enabled: () => this.step === 1, press: () => this.fresh() });
  }
  private at(kx: number, ky: number) {
    return V((kx / QUAKE_MAP.w - 0.5) * MW, 0, (ky / QUAKE_MAP.h - 0.5) * MD);
  }
  setStep(i: number) {
    this.step = i;
    this.won = false;
    this.pin.visible = i === 1;
    this.movePin(150, 75);
    if (i === 0) {
      this.quake = { x: 104, y: 66 };
      this.km = [120, 120, 120];
      this.dials.forEach((d) => d.sync());
      this.redraw();
      this.shake();
    } else this.fresh();
  }
  private fresh() {
    this.quake = makeQuake(Math.random);
    this.won = false;
    this.km = [100, 100, 100];
    this.dials.forEach((d) => d.sync());
    this.redraw();
    this.shake();
  }
  private shake() {
    this.show = 0;
    this.host.sfx('thud');
  }
  private dist(i: number) {
    return Math.hypot(SEISMO[i].x - this.quake.x, SEISMO[i].y - this.quake.y);
  }
  private drag(q: Parameters<NonNullable<import('../engine/widgets').Control['down']>>[0], tmp: THREE.Vector3) {
    const w = onPlane(q, this.frame, 0.02, tmp);
    if (w) this.movePin((w.x / MW + 0.5) * 300, (w.z / MD + 0.5) * 150);
  }
  private movePin(x: number, y: number) {
    this.pinAt = { x: clamp(x, 0, 300), y: clamp(y, 0, 150) };
    const a = this.at(this.pinAt.x, this.pinAt.y);
    this.pin.position.set(a.x, relief(this.pinAt.x, this.pinAt.y), a.z);
  }
  private redraw() {
    SEISMO.forEach((s, i) => {
      const a = this.at(s.x, s.y);
      const r = (this.km[i] / 300) * MW;
      // the ring lies on the land and stops at the edge of the map
      const pts = circlePts(r, 0, a.x, a.z, 180).filter((p) => Math.abs(p.x) <= MW / 2 && Math.abs(p.z) <= MD / 2);
      pts.forEach((p) => (p.y = 0.006 + relief((p.x / MW + 0.5) * 300, (p.z / MD + 0.5) * 150)));
      // start the line after the widest jump so no chord crosses the map
      let cut = 0;
      let big = 0;
      pts.forEach((p, k) => {
        const d = p.distanceTo(pts[(k + 1) % pts.length]);
        if (d > big) [big, cut] = [d, k + 1];
      });
      this.rings[i].set(big > 0.06 ? [...pts.slice(cut), ...pts.slice(0, cut)] : pts);
    });
    this.paint();
  }
  update(dt: number) {
    if (this.show < 0) return;
    this.show += dt * 16;
    const o = this.at(this.quake.x, this.quake.y);
    // in the first puzzle you see the waves leave; in the second you only see them arrive
    this.waves.forEach((w, i) => {
      const r = ((this.show * (i ? 3.5 : 6.5)) / 300) * MW;
      w.visible = this.step === 0 && r < 0.9;
      w.position.set(o.x, 0.05, o.z);
      w.scale.set(r, 1, r);
      (w.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 - r);
    });
    this.paint();
    if (this.show > 80) this.show = -1;
  }
  private check() {
    const err = SEISMO.map((_, i) => Math.abs(this.km[i] - this.dist(i)));
    const bad = SEISMO.filter((_, i) => err[i] > 5);
    if (bad.length) {
      const i = SEISMO.indexOf(bad[0]);
      const g = shakeGap(this.km[i]);
      return this.host.say(`At ${this.km[i]} km, ${SEISMO[i].name} would feel the shakes ${g.toFixed(1)} seconds apart, not ${shakeGap(this.dist(i)).toFixed(1)}.`);
    }
    if (this.step === 1) {
      const d = Math.hypot(this.pinAt.x - this.quake.x, this.pinAt.y - this.quake.y);
      if (d > 9) return this.host.say('The rings are right, but the pin is not where all three of them meet.');
      this.host.say(`The pin is ${d.toFixed(0)} km from the real spot.`);
    }
    if (!this.won) {
      this.won = true;
      this.solve();
    }
  }
  private paint() {
    const t = this.show < 0 ? 999 : this.show;
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      const X = (s: number) => 300 + (s / 72) * 640;
      g.font = font(28);
      g.fillStyle = UI.mute;
      g.fillText('What the ground did', 40, 50);
      SEISMO.forEach((s, i) => {
        const y = 150 + i * 185;
        const d = this.dist(i);
        const tp = d / 6.5;
        const ts = d / 3.5;
        g.fillStyle = this.cols[i];
        g.font = font(36);
        g.fillText(s.name, 40, y);
        g.font = font(44);
        g.fillStyle = UI.text;
        g.fillText(t > ts ? `${(ts - tp).toFixed(1)} s apart` : '…', 40, y + 52);
        g.strokeStyle = this.cols[i];
        g.lineWidth = 3;
        g.beginPath();
        for (let k = 0; k <= Math.min(72, t); k += 0.12) {
          const a = (q: number, amp: number, len: number) => (k > q ? amp * Math.exp(-(k - q) / len) * Math.sin((k - q) * 5.2) * (1 + 0.5 * Math.sin((k - q) * 13)) : 0);
          const v = a(tp, 22, 5) + a(ts, 56, 9) + Math.sin(k * 21) * 1.2;
          if (k) g.lineTo(X(k), y + v);
          else g.moveTo(X(k), y + v);
        }
        g.stroke();
      });
      g.font = font(26);
      g.fillStyle = UI.mute;
      for (const q of [0, 20, 40, 60]) g.fillText(q ? `${q} s` : 'quake', X(q) - 10, h - 24);
      // the chart that turns a gap into a distance
      const box = { x: 1040, y: 74, w: w - 1080, h: h - 190 };
      const ax = plot(g, box, [0, 260], [0, 34], [{ pts: [[0, 0], [260, shakeGap(260)]], color: '#c9d4d0', w: 5 }]);
      g.fillStyle = UI.mute;
      g.fillText('seconds apart', box.x, 50);
      for (const q of [0, 100, 200]) g.fillText(String(q), ax.X(q) - 10, h - 78);
      for (const q of [10, 20, 30]) g.fillText(String(q), box.x - 40, ax.Y(q) + 9);
      g.fillText('distance, km', box.x + 120, h - 34);
      SEISMO.forEach((_, i) => {
        if (t < this.dist(i) / 3.5) return;
        const gap = shakeGap(this.dist(i));
        g.strokeStyle = this.cols[i];
        g.lineWidth = 2;
        g.setLineDash([8, 8]);
        g.beginPath();
        g.moveTo(box.x, ax.Y(gap));
        g.lineTo(box.x + box.w, ax.Y(gap));
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = this.cols[i];
        g.beginPath();
        g.arc(ax.X(this.km[i]), ax.Y(gap), 13, 0, 7);
        g.fill();
      });
    });
  }
  /** used by the walk-through test */
  answer() {
    return { km: SEISMO.map((_, i) => gapToKm(shakeGap(this.dist(i)))), pin: this.quake };
  }
}
void glass;
