import { std } from '../engine/materials';
import { Station, StationHost, StationSpec } from '../engine/Station';
import { Screen, font, mesh, roundedBox } from '../engine/widgets';
import { swingTurn } from '../sims';
import { D2R, THREE, UI, V, ball, clear, rod } from './parts';

const TOPY = 10.4;
const BOB_Y = 0.5;
const PIN_R = 1.42;
const AMP = 1.62;
const PINS = 36;
const PERIOD = 2 * Math.PI * Math.sqrt((TOPY - BOB_Y) / 9.81);

/** A Foucault pendulum. The swing runs in real time; only the turning of the floor is sped up. */
export class Pendulum extends Station {
  private lat = 34;
  private rate = 0;
  private hours = 0;
  private turned = 0;
  private ph = 0;
  private amp = 0;
  private going = false;
  private bob = new THREE.Group();
  private wire: THREE.Mesh;
  private pins: { o: THREE.Group; a: number; fall: number; dir: number }[] = [];
  private down = 0;
  private screen = new Screen(0.44, 0.3, 900, 614, 1.05);
  private kLat;
  private kRate;
  private won = false;

  constructor(h: StationHost, s: StationSpec) {
    super(h, s);
    this.view = { eye: [1.2, 2.2, 3.75], look: [0.62, 0.72, 0] };
    this.fit = [[-1.75, 0.6, 0], [1.6, 0.6, 0], [0, 0.2, -1.3], [0, 0.6, 1.6]];
    const brass = new THREE.MeshPhysicalMaterial({ color: '#c99a45', roughness: 0.14, metalness: 1, clearcoat: 0.4 });
    this.bob.add(ball(0.17, brass, 0, 0, 0, 64), rod(0.02, 0.07, brass, 0, 0.19, 0), mesh(new THREE.ConeGeometry(0.02, 0.12, 24), brass, 0, -0.2, 0));
    this.bob.children[2].rotation.x = Math.PI;
    // A flat ribbon that turns to face the viewer. A round cable is thinner than a pixel from the next room,
    // and its edge-on faces get such poor depth values that it shows through walls.
    this.wire = new THREE.Mesh(new THREE.PlaneGeometry(0.007, 1), std('#d9dcdd', 0.3, 0.9));
    this.wire.onBeforeRender = (_r, _s, cam) => {
      const y = V(0, 1, 0).applyQuaternion(this.wire.getWorldQuaternion(new THREE.Quaternion()));
      const at = this.wire.getWorldPosition(V(0, 0, 0));
      const to = cam.getWorldPosition(V(0, 0, 0)).sub(at);
      const x = V(0, 0, 0).crossVectors(y, to).normalize();
      this.wire.matrixWorld.makeBasis(x, y, V(0, 0, 0).crossVectors(x, y)).scale(V(1, this.wire.scale.y, 1)).setPosition(at);
    };
    this.wire.castShadow = false;
    this.root.add(this.bob, this.wire, rod(0.16, 0.05, std('#24272a', 0.4, 0.7), 0, TOPY + 0.02, 0));
    const pm = std('#f0ebdc', 0.35);
    const tip = std('#c5402f', 0.35);
    for (let i = 0; i < PINS; i++) {
      const a = (i / PINS) * Math.PI * 2;
      const o = new THREE.Group();
      o.position.set(PIN_R * Math.cos(a), 0.03, PIN_R * Math.sin(a));
      o.rotation.y = -a;
      const p = new THREE.Group();
      p.add(rod(0.011, 0.25, pm, 0, 0.125, 0, 0.008, 16), ball(0.013, tip, 0, 0.255, 0, 16));
      o.add(p);
      this.root.add(o);
      this.pins.push({ o: p, a, fall: 0, dir: 0 });
    }
    // degree marks on the pit floor
    const mk = std('#a8895a', 0.4, 0.8);
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const m = mesh(new THREE.BoxGeometry(i % 6 ? 0.05 : 0.12, 0.002, 0.006), mk, 1.7 * Math.cos(a), 0.0315, 1.7 * Math.sin(a));
      m.rotation.y = -a;
      this.root.add(m);
    }
    this.deck.position.set(1.75, 1.0, 2.25);
    this.deck.rotation.x = 0.5;
    const steel = std('#1a1b1d', 0.45, 0.6);
    this.deck.add(mesh(roundedBox(0.72, 0.024, 0.3, 0.006), std('#d8d5cc', 0.5), 0, -0.013, 0));
    this.screen.mesh.position.set(1.75, 1.3, 2.06);
    this.screen.mesh.rotation.x = -0.22;
    this.root.add(this.screen.mesh, rod(0.012, 0.16, steel, 1.75, 1.08, 2.04));
    this.button(-0.25, { id: 'swing', label: 'Swing', text: 'Swing', color: '#4fae3b', press: () => this.start() });
    this.kLat = this.knob(0, { id: 'place', label: 'Place on Earth', text: 'Place', min: -90, max: 90, step: 2, get: () => this.lat, set: (v) => v !== this.lat && ((this.lat = v), this.fresh()), fmt: (v) => (v === 0 ? '0°, the equator' : `${Math.abs(v)}° ${v > 0 ? 'north' : 'south'}`) });
    this.kRate = this.knob(0.23, { id: 'hours', label: 'Speed up the hours', text: 'Hours', min: 0, max: 1, step: 0.1, get: () => this.rate, set: (v) => (this.rate = v), fmt: (v) => (v ? `${v.toFixed(1)} hours each second` : 'real time') });
  }
  setStep(i: number) {
    this.step = i;
    this.won = false;
    this.lat = 34;
    this.rate = 0;
    this.kLat.sync();
    this.kRate.sync();
    this.fresh();
  }
  private fresh() {
    this.hours = 0;
    this.turned = 0;
    this.down = 0;
    this.pins.forEach((p) => ((p.fall = 0), (p.dir = 0)));
    this.paint();
  }
  private start() {
    this.fresh();
    this.going = true;
    this.ph = 0;
    this.amp = AMP;
    this.host.sfx('soft');
  }
  private angle() {
    return (20 + this.turned) * D2R;
  }
  private lastPaint = 0;
  private told = 0;
  update(dt: number, _t: number, active: boolean) {
    // between visitors it keeps swinging gently, as a real one does
    if (!this.going) this.amp = Math.min(this.host.reduceMotion ? 0.3 : 1.2, this.amp + dt * 0.1);
    this.ph += (dt * 2 * Math.PI) / PERIOD;
    const r = this.amp * Math.cos(this.ph);
    if (this.going) {
      const dh = active ? (this.rate || 1 / 3600) * dt : dt / 3600;
      this.hours += dh;
      this.turned += swingTurn(this.lat) * dh;
    }
    const a = this.angle();
    const L = TOPY - BOB_Y;
    const y = TOPY - Math.sqrt(L * L - r * r);
    this.bob.position.set(r * Math.cos(a), y, r * Math.sin(a));
    const c = V(0, TOPY, 0);
    this.wire.position.copy(this.bob.position).add(c).multiplyScalar(0.5);
    const d = c.clone().sub(this.bob.position);
    this.wire.scale.y = d.length();
    this.wire.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    this.bob.quaternion.copy(this.wire.quaternion);
    const out = Math.abs(r) > PIN_R - 0.17;
    if (this.going && out) {
      const side = (r > 0 ? a : a + Math.PI) % (2 * Math.PI);
      for (const p of this.pins) {
        if (p.dir) continue;
        let q = side - p.a;
        q = Math.atan2(Math.sin(q), Math.cos(q));
        if (Math.abs(q) * PIN_R < 0.13) {
          p.dir = 1;
          this.down++;
          this.host.sfx('thud');
          this.paint();
        }
      }
    }
    for (const p of this.pins) {
      if (p.dir && p.fall < 1) p.fall = Math.min(1, p.fall + dt * 2.6);
      p.o.rotation.z = -Math.PI * 0.488 * p.fall * p.fall;
    }
    if (this.going && Math.abs(this.hours - this.lastPaint) > 0.1) this.paint();
    if (!this.going || this.won) return;
    const day = Math.floor(this.hours / 24);
    if (this.step === 0 && this.down >= 5) this.win(`In ${this.hours.toFixed(1)} hours the line turned ${Math.abs(this.turned).toFixed(0)}°.`);
    else if (this.step === 1 && Math.abs(this.lat) <= 2 && this.hours >= 6) this.win(`After six hours the line has turned ${Math.abs(this.turned).toFixed(1)}°.`);
    else if (this.step === 2 && Math.abs(this.lat) >= 88 && Math.abs(this.turned) >= 360) this.win(`One whole turn took ${this.hours.toFixed(1)} hours.`);
    else if (this.step === 1 && this.hours >= 6 && this.told !== this.lat) {
      this.told = this.lat;
      this.host.say(`Here the line turned ${Math.abs(this.turned).toFixed(0)}° in six hours.`);
    } else if (this.step === 2 && day >= 1 && this.told !== this.lat) {
      this.told = this.lat;
      this.host.say(`In 24 hours here the line turned ${Math.abs(this.turned).toFixed(0)}°, not a whole turn of 360°.`);
    }
  }
  private win(t: string) {
    this.won = true;
    this.host.say(t);
    this.paint();
    this.solve();
  }
  private paint() {
    this.lastPaint = this.hours;
    this.screen.paint((g, w, h) => {
      clear(g, w, h);
      // the Earth from the side, tilted a little toward us, with the place marked
      const cx = 215;
      const cy = 300;
      const R = 170;
      const k = g.createRadialGradient(cx - 60, cy - 70, 20, cx, cy, R);
      k.addColorStop(0, '#3f8fb5');
      k.addColorStop(1, '#0d2c44');
      g.fillStyle = k;
      g.beginPath();
      g.arc(cx, cy, R, 0, 7);
      g.fill();
      const tilt = 0.35;
      const ring = (la: number, col: string, lw: number) => {
        const rr = R * Math.cos(la * D2R);
        const yy = cy - R * Math.sin(la * D2R) * Math.cos(tilt);
        g.strokeStyle = col;
        g.lineWidth = lw;
        g.beginPath();
        g.ellipse(cx, yy, Math.max(1, rr), Math.max(1, rr * Math.sin(tilt)), 0, 0, Math.PI);
        g.stroke();
      };
      for (const q of [-60, -30, 0, 30, 60]) ring(q, 'rgba(255,255,255,.22)', 2);
      ring(this.lat, UI.amber, 6);
      const la = this.lat * D2R;
      g.fillStyle = UI.amber;
      g.beginPath();
      g.arc(cx, cy - R * Math.sin(la) * Math.cos(tilt) + R * Math.cos(la) * Math.sin(tilt), 13, 0, 7);
      g.fill();
      g.strokeStyle = UI.mute;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx, cy - R * Math.cos(tilt) - 4);
      g.lineTo(cx, cy - R - 40);
      g.stroke();
      const line = (a: string, b: string, i: number) => {
        g.font = font(34);
        g.fillStyle = UI.mute;
        g.fillText(a, 450, 80 + i * 140);
        g.font = font(62);
        g.fillStyle = UI.text;
        g.fillText(b, 450, 146 + i * 140);
      };
      line('Place', this.lat ? `${Math.abs(this.lat)}° ${this.lat > 0 ? 'north' : 'south'}` : 'equator', 0);
      line('Time passed', `${this.hours.toFixed(1)} hours`, 1);
      line('Line has turned', `${Math.abs(this.turned).toFixed(0)}°`, 2);
      line('Pins down', String(this.down), 3);
    });
  }
}
