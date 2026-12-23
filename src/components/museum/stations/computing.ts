import { glow, std } from '../engine/materials';
import { Station, StationHost, StationSpec, TOP } from '../engine/Station';
import { Ptr, Screen, decal, font, mesh, onPlane, roundedBox } from '../engine/widgets';
import { CAVE, CaveSim, Cmd, ROVER_MAPS, RoverStep, inOrder, runRover, shuffled } from '../sims';
import { THREE, UI, V, ball, clamp, clear, rod } from './parts';

// ------------------------------------------------------------------ rover

const WORDS: Record<Cmd, string> = { F: 'Forward', L: 'Turn Left', R: 'Turn Right' };

/** Write the whole list first, then watch it run. */
export class Rover extends Station {
  private prog: Cmd[] = [];
  private tiles = new THREE.Group();
  private bot = new THREE.Group();
  private wheels: THREE.Object3D[] = [];
  private flag = new THREE.Group();
  private run: { steps: RoverStep[]; ok: boolean } | null = null;
  private k = 0;
  private t = 0;
  private from = { x: 0, y: 0, a: 0 };
  private cell = 0.25;
  private screen = new Screen(1.5, 0.4, 1500, 400, 1.05);

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 2.2, 1.35], look: [0, 0.9, -0.16] };
    this.fit = [[-1.13, 0.94, 0.6], [1.13, 0.94, 0.6], [-1.13, 0.94, -0.95], [1.13, 0.94, -0.95]];
    this.root.add(mesh(roundedBox(2.26, 0.02, 1.62, 0.006), std('#b3541e', 0.95), 0, TOP + 0.01, -0.18), this.tiles, this.bot, this.flag);
    const body = new THREE.MeshPhysicalMaterial({ color: '#f0ede4', roughness: 0.3, clearcoat: 0.5 });
    const dark = std('#1f2326', 0.6, 0.3);
    this.bot.add(mesh(roundedBox(0.105, 0.03, 0.13, 0.008), body, 0, 0.052, 0), mesh(roundedBox(0.085, 0.006, 0.07, 0.002), std('#1c2f63', 0.25, 0.5), 0, 0.072, 0.022), rod(0.005, 0.06, std('#b9bcbd', 0.3, 0.9), 0.028, 0.095, -0.04), mesh(roundedBox(0.034, 0.02, 0.022, 0.004), body, 0.028, 0.13, -0.044));
    for (const q of [-0.008, 0.008]) this.bot.add(ball(0.0055, glow('#7fd8ff', 3), 0.028 + q, 0.13, -0.056, 12));
    const tip = mesh(new THREE.ConeGeometry(0.018, 0.04, 3), glow('#8fe07a', 2.2), 0, 0.072, -0.043);
    tip.rotation.x = -Math.PI / 2;
    tip.scale.y = 0.9;
    this.bot.add(tip);
    for (const x of [-0.062, 0.062])
      for (const z of [-0.047, 0, 0.047]) {
        const w = rod(0.022, 0.018, dark, x, 0.022, z, 0.022, 24);
        w.rotation.z = Math.PI / 2;
        this.wheels.push(w);
        this.bot.add(w);
      }
    this.flag.add(rod(0.004, 0.24, std('#d3d6d7', 0.3, 0.9), 0, 0.12, 0), mesh(roundedBox(0.09, 0.055, 0.003, 0.001), std('#4fae3b', 0.6, 0, { side: THREE.DoubleSide }), 0.047, 0.208, 0));
    this.screen.mesh.position.set(0, TOP + 0.3, -0.97);
    this.screen.mesh.rotation.x = -0.12;
    this.root.add(this.screen.mesh);
    for (const x of [-0.6, 0.6]) this.root.add(rod(0.012, 0.12, std('#1a1b1d', 0.4, 0.7), x, TOP + 0.05, -0.985));
    const idle = () => !this.run;
    const add = (c: Cmd) => () => {
      if (this.prog.length >= ROVER_MAPS[this.step].slots) return this.host.say('The list is full. Take a move out to make room.');
      this.prog.push(c);
      this.paint();
    };
    this.button(-0.92, { id: 'L', label: 'Add Turn Left', text: 'Turn Left', color: '#3f8fd0', enabled: idle, press: add('L') });
    this.button(-0.66, { id: 'F', label: 'Add Forward', text: 'Forward', color: '#3f8fd0', enabled: idle, press: add('F') });
    this.button(-0.4, { id: 'R', label: 'Add Turn Right', text: 'Turn Right', color: '#3f8fd0', enabled: idle, press: add('R') });
    this.button(0.02, { id: 'undo', label: 'Take back last move', text: 'Take Back', color: '#d9a72e', enabled: idle, press: () => (this.prog.pop(), this.paint()) });
    this.button(0.28, { id: 'clear', label: 'Clear the list', text: 'Clear', color: '#b5532d', press: () => ((this.prog = []), this.home(), this.paint()) });
    this.button(0.8, { id: 'run', label: 'Run', text: 'Run', color: '#4fae3b', r: 0.044, enabled: idle, press: () => this.go() });
  }
  private at(x: number, y: number) {
    const m = ROVER_MAPS[this.step];
    return V((x - (m.rows[0].length - 1) / 2) * this.cell, TOP + 0.034, (y - (m.rows.length - 1) / 2) * this.cell - 0.17);
  }
  setStep(i: number) {
    this.step = i;
    this.prog = [];
    const m = ROVER_MAPS[i];
    this.cell = Math.min(2.16 / m.rows[0].length, 1.42 / m.rows.length, 0.27);
    this.tiles.clear();
    const open = std('#d9b48a', 0.95);
    const open2 = std('#cfa678', 0.95);
    const rock = std('#6e4530', 0.95);
    m.rows.forEach((r, y) =>
      [...r].forEach((c, x) => {
        const p = this.at(x, y);
        if (c === '#') {
          const g = new THREE.DodecahedronGeometry(this.cell * 0.36, 1);
          const q = g.attributes.position as THREE.BufferAttribute;
          for (let k = 0; k < q.count; k++) {
            const s = 0.82 + 0.3 * Math.abs(Math.sin(q.getX(k) * 90 + q.getY(k) * 130 + q.getZ(k) * 70 + x * 3 + y * 5));
            q.setXYZ(k, q.getX(k) * s, q.getY(k) * s * 0.8, q.getZ(k) * s);
          }
          g.computeVertexNormals();
          const o = mesh(g, rock, p.x, p.y + this.cell * 0.12, p.z);
          o.rotation.y = x * 2 + y;
          this.tiles.add(o);
        } else this.tiles.add(mesh(roundedBox(this.cell * 0.94, 0.014, this.cell * 0.94, 0.004), (x + y) % 2 ? open : open2, p.x, TOP + 0.027, p.z));
        if (c === 'G') this.flag.position.copy(p);
      }),
    );
    this.bot.scale.setScalar(this.cell / 0.25);
    this.flag.scale.setScalar(this.cell / 0.25);
    this.home();
    this.paint();
  }
  private home() {
    this.run = null;
    const s = ROVER_MAPS[this.step].start;
    this.from = { x: s.x, y: s.y, a: (-s.dir * Math.PI) / 2 };
    this.pose(s.x, s.y, this.from.a);
  }
  private pose(x: number, y: number, a: number) {
    this.bot.position.copy(this.at(x, y));
    this.bot.rotation.y = a;
  }
  private go() {
    if (!this.prog.length) return this.host.say('The list is empty.');
    this.home();
    this.run = runRover(ROVER_MAPS[this.step], this.prog);
    this.k = 0;
    this.t = 0;
    this.host.touch();
  }
  update(dt: number) {
    if (!this.run) return;
    const st = this.run.steps[this.k];
    if (!st) {
      const ok = this.run.ok;
      this.run = null;
      if (ok) this.solve();
      else this.host.say('The list ended, but the rover is not at the flag.');
      this.host.touch();
      this.paint();
      return;
    }
    if (this.t === 0) this.paint(st.cmd);
    this.t += dt / (this.run.steps.length > 24 ? 0.22 : 0.42);
    const u = Math.min(1, this.t);
    const e = u * u * (3 - 2 * u);
    const c = this.prog[st.cmd];
    let to = -st.dir * (Math.PI / 2);
    to = this.from.a + Math.atan2(Math.sin(to - this.from.a), Math.cos(to - this.from.a));
    if (st.bump) {
      const d = [[0, -1], [1, 0], [0, 1], [-1, 0]][st.dir];
      const b = Math.sin(u * Math.PI) * 0.2;
      this.pose(st.x + d[0] * b, st.y + d[1] * b, this.from.a);
    } else this.pose(this.from.x + (st.x - this.from.x) * e, this.from.y + (st.y - this.from.y) * e, this.from.a + (to - this.from.a) * e);
    if (c === 'F') this.wheels.forEach((w) => (w.rotation.x += dt * 14));
    if (this.t >= 1) {
      this.from = { x: st.x, y: st.y, a: to };
      this.t = 0;
      this.k++;
      if (st.bump) {
        const n = st.cmd + 1;
        this.host.sfx('thud');
        this.host.say(`The rover got stuck at move ${n} of the list: ${WORDS[c]}.`);
        this.run = null;
        this.host.touch();
        this.paint(st.cmd, true);
      } else this.host.sfx('tick');
    }
  }
  private paint(hot = -1, bad = false) {
    const m = ROVER_MAPS[this.step];
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(36);
      g.fillStyle = UI.mute;
      g.fillText(m.loop ? 'Your list. The rover repeats it from the start.' : 'Your list. The rover runs it once.', 40, 56);
      const per = Math.min(6, m.slots);
      const rows = Math.ceil(m.slots / per);
      const cw = (w - 80) / per;
      const ch = (h - 100) / rows;
      for (let i = 0; i < m.slots; i++) {
        const x = 40 + (i % per) * cw;
        const y = 84 + Math.floor(i / per) * ch;
        const c = this.prog[i];
        g.fillStyle = i === hot ? (bad ? '#7a2b1c' : '#2f6b34') : c ? '#1c3540' : '#101c20';
        g.beginPath();
        g.roundRect(x + 5, y + 5, cw - 10, ch - 10, 14);
        g.fill();
        if (!c) continue;
        g.save();
        g.translate(x + 46, y + ch / 2);
        g.strokeStyle = UI.amber;
        g.lineWidth = 7;
        g.lineCap = 'round';
        g.beginPath();
        if (c === 'F') {
          g.moveTo(0, 26);
          g.lineTo(0, -24);
          g.moveTo(-15, -8);
          g.lineTo(0, -24);
          g.lineTo(15, -8);
        } else {
          const q = c === 'R' ? 1 : -1;
          g.moveTo(-14 * q, 26);
          g.lineTo(-14 * q, 0);
          g.quadraticCurveTo(-14 * q, -14, 0, -14);
          g.lineTo(18 * q, -14);
          g.moveTo(6 * q, -28);
          g.lineTo(19 * q, -14);
          g.lineTo(6 * q, 0);
        }
        g.stroke();
        g.restore();
        g.font = font(30);
        g.fillStyle = UI.text;
        g.fillText(WORDS[c], x + 80, y + ch / 2 + 10);
      }
    });
  }
}

