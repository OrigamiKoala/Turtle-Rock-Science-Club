import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { mesh } from '../engine/widgets';

export { THREE };
export const UI = { bg: '#0b1417', panel: '#13211f', text: '#e8efe9', mute: '#8ba3a0', green: '#8fe07a', amber: '#ffc857', red: '#ff7a5c', blue: '#7ab8ff', grid: '#22373a' };

export const D2R = Math.PI / 180;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = THREE.MathUtils.clamp;

const SPHERES = new Map<string, THREE.SphereGeometry>();
export function ball(r: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 32) {
  const k = `${r}:${seg}`;
  if (!SPHERES.has(k)) SPHERES.set(k, new THREE.SphereGeometry(r, seg, Math.round(seg * 0.66)));
  return mesh(SPHERES.get(k)!, m, x, y, z);
}
export const rod = (r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, r2 = r, seg = 32) => mesh(new THREE.CylinderGeometry(r2, r, h, seg), m, x, y, z);

const UP = V(0, 1, 0);
const tmp = V();
/** stretch a unit-height cylinder between two points */
export function span(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  tmp.subVectors(b, a);
  const l = Math.max(1e-5, tmp.length());
  o.position.addVectors(a, b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l));
  o.scale.set(o.scale.x, l, o.scale.z);
}

/** A glowing line with real thickness that can change shape. */
export class Trail {
  line: Line2;
  mat: LineMaterial;
  constructor(color: THREE.ColorRepresentation, width = 0.004, opacity = 1, dashed = false) {
    this.mat = new LineMaterial({ color, linewidth: width, worldUnits: true, transparent: opacity < 1, opacity, dashed, dashSize: 0.018, gapSize: 0.016 });
    this.line = new Line2(new LineGeometry(), this.mat);
    this.line.visible = false;
    this.line.frustumCulled = false;
  }
  set(pts: THREE.Vector3[]) {
    this.line.visible = pts.length > 1;
    if (pts.length < 2) return;
    this.line.geometry.dispose();
    this.line.geometry = new LineGeometry().setPositions(pts.flatMap((p) => [p.x, p.y, p.z])) as LineGeometry;
    if (this.mat.dashed) this.line.computeLineDistances();
  }
}
export const circlePts = (r: number, y = 0, cx = 0, cz = 0, n = 128) =>
  Array.from({ length: n + 1 }, (_, i) => V(cx + r * Math.cos((i / n) * 2 * Math.PI), y, cz + r * Math.sin((i / n) * 2 * Math.PI)));

/** Arrow made of a rod and a cone, pointing along +y with length 1 before scaling. */
export function arrow(m: THREE.Material, r = 0.006) {
  const g = new THREE.Group();
  const shaft = rod(r, 1, m, 0, 0.5, 0);
  const tip = mesh(new THREE.ConeGeometry(r * 2.6, r * 6, 24), m);
  g.add(shaft, tip);
  const set = (from: THREE.Vector3, dir: THREE.Vector3, len: number) => {
    g.visible = len > 0.004;
    g.position.copy(from);
    g.quaternion.setFromUnitVectors(UP, tmp.copy(dir).normalize());
    shaft.scale.y = Math.max(0.001, len);
    shaft.position.y = len / 2;
    tip.position.y = len + r * 3;
  };
  return { group: g, set };
}

export function clear(g: CanvasRenderingContext2D, w: number, h: number, color = UI.bg) {
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
}

/** Draw a few series against a shared axis. */
export function plot(
  g: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  xr: [number, number],
  yr: [number, number],
  series: { pts: [number, number][]; color: string; w?: number }[],
) {
  g.strokeStyle = UI.grid;
  g.lineWidth = 2;
  g.strokeRect(box.x, box.y, box.w, box.h);
  const X = (v: number) => box.x + ((v - xr[0]) / (xr[1] - xr[0])) * box.w;
  const Y = (v: number) => box.y + box.h - ((v - yr[0]) / (yr[1] - yr[0])) * box.h;
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  for (const s of series) {
    g.strokeStyle = s.color;
    g.lineWidth = s.w ?? 5;
    g.lineJoin = 'round';
    g.beginPath();
    s.pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
    g.stroke();
  }
  g.restore();
  return { X, Y };
}

/** rough color of a wavelength, for screens and lamps */
export function nmColor(nm: number): string {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm < 440) [r, b] = [(440 - nm) / 60, 1];
  else if (nm < 490) [g, b] = [(nm - 440) / 50, 1];
  else if (nm < 510) [g, b] = [1, (510 - nm) / 20];
  else if (nm < 580) [r, g] = [(nm - 510) / 70, 1];
  else if (nm < 645) [r, g] = [1, (645 - nm) / 65];
  else r = 1;
  const f = nm < 420 ? 0.35 + (0.65 * (nm - 380)) / 40 : nm > 700 ? 0.35 + (0.65 * (780 - nm)) / 80 : 1;
  const q = (v: number) => Math.round(255 * Math.pow(clamp(v * clamp(f, 0.3, 1), 0, 1), 0.8));
  return `rgb(${q(r)},${q(g)},${q(b)})`;
}
