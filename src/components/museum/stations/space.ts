import { STAGES, StageDef, kmsToAu, auToKms, stageAt } from '../../slingshot/stages';
import { Run, planetAt, sampleAt, simulate } from '../../slingshot/physics';
import { glass, glow, std } from '../engine/materials';
import { Station, StationHost, StationSpec, TOP } from '../engine/Station';
import { Screen, decal, font, mesh, roundedBox } from '../engine/widgets';
import { C_KMS, LINES, shiftLine } from '../sims';
import { D2R, THREE, Trail, UI, V, arrow, ball, circlePts, clear, nmColor, plot, rod } from './parts';

const MAP_R = 1.0;
const CZ = -0.17;
const Y = TOP + 0.055;

/** The Sun, the planets and one small probe, on real gravity from the Slingshot engine. */
export class Slingshot extends Station {
  private stages = [STAGES[0], STAGES[2], STAGES[4]];
  private st: StageDef = STAGES[0];
  private dir = 90;
  private kms = 20;
  private months = 0;
  private run: Run | null = null;
  private t = 0;
  private play = false;
  private reported = true;
  private probe: THREE.Group;
  private aim = arrow(glow('#ffd27a', 2.4), 0.005);
  private trail = new Trail('#9fe8ff', 0.0055);
  private old = new Trail('#46707c', 0.0035, 0.55);
  private dots = new Trail('#7d9aa3', 0.0035, 0.8, true);
  private map = new THREE.Group();
  private bodies = new Map<string, THREE.Mesh>();
  private screen = new Screen(1.7, 0.4, 1360, 320, 1.0);
  private kDir;
  private sKms;
  private sDate;
  private lastPaint = -1;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0, 2.35, 1.72], look: [0, 0.82, -0.06] };
    this.fit = [[-1.25, 0.92, 0.6], [1.25, 0.92, 0.6]];
    this.map.position.set(0, 0, CZ);
    this.root.add(this.map);
    const sun = ball(0.05, glow('#ffb84a', 6), 0, Y, 0);
    sun.castShadow = false;
    this.map.add(sun);
    this.probe = new THREE.Group();
    const foil = std('#d9b25a', 0.3, 0.9);
    this.probe.add(mesh(roundedBox(0.026, 0.02, 0.026, 0.003), foil), mesh(new THREE.ConeGeometry(0.02, 0.012, 24, 1, true), std('#f2f2ee', 0.5, 0, { side: THREE.DoubleSide }), 0, 0.018, 0));
    for (const q of [-1, 1]) this.probe.add(mesh(roundedBox(0.045, 0.002, 0.02, 0.0008), std('#1d2f66', 0.25, 0.6), q * 0.038, 0, 0));
    this.probe.add(ball(0.006, glow('#9fe8ff', 5), 0, 0.028, 0, 12));
    this.map.add(this.probe, this.aim.group, this.trail.line, this.old.line, this.dots.line);
    this.screen.mesh.position.set(0, TOP + 0.27, -1.16);
    this.screen.mesh.rotation.x = -0.14;
    this.root.add(this.screen.mesh);
    for (const q of [-0.7, 0.7]) this.root.add(rod(0.012, 0.09, std('#1a1b1d', 0.4, 0.7), q, TOP + 0.04, -1.17));

    this.kDir = this.knob(-0.92, { id: 'dir', label: 'Direction', text: 'Direction', min: -180, max: 180, step: 1, wrap: true, r: 0.052, get: () => this.dir, set: (v) => ((this.dir = v), this.reaim()), fmt: (v) => `${Math.round(v)}°` });
    this.sKms = this.slider(-0.4, { id: 'burn', label: 'Speed', text: 'Speed', len: 0.44, min: 0, max: 46, step: 0.1, get: () => this.kms, set: (v) => ((this.kms = v), this.reaim()), fmt: (v) => `${v.toFixed(1)} km/s` });
    this.sDate = this.slider(0.24, { id: 'date', label: 'Launch date', text: 'Launch Date', len: 0.44, min: 0, max: 13, step: 0.25, get: () => this.months, set: (v) => ((this.months = v), this.reaim()), fmt: (v) => `month ${v.toFixed(2)}`, enabled: () => !!this.st.windowMonths });
    this.button(0.8, { id: 'go', label: 'Launch', text: 'Launch', color: '#4fae3b', r: 0.042, press: () => this.launch() });
  }

  setStep(i: number) {
    this.step = i;
    this.st = this.stages[i];
    this.dir = i === 0 ? 90 : i === 1 ? -170 : 30;
    this.kms = i === 0 ? 20 : i === 1 ? 0.3 : 7;
    this.months = 0;
    this.run = null;
    this.play = false;
    this.trail.set([]);
    this.old.set([]);
    const tank = auToKms(this.st.tank);
    const c = this.sKms.control;
    c.label = i === 0 ? 'Speed' : 'Fuel';
    this.maxKms = tank;
    this.sDate.group.visible = !!this.st.windowMonths;
    for (const o of [...this.map.children]) if (o.userData.ring) this.map.remove(o);
    this.bodies.forEach((b) => this.map.remove(b));
    this.bodies.clear();
    const ring = (r: number, color: string, w = 0.0022, op = 0.7) => {
      const t = new Trail(color, w, op);
      t.set(circlePts(this.k(r), Y - 0.02));
      t.line.userData.ring = 1;
      this.map.add(t.line);
    };
    for (const r of this.st.rings) {
      ring(r.r, '#58b7d6', 0.004, 0.9);
      const d = decal(i === 0 ? '1 AU' : `${r.r.toFixed(1)} AU`, 0.05, '#8fd4ea');
      d.position.set(this.k(r.r) * Math.cos(-0.9), Y - 0.018, this.k(r.r) * Math.sin(-0.9) - 0.03);
      d.userData.ring = 1;
      this.map.add(d);
    }
    for (const b of this.st.drawn) {
      ring(b.a, '#3b5057', 0.002, 0.8);
      const r = { earth: 0.02, jupiter: 0.043, saturn: 0.036 }[b.id] ?? 0.025;
      const m = ball(r, std(b.color, 0.75), 0, Y, 0);
      if (b.id === 'jupiter') (m.material as THREE.MeshStandardMaterial).map = bands();
      this.bodies.set(b.id, m);
      this.map.add(m);
    }
    this.sync();
    this.reaim();
  }
  private maxKms = 46;
  private k(au: number) {
    return (au / this.st.viewRadius) * MAP_R;
  }
  private at(x: number, y: number) {
    return V(this.k(x), Y, -this.k(y));
  }
  private sync() {
    this.kDir.sync();
    this.sKms.sync();
    this.sDate.sync();
  }
  private launchNow(): Run {
    const st = stageAt(this.st, this.months / 12);
    return simulate(st.world, st.makeLaunch(this.dir * D2R, kmsToAu(this.kms)));
  }
  private reaim() {
    if (this.kms > this.maxKms) {
      this.kms = Math.floor(this.maxKms * 10) / 10;
      this.sKms.sync();
    }
    this.play = false;
    if (this.run) {
      this.run = null;
      this.trail.set([]);
    }
    const [ox, oy] = this.st.origin;
    this.placeBodies(0);
    this.probe.position.copy(this.at(ox, oy));
    const a = this.st.refAngle + this.dir * D2R;
    this.aim.set(this.at(ox, oy), V(Math.cos(a), 0, -Math.sin(a)), 0.05 + 0.2 * (this.kms / this.maxKms));
    if (this.st.preview) this.dots.set(this.path(this.launchNow(), Infinity));
    else this.dots.set([]);
    this.paint(true);
  }
  private path(run: Run, t: number) {
    const out: THREE.Vector3[] = [];
    let last: THREE.Vector3 | null = null;
    for (const s of run.samples) {
      if (s.t > t) break;
      const p = this.at(s.x, s.y);
      if (Math.hypot(p.x, p.z) > MAP_R * 1.12) break;
      if (!last || last.distanceTo(p) > 0.008) out.push((last = p));
    }
    return out;
  }
  private placeBodies(t: number) {
    const st = stageAt(this.st, this.months / 12);
    for (const b of st.drawn) this.bodies.get(b.id)?.position.copy(this.at(...planetAt(b, t)));
  }
  private launch() {
    if (this.run) this.old.set(this.path(this.run, this.t));
    this.run = this.launchNow();
    this.t = 0;
    this.play = true;
    this.reported = false;
    this.aim.group.visible = false;
    this.dots.set([]);
    this.host.sfx('zap');
  }
  update(dt: number) {
    if (!this.play || !this.run) return;
    const run = this.run;
    const end = run.samples[run.samples.length - 1].t;
    const p = sampleAt(run.samples, this.t);
    let near = 1;
    const st = stageAt(this.st, this.months / 12);
    for (const b of st.world.bodies) {
      const [x, y] = planetAt(b, this.t);
      near = Math.min(near, 0.16 + Math.hypot(p.x - x, p.y - y) / 1.2);
    }
    // slow down close to the Sun and close to planets, so the interesting part can be seen
    const rate = this.step === 0 ? 0.32 * Math.min(1, 0.3 + Math.hypot(p.x, p.y)) : 0.95 * near;
    this.t = Math.min(end, this.t + dt * rate);
    this.placeBodies(this.t);
    const q = this.at(p.x, p.y);
    this.probe.position.copy(q);
    this.probe.rotation.y = Math.atan2(p.vy, p.vx);
    this.trail.set(this.path(run, this.t));
    const out = Math.hypot(q.x, q.z) > MAP_R * 1.1;
    this.probe.visible = !out;
    const lap = this.step === 0 && this.t > 1.6;
    const done = this.t >= end || out || lap || (this.step === 2 && this.t > 7);
    if (this.t - this.lastPaint > 0.03 || this.t < this.lastPaint || done) this.paint();
    if (done && !this.reported) {
      this.reported = true;
      this.play = false;
      const e = this.st.evaluate(run, kmsToAu(this.kms), [], this.months / 12);
      this.host.say(e.readouts.join('. ') + '.');
      if (run.end === 'sun' || run.end === 'planet') this.host.sfx('thud');
      this.old.set(this.path(run, this.t));
      if (e.done) this.solve();
      this.paint(true);
    }
  }
  private paint(rest = false) {
    this.lastPaint = this.t;
    this.probe.visible = this.probe.visible || rest;
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      g.font = font(27);
      g.fillStyle = UI.mute;
      g.fillText('Speed measured from the Sun, km/s', 34, 42);
      const run = this.run;
      const pts: [number, number][] = [];
      if (run) for (const s of run.samples) if (s.t <= this.t) pts.push([s.t, auToKms(Math.hypot(s.vx, s.vy))]);
      const tEnd = this.step === 0 ? 1.6 : this.step === 1 ? 6 : 7;
      const hi = this.step === 0 ? 90 : this.step === 1 ? 30 : 45;
      const ax = plot(g, { x: 34, y: 60, w: w - 420, h: h - 108 }, [0, tEnd], [0, hi], [{ pts, color: '#9fe8ff', w: 6 }]);
      g.font = font(22);
      g.fillStyle = UI.mute;
      g.fillText('launch', 34, h - 18);
      g.textAlign = 'right';
      g.fillText(`${tEnd} years`, w - 386, h - 18);
      g.textAlign = 'left';
      for (const q of [hi / 3, (2 * hi) / 3]) {
        g.fillRect(34, ax.Y(q), 10, 2);
        g.fillText(String(Math.round(q)), 50, ax.Y(q) + 7);
      }
      const x = w - 350;
      const line = (k: string, v: string, i: number) => {
        g.font = font(24);
        g.fillStyle = UI.mute;
        g.fillText(k, x, 56 + i * 82);
        g.font = font(40);
        g.fillStyle = UI.text;
        g.fillText(v, x, 96 + i * 82);
      };
      line('Direction', `${Math.round(this.dir)}°`, 0);
      line(this.step === 0 ? 'Launch speed' : 'Fuel used', `${this.kms.toFixed(1)} of ${this.maxKms.toFixed(1)} km/s`, 1);
      if (this.st.windowMonths) line('Launch date', `month ${this.months.toFixed(2)}`, 2);
      else if (pts.length) line('Speed now', `${pts[pts.length - 1][1].toFixed(1)} km/s`, 2);
    });
  }
}