// ------------------------------------------------------------------ balance

interface Can {
  w: number;
  o: THREE.Group;
  /** place on the shelf, or -1 / -2 for the left / right pan */
  at: number;
  key: boolean;
}
const SHELF_Z = 0.1;
const SCALE = V(0.42, TOP, -0.3);

/** Same-looking cans and a scale that only says which side is heavier. */
export class SortBench extends Station {
  private cans: Can[] = [];
  private n = 5;
  private used = 0;
  private limit = 4;
  private log: string[] = [];
  private beam = new THREE.Group();
  private pans: THREE.Group[] = [];
  private tilt = 0;
  private want = 0;
  private grab: { c: Can; p: THREE.Vector3 } | null = null;
  private seen = '';
  private won = false;
  private screen = new Screen(1.5, 0.7, 1500, 700, 1.05);
  private hint: THREE.Mesh;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 1.78, 1.22], look: [0, 1.16, -0.5] };
    this.fit = [[-1.32, 0.93, 0.2], [1.32, 0.93, 0.2]];
    const g = this.root;
    const brass = std('#c49a4a', 0.28, 0.95);
    const oak = std('#8a5f38', 0.55);
    g.add(mesh(roundedBox(2.5, 0.03, 0.19, 0.006), oak, 0, TOP + 0.015, SHELF_Z));
    for (const [t, x] of [['Light', -1.35], ['Heavy', 1.35]] as const) {
      const d = decal(t, 0.045);
      d.position.set(x, TOP + 0.003, SHELF_Z);
      g.add(d);
    }
    g.add(rod(0.13, 0.03, oak, SCALE.x, TOP + 0.015, SCALE.z, 0.12, 64), rod(0.013, 0.42, brass, SCALE.x, TOP + 0.24, SCALE.z), ball(0.022, brass, SCALE.x, TOP + 0.46, SCALE.z));
    this.beam.position.set(SCALE.x, TOP + 0.44, SCALE.z);
    this.beam.add(mesh(roundedBox(0.66, 0.018, 0.014, 0.004), brass), mesh(new THREE.ConeGeometry(0.006, 0.12, 16), brass, 0, -0.07, 0.012));
    this.beam.children[1].rotation.z = Math.PI;
    g.add(this.beam);
    for (const q of [-1, 1]) {
      const p = new THREE.Group();
      const dish = mesh(new THREE.LatheGeometry([[0, 0], [0.09, 0], [0.105, 0.012], [0.107, 0.014], [0.09, 0.004], [0, 0.004]].map(([x, y]) => new THREE.Vector2(x, y)), 64), brass);
      p.add(dish);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        const l = rod(0.0013, 1, brass);
        const A = V(Math.cos(a) * 0.104, 0.012, Math.sin(a) * 0.104);
        const B = V(0, 0.29, 0);
        l.position.copy(A).lerp(B, 0.5);
        l.quaternion.setFromUnitVectors(V(0, 1, 0), B.clone().sub(A).normalize());
        l.scale.y = A.distanceTo(B);
        p.add(l);
      }
      p.userData.side = q;
      this.pans.push(p);
      g.add(p);
    }
    this.hint = mesh(new THREE.BoxGeometry(0.004, 0.004, 0.17), glow('#8fe07a', 3), 0, TOP + 0.034, SHELF_Z);
    this.hint.visible = false;
    g.add(this.hint);
    this.screen.mesh.position.set(0.42, 2.0, -0.53);
    g.add(this.screen.mesh);
    this.button(-0.3, { id: 'off', label: 'Clear the scale', text: 'Clear Scale', color: '#58666b', press: () => (this.cans.filter((c) => c.at < 0).forEach((c) => this.putBack(c)), this.settle()) });
    this.button(0.1, { id: 'check', label: 'Check the shelf', text: 'Check', press: () => this.check() });
    this.button(0.5, { id: 'new', label: 'New cans', text: 'New Cans', color: '#b5532d', press: () => this.setStep(this.step) });
  }
  setStep(i: number) {
    this.step = i;
    this.won = false;
    this.used = 0;
    this.log = [];
    this.seen = '';
    this.grab = null;
    this.limit = [4, 3, 10][i];
    this.n = [5, 8, 6][i];
    this.cans.forEach((c) => this.root.remove(c.o));
    this.controls = this.controls.filter((c) => !c.id.startsWith('can'));
    let ws = shuffled(this.n, Math.random);
    let odd = -1;
    if (i === 0) while (ws[4] === 5) ws = shuffled(5, Math.random);
    if (i === 1) {
      odd = 1 + Math.floor(Math.random() * 8);
      ws = [odd, ...[1, 2, 3, 4, 5, 6, 7, 8].filter((v) => v !== odd)];
      if (odd === 1) return this.setStep(i);
    }
    if (i === 2) while (inOrder(ws)) ws = shuffled(6, Math.random);
    const steel = std('#b4b9bb', 0.28, 0.92);
    const letters = 'ABCDEFGH';
    this.cans = ws.map((w, k) => {
      const o = new THREE.Group();
      const key = i === 1 && w === odd;
      const paint = std(key ? '#e0671f' : '#3a5a63', 0.4, 0.1);
      o.add(rod(0.046, 0.11, paint, 0, 0.058, 0, 0.046, 48), rod(0.047, 0.006, steel, 0, 0.004, 0, 0.047, 48), rod(0.047, 0.006, steel, 0, 0.114, 0, 0.047, 48));
      const l = decal(key ? '?' : letters[i === 1 ? k - 1 : k], 0.05, '#f2efe6', { upright: true });
      l.position.set(0, 0.06, 0.0475);
      o.add(l);
      this.root.add(o);
      const c: Can = { w, o, at: k, key };
      this.controls.push({
        id: `can${k}`,
        label: key ? 'Orange can' : `Can ${letters[i === 1 ? k - 1 : k]}`,
        hits: [o],
        cursor: 'grab',
        down: (p) => this.take(c, p),
        drag: (p) => this.pull(p),
        up: () => this.drop(),
        press: () => (c.at < 0 ? this.putBack(c) : this.load(c), this.settle()),
        nudge: (d) => c.at >= 0 && (this.shift(c, clamp(c.at + d, 0, this.shelf().length - 1)), this.paint()),
        value: () => (c.at < 0 ? 'on the scale' : `place ${c.at + 1}`),
      });
      return c;
    });
    this.order = [...this.cans];
    this.settle();
    this.cans.forEach((c) => c.o.position.copy(this.spot(c)));
    this.host.touch();
  }
  private shelf() {
    return this.cans.filter((c) => c.at >= 0).sort((a, b) => a.at - b.at);
  }
  private name(c: Can) {
    return c.key ? 'orange' : this.controls.find((q) => q.hits[0] === c.o)!.label.replace('Can ', '');
  }
  private sx(i: number) {
    return (i - (this.n - 1) / 2) * 0.29;
  }
  private spot(c: Can) {
    if (c.at >= 0) return V(this.sx(c.at), TOP + 0.03, SHELF_Z);
    const p = this.pans[-c.at - 1];
    return p.position.clone().add(V(0, 0.005, 0));
  }
  private on(side: number) {
    return this.cans.find((c) => c.at === side);
  }
  /** The left-to-right order includes cans on the scale, so each one goes back to where it came from. */
  private order: Can[] = [];
  private renumber() {
    let i = 0;
    for (const c of this.order) if (c.at >= 0) c.at = i++;
  }
  private putBack(c: Can) {
    c.at = 0;
    this.renumber();
  }
  private shift(c: Can, i: number) {
    c.at = 0;
    const others = this.shelfOrder().filter((q) => q !== c);
    this.order = this.order.filter((q) => q !== c);
    const before = others[i];
    this.order.splice(before ? this.order.indexOf(before) : this.order.length, 0, c);
    this.renumber();
    this.host.sfx('soft');
  }
  private shelfOrder() {
    return this.order.filter((c) => c.at >= 0);
  }
  private load(c: Can, side?: -1 | -2) {
    side ??= !this.on(-1) ? -1 : !this.on(-2) ? -2 : -1;
    const old = this.on(side);
    if (old && old !== c) old.at = 0;
    c.at = side;
    this.renumber();
    this.host.sfx('thud');
  }
  private take(c: Can, _p: Ptr) {
    this.grab = { c, p: c.o.position.clone() };
  }
  private pull(q: Ptr) {
    if (!this.grab) return;
    // cans slide on an upright-ish plane so the drag follows the pointer onto the pans
    const w = onPlane(q, this.root, TOP + 0.12);
    if (!w) return;
    const { p } = this.grab;
    p.set(clamp(w.x, -1.4, 1.4), 0, clamp(w.z, -0.5, 0.26));
    p.y = TOP + 0.09 + clamp((0 - p.z) * 0.45, 0, 0.12);
    this.hint.visible = p.z > -0.06;
    if (this.hint.visible) {
      const s = this.shelf().filter((c) => c !== this.grab!.c);
      const i = clamp(Math.round(p.x / 0.29 + (this.n - 1) / 2), 0, s.length);
      this.hint.position.x = this.sx(i) + (i > this.grab.c.at && this.grab.c.at >= 0 ? 0.145 : -0.145);
    }
  }
  private drop() {
    const g = this.grab;
    this.grab = null;
    this.hint.visible = false;
    if (!g) return;
    const { p, c } = g;
    const pan = this.pans.findIndex((q) => Math.hypot(q.position.x - p.x, q.position.z - p.z) < 0.17);
    if (pan >= 0) this.load(c, (-pan - 1) as -1 | -2);
    else if (p.z > -0.06) {
      const len = this.shelf().filter((q) => q !== c).length;
      this.shift(c, clamp(Math.round(p.x / 0.29 + (this.n - 1) / 2), 0, len));
    } else if (c.at < 0) this.putBack(c);
    this.settle();
  }
  /** weigh whatever is on the pans now */
  private settle() {
    const [a, b] = [this.on(-1), this.on(-2)];
    this.want = a && b ? Math.sign(a.w - b.w) * 0.2 : a ? 0.24 : b ? -0.24 : 0;
    if (a && b) {
      const key = [a.w, b.w].sort().join();
      const at = `${this.name(a)}${this.name(b)}`;
      if (this.seen !== at) {
        this.seen = at;
        const known = this.log.some((l) => l.startsWith(`${key}|`));
        if (!known) {
          this.used++;
          const [hi, lo] = a.w > b.w ? [a, b] : [b, a];
          this.log.push(`${key}|${this.name(hi)} is heavier than ${this.name(lo)}`);
          if (this.used === this.limit + 1) this.host.say(`That is weighing number ${this.used}. The goal was ${this.limit}. You can keep going, or press New Cans.`);
        }
      }
    } else this.seen = '';
    this.paint();
    this.host.touch();
  }
  private check() {
    if (this.won) return;
    const s = this.shelf();
    if (s.length < this.n) return this.host.say('Some cans are still on the scale. Put them all on the shelf first.');
    const ws = s.map((c) => c.w);
    const ok = this.step === 0 ? ws[ws.length - 1] === this.n : inOrder(ws);
    if (!ok) return this.host.say(this.step === 0 ? 'Another can is heavier than the one at the right end.' : `${ws.filter((v, i) => i && ws[i - 1] > v).length === 1 ? 'There is a place' : 'There are places'} on the shelf where a can is heavier than its right neighbor.`);
    if (this.used > this.limit) return this.host.say(`The order is right, but it took ${this.used} weighings. Press New Cans and try to do it in ${this.limit}.`);
    // a lucky guess is not an answer
    const need = [4, 3, 5][this.step];
    if (this.used < need) return this.host.say('That is right, but the weighings so far do not prove it. Weigh a bit more to be sure.');
    this.won = true;
    this.host.say(`Right, with ${this.used} weighings.`);
    this.solve();
  }
  update(dt: number) {
    this.tilt += (this.want - this.tilt) * (1 - Math.exp(-dt * 6));
    this.beam.rotation.z = this.tilt;
    this.pans.forEach((p) => {
      const q = p.userData.side as number;
      p.position.set(SCALE.x + q * 0.32 * Math.cos(this.tilt), TOP + 0.44 + q * 0.32 * Math.sin(this.tilt) - 0.295, SCALE.z);
    });
    for (const c of this.cans) {
      const to = this.grab?.c === c ? this.grab.p : this.spot(c);
      const k = c.at < 0 && this.grab?.c !== c && c.o.position.distanceTo(to) < 0.05 ? 1 : 1 - Math.exp(-dt * 14);
      c.o.position.lerp(to, k);
    }
  }
  private paint() {
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(38);
      g.fillStyle = UI.mute;
      g.fillText('Weighings', 50, 70);
      g.fillText('What you know so far', 480, 70);
      g.font = font(130);
      g.fillStyle = this.used > this.limit ? UI.red : UI.text;
      g.fillText(String(this.used), 50, 200);
      g.font = font(48);
      g.fillStyle = UI.mute;
      g.fillText(`goal: ${this.limit}`, 50, 270);
      g.font = font(40);
      g.fillStyle = UI.text;
      this.log.slice(-12).forEach((l, i) => g.fillText(l.split('|')[1], 480 + (i > 7 ? 0 : 0) + Math.floor(i / 8) * 500, 140 + (i % 8) * 66));
      if (!this.log.length) {
        g.fillStyle = UI.mute;
        g.fillText('Drag a can onto each side of the scale.', 480, 140);
      }
    });
  }
}

