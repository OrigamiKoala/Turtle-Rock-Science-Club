import * as THREE from 'three';
import { Control, Ptr, knob, pushButton, slider } from './widgets';

export type Sound = 'click' | 'tick' | 'good' | 'soft' | 'thud' | 'zap' | 'drop';

export interface StationHost {
  /** short line under the goal; what just happened, never the answer */
  say: (text: string) => void;
  /** this step's goal is met */
  solve: (step: number) => void;
  sfx: (s: Sound) => void;
  /** the page's control list is out of date */
  touch: () => void;
  reduceMotion: boolean;
}

export interface StationSpec {
  id: string;
  w: number;
  d: number;
  form: string;
}

/** y of the table top */
export const TOP = 0.92;
/** halls with dark table tops need light lettering */
const DARK = ['slingshot', 'starlight', 'lightbender', 'circuits', 'deflector'];

export abstract class Station {
  /** x right, y up, z toward the visitor; origin on the floor under the middle of the table */
  root = new THREE.Group();
  /** the sloped strip along the front edge: x right, y out of the surface, z toward the visitor */
  deck = new THREE.Group();
  controls: Control[] = [];
  step = 0;
  /** eye and look-at while the station is in use, in root's frame */
  view: { eye: [number, number, number]; look: [number, number, number] };
  /** extra points that must stay in the picture, besides the controls and screens */
  fit: [number, number, number][] = [];
  protected ink: string;

  constructor(
    public host: StationHost,
    public spec: StationSpec,
  ) {
    const { w, d, form } = spec;
    void w;
    this.ink = DARK.includes(spec.id) ? '#e4e2da' : '#1d2224';
    this.deck.position.set(0, 0.861, d / 2 - 0.17);
    this.deck.rotation.x = Math.atan2(0.12, 0.34);
    this.root.add(this.deck);
    this.view = form === 'table' ? { eye: [0, 1.95, d / 2 + 0.62], look: [0, 0.9, 0] } : { eye: [0, 1.68, d / 2 + 0.72], look: [0, 1.14, -d / 2] };
  }

  /** put the exhibit in the starting state for a step */
  abstract setStep(i: number): void;
  /** every frame while someone can see it */
  update(_dt: number, _t: number, _active: boolean): void {}
  onEnter(): void {}
  onLeave(): void {}
  onKey(_code: string, _down: boolean): boolean {
    return false;
  }

  protected solve() {
    this.host.solve(this.step);
  }

  protected button(x: number, o: Parameters<typeof pushButton>[0], z = 0) {
    const b = pushButton({ ink: this.ink, ...o, press: () => (this.host.sfx('click'), o.press(), this.host.touch()) });
    b.group.position.set(x, 0, z);
    this.deck.add(b.group);
    this.controls.push(b.control);
    return b;
  }
  protected knob(x: number, o: Parameters<typeof knob>[0], z = 0) {
    let last = NaN;
    const k = knob({
      ink: this.ink,
      ...o,
      set: (v) => {
        o.set(v);
        if (v !== last) {
          last = v;
          this.host.sfx('tick');
          this.host.touch();
        }
      },
    });
    k.group.position.set(x, 0, z);
    this.deck.add(k.group);
    this.controls.push(k.control);
    return k;
  }
  protected slider(x: number, o: Parameters<typeof slider>[0], z = 0) {
    const s = slider({ ink: this.ink, ...o, set: (v) => (o.set(v), this.host.touch()) });
    s.group.position.set(x, 0, z);
    this.deck.add(s.group);
    this.controls.push(s.control);
    return s;
  }
}

export type { Ptr, Control };