let bandTex: THREE.CanvasTexture | null = null;
function bands() {
  if (bandTex) return bandTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const cols = ['#c9a27c', '#efe0c4', '#b87f55', '#f1e4cd', '#d8a878', '#a96d48', '#eedcc0', '#c79a74'];
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 256; x += 2) {
      const v = y / 16 + 0.18 * Math.sin(x * 0.12 + y * 0.6) + 0.1 * Math.sin(x * 0.31 - y);
      g.fillStyle = cols[((Math.floor(v) % 8) + 8) % 8];
      g.fillRect(x, y, 2, 1);
    }
  bandTex = new THREE.CanvasTexture(c);
  bandTex.colorSpace = THREE.SRGBColorSpace;
  return bandTex;
}

// ------------------------------------------------------------------ starlight

const GASES = [
  { id: 'H', name: 'Hydrogen', glow: '#ff5a86' },
  { id: 'He', name: 'Helium', glow: '#ffc27a' },
  { id: 'Na', name: 'Sodium', glow: '#ffae1a' },
  { id: 'Ca', name: 'Calcium', glow: '#8f7bff' },
];
const STAR = ['H', 'Na', 'Ca'];
const GALAXY_V = 7200;
const NM: [number, number] = [385, 700];

/** Gas lamps against a star's light. Lines are the ones the Starlight Decoder game uses. */
export class Starlight extends Station {
  private lit = 'H';
  private marks = new Set<string>();
  private v = 0;
  private lamps: { id: string; gas: THREE.MeshStandardMaterial }[] = [];
  private flags = new Map<string, (on: boolean) => void>();
  private screen = new Screen(2.0, 0.86, 1600, 688, 1.1);
  private speed;
  private rig = new THREE.Group();

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [0.1, 1.72, 1.28], look: [0.1, 1.26, -0.65] };
    this.screen.mesh.position.set(0.42, 1.92, -0.54);
    this.root.add(this.screen.mesh);
    this.root.add(this.rig);
    const steel = std('#24272a', 0.35, 0.7);
    this.rig.add(mesh(roundedBox(1.72, 0.03, 0.16, 0.008), steel, 0, TOP + 0.016, -0.08));
    GASES.forEach((q, i) => {
      const x = -0.63 + i * 0.42;
      const g = new THREE.Group();
      g.position.set(x, TOP + 0.03, -0.08);
      const gas = glow(q.glow, 0.02);
      const core = rod(0.011, 0.22, gas, 0, 0.19, 0);
      core.castShadow = false;
      const tube = rod(0.019, 0.3, glass(0.16), 0, 0.19, 0);
      tube.castShadow = false;
      tube.renderOrder = 4;
      g.add(core, tube, rod(0.026, 0.045, steel, 0, 0.022, 0), rod(0.026, 0.035, steel, 0, 0.352, 0));
      const lab = decal(q.name, 0.042, '#e9ece8');
      lab.position.set(0, 0.0025, 0.068);
      g.add(lab);
      this.rig.add(g);
      this.lamps.push({ id: q.id, gas });
      const hit = rod(0.05, 0.38, new THREE.MeshBasicMaterial(), 0, 0.19, 0);
      hit.castShadow = false;
      (hit.material as THREE.Material).colorWrite = false;
      (hit.material as THREE.Material).depthWrite = false;
      g.add(hit);
      this.controls.push({
        id: `lamp${q.id}`,
        label: `Light ${q.name}`,
        hits: [hit],
        press: () => {
          this.lit = q.id;
          this.host.sfx('zap');
          this.paint();
        },
        value: () => (this.lit === q.id ? 'on' : 'off'),
      });
      const b = this.button(x, {
        id: `mark${q.id}`,
        label: `${q.name} is in the star`,
        text: 'In the star',
        color: '#4fae3b',
        r: 0.026,
        enabled: () => this.step === 0,
        value: () => (this.marks.has(q.id) ? 'marked' : 'not marked'),
        press: () => {
          if (this.marks.has(q.id)) this.marks.delete(q.id);
          else this.marks.add(q.id);
          b.lamp(this.marks.has(q.id));
          this.paint();
        },
      });
      this.flags.set(q.id, b.lamp);
    });
    this.speed = this.slider(-0.2, { id: 'speed', label: 'Lamp speed', text: 'Toward You          Lamp Speed          Away', len: 0.9, min: -12000, max: 12000, step: 300, get: () => this.v, set: (v) => ((this.v = v), this.paint()), fmt: (v) => `${Math.abs(v).toLocaleString('en-US')} km/s ${v > 0 ? 'away' : v < 0 ? 'toward' : ''}`, enabled: () => this.step === 1 });
    this.button(1.12, { id: 'check', label: 'Check', text: 'Check', color: '#d9a72e', press: () => this.check() });
  }
  setStep(i: number) {
    this.step = i;
    this.lit = 'H';
    this.v = 0;
    this.marks.clear();
    this.flags.forEach((f) => f(false));
    this.speed.group.visible = i === 1;
    this.speed.sync();
    this.deck.children.forEach((c) => {
      const isMark = this.controls.some((k) => k.id.startsWith('mark') && c.children.includes(k.hits[0] as THREE.Mesh));
      if (isMark) c.visible = i === 0;
    });
    this.paint();
  }
  private gaps() {
    return this.step === 0 ? STAR.flatMap((g) => LINES[g]) : LINES.H.map((l) => shiftLine(l, GALAXY_V));
  }
  private check() {
    if (this.step === 0) {
      if (!this.marks.size) return this.host.say('No gas is marked yet.');
      const wrong = GASES.filter((g) => this.marks.has(g.id) && !STAR.includes(g.id));
      const miss = STAR.filter((g) => !this.marks.has(g));
      if (wrong.length) this.host.say('One of the gases you marked has a bright line where the star has no gap.');
      else if (miss.length) this.host.say(`${miss.reduce((n, g) => n + LINES[g].length, 0)} of the gaps still have no gas to explain them.`);
      else {
        this.host.say('Every gap has a match.');
        this.solve();
      }
    } else {
      if (this.lit !== 'H') return this.host.say('This lamp has a different pattern of lines.');
      const off = LINES.H.map((l) => shiftLine(l, this.v) - shiftLine(l, GALAXY_V));
      const worst = Math.max(...off.map(Math.abs));
      if (worst < 5) {
        this.host.say(`All four lines sit on the gaps at about ${Math.abs(this.v).toLocaleString('en-US')} km/s, moving away.`);
        this.solve();
      } else this.host.say(off[0] < 0 ? 'The lamp’s lines are still too far toward the blue end.' : 'The lamp’s lines are too far toward the red end now.');
    }
  }
  private paint() {
    for (const l of this.lamps) l.gas.emissiveIntensity = l.id === this.lit ? 7 : 0.02;
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      const X = (nm: number) => 40 + ((nm - NM[0]) / (NM[1] - NM[0])) * (w - 80);
      g.font = font(34);
      g.fillStyle = UI.text;
      g.fillText(this.step === 0 ? 'Light from the star' : 'Light from the far galaxy', 40, 56);
      for (let x = 40; x < w - 40; x++) {
        g.fillStyle = nmColor(NM[0] + ((x - 40) / (w - 80)) * (NM[1] - NM[0]));
        g.fillRect(x, 78, 1.5, 200);
      }
      g.fillStyle = '#030506';
      for (const l of this.gaps()) g.fillRect(X(l) - 3.5, 78, 7, 200);
      const gas = GASES.find((q) => q.id === this.lit)!;
      g.fillStyle = UI.text;
      g.fillText(`Light from the ${gas.name.toLowerCase()} lamp`, 40, 352);
      g.fillStyle = '#030506';
      g.fillRect(40, 374, w - 80, 200);
      for (const l of LINES[this.lit]) {
        const nm = shiftLine(l, this.step === 1 ? this.v : 0);
        g.fillStyle = nmColor(nm);
        g.fillRect(X(nm) - 3.5, 374, 7, 200);
        g.globalAlpha = 0.45;
        g.fillRect(X(nm) - 1, 278, 2, 96);
        g.globalAlpha = 1;
      }
      g.font = font(26);
      g.fillStyle = UI.mute;
      for (let nm = 400; nm <= 700; nm += 50) {
        g.fillRect(X(nm), 580, 2, 14);
        g.textAlign = 'center';
        g.fillText(String(nm), X(nm), 624);
      }
      g.textAlign = 'left';
      g.fillText('wavelength in nanometers (millionths of a millimeter)', 40, 666);
      if (this.step === 1) {
        g.textAlign = 'right';
        g.fillStyle = UI.amber;
        g.fillText(this.v === 0 ? 'lamp standing still' : `lamp moving ${this.v > 0 ? 'away' : 'toward you'} at ${Math.abs(this.v).toLocaleString('en-US')} km/s (${((Math.abs(this.v) / C_KMS) * 100).toFixed(1)}% of light speed)`, w - 40, 352);
      } else if (this.marks.size) {
        g.textAlign = 'right';
        g.fillStyle = UI.green;
        g.fillText(`marked: ${GASES.filter((q) => this.marks.has(q.id)).map((q) => q.name).join(', ')}`, w - 40, 56);
      }
    });
  }
}