// ------------------------------------------------------------------ arcade cabinet

/** The Virtual Lab's cave game, on a cabinet. Same numbers, same best score. */
export class CaveCabinet extends Station {
  private sim = new CaveSim();
  private state: 'idle' | 'play' | 'dead' = 'idle';
  private hold = false;
  private acc = 0;
  private best = 0;
  private won = false;
  private screen: Screen;
  private btn: THREE.Mesh;
  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 1.52, 0.98], look: [0, 1.24, -0.05] };
    this.deck.visible = false;
    try {
      this.best = Number(localStorage.getItem('tr_sc_cave_best')) || 0;
    } catch {
      this.best = 0;
    }
    this.screen = new Screen(0.68, 0.4, 1000, 588, 1.5, false);
    this.screen.mesh.position.set(0, 1.325, 0.036);
    this.screen.mesh.rotation.x = -0.252;
    const bezel = mesh(roundedBox(0.7, 0.74, 0.01, 0.004), std('#08090a', 0.6), 0, 1.325, 0.024);
    bezel.rotation.x = -0.252;
    this.root.add(bezel, this.screen.mesh);
    const top = new Screen(0.68, 0.17, 1000, 250, 1.5, false);
    top.mesh.position.set(0, 1.79, 0.203);
    top.paint((g, w, hh) => {
      const k = g.createLinearGradient(0, 0, 0, hh);
      k.addColorStop(0, '#16323a');
      k.addColorStop(1, '#2c5a4a');
      g.fillStyle = k;
      g.fillRect(0, 0, w, hh);
      g.fillStyle = '#F2C94C';
      g.font = font(140);
      g.textAlign = 'center';
      g.fillText('Cave Flyer', w / 2, 172);
    });
    this.root.add(top.mesh);
    const cp = new THREE.Group();
    cp.position.set(0, 0.922, 0.352);
    cp.rotation.x = 0.748;
    this.btn = rod(0.036, 0.022, new THREE.MeshPhysicalMaterial({ color: '#e4574b', roughness: 0.25, clearcoat: 1, emissive: '#e4574b', emissiveIntensity: 0.5 }), 0, 0.014, 0);
    cp.add(rod(0.046, 0.012, std('#16181a', 0.4, 0.5), 0, 0.006, 0), this.btn);
    const l = decal('Climb', 0.026, '#e9e5da');
    l.position.set(0, 0.002, 0.066);
    cp.add(l);
    this.root.add(cp);
    this.controls.push({
      id: 'fly',
      label: 'Climb (hold)',
      hits: [this.btn, this.screen.mesh],
      down: () => this.press(true),
      up: () => this.press(false),
      press: () => {
        this.press(true);
        setTimeout(() => this.press(false), 230);
      },
    });
    this.paint();
  }
  setStep(i: number) {
    this.step = i;
    this.won = false;
    this.state = 'idle';
    this.sim = new CaveSim();
    this.paint();
  }
  private press(on: boolean) {
    this.hold = on;
    this.btn.position.y = on ? 0.008 : 0.014;
    if (on && this.state !== 'play' && this.deadFor > 0.5) {
      this.sim = new CaveSim();
      this.state = 'play';
      this.acc = 0;
      this.host.touch();
    }
  }
  private deadFor = 1;
  onKey(code: string, down: boolean) {
    if (code !== 'Space' && code !== 'ArrowUp') return false;
    if (down !== this.hold) this.press(down);
    return true;
  }
  onLeave() {
    this.hold = false;
    if (this.state === 'play') {
      this.state = 'idle';
      this.paint();
    }
  }
  update(dt: number) {
    this.deadFor += dt;
    if (this.state !== 'play') return;
    this.acc += dt * 1000;
    let n = 0;
    while (this.acc >= CAVE.TICK && !this.sim.dead) {
      this.acc -= CAVE.TICK;
      this.sim.tick(this.hold);
      n++;
    }
    if (!n) return;
    if (this.sim.dist >= 1000 && !this.won) {
      this.won = true;
      this.solve();
    }
    if (this.sim.dead) {
      this.state = 'dead';
      this.deadFor = 0;
      this.host.sfx('thud');
      if (this.sim.dist > this.best) {
        this.best = this.sim.dist;
        try {
          localStorage.setItem('tr_sc_cave_best', String(this.best));
        } catch {
          // private mode: the score just is not kept
        }
      }
      this.host.say(`Distance ${this.sim.dist.toLocaleString('en-US')}. Best ${this.best.toLocaleString('en-US')}.`);
    }
    this.paint();
  }
  private paint() {
    const s = this.sim;
    this.screen.paint((g, w) => {
      g.scale(w / 800, w / 800);
      const H = CAVE.HUD + CAVE.PLAY;
      g.fillStyle = '#6b4a2f';
      g.fillRect(0, 0, 800, H + 20);
      g.fillStyle = '#0a0f14';
      g.beginPath();
      s.cols.forEach((c, i) => (i ? g.lineTo(i * CAVE.STEP, c.top) : g.moveTo(0, c.top)));
      for (let i = s.cols.length - 1; i >= 0; i--) g.lineTo(i * CAVE.STEP, s.cols[i].bot);
      g.closePath();
      g.fill();
      g.strokeStyle = '#c79a5e';
      g.lineWidth = 4;
      g.stroke();
      g.fillStyle = '#E4574B';
      for (const b of s.blocks) g.fillRect(b.x - 5, b.y, 10, CAVE.BLOCK_H);
      s.trail.forEach((y, i) => {
        g.globalAlpha = i / s.trail.length;
        g.fillStyle = '#7ad3ff';
        g.fillRect(CAVE.SHIP_X - (s.trail.length - i) * CAVE.STEP, y - 2, 9, 4);
      });
      g.globalAlpha = 1;
      g.fillStyle = '#F2C94C';
      g.beginPath();
      g.moveTo(CAVE.SHIP_X + 14, s.y);
      g.lineTo(CAVE.SHIP_X - 10, s.y - 9);
      g.lineTo(CAVE.SHIP_X - 5, s.y);
      g.lineTo(CAVE.SHIP_X - 10, s.y + 9);
      g.fill();
      g.fillStyle = '#1F3A42';
      g.fillRect(0, 0, 800, 34);
      g.fillStyle = '#e8efe9';
      g.font = font(24);
      g.fillText(`Distance ${s.dist.toLocaleString('en-US')}`, 16, 25);
      g.textAlign = 'right';
      g.fillText(`Best ${this.best.toLocaleString('en-US')}`, 784, 25);
      if (this.state !== 'play') {
        g.textAlign = 'center';
        g.fillStyle = 'rgba(8,14,18,.72)';
        g.fillRect(180, 170, 440, 120);
        g.fillStyle = '#e8efe9';
        g.font = font(34);
        g.fillText(this.state === 'dead' ? 'The ship hit the rock' : 'Ready', 400, 218);
        g.font = font(24);
        g.fillStyle = '#F2C94C';
        g.fillText('Hold the button or the space bar', 400, 262);
      }
    });
  }
}
