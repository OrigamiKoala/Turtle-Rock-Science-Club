/**
 * Museum verification script. Exits non-zero on any failure.
 * Run: npm run test:museum
 */
import { existsSync, readFileSync } from 'node:fs';
import layout from '../src/components/museum/layout.json' with { type: 'json' };
import { canStand, standPoint, roomAt, RADIUS } from '../src/components/museum/engine/collision.ts';
import { STATION_TEXT } from '../src/components/museum/content.ts';
import * as S from '../src/components/museum/sims.ts';
import { STAGES, stageAt, kmsToAu } from '../src/components/slingshot/stages.ts';
import { simulate } from '../src/components/slingshot/physics.ts';

let failed = 0;
const ok = (cond, desc, extra = '') => {
  if (!cond) failed++;
  console[cond ? 'log' : 'error'](`${cond ? 'PASS' : 'FAIL'} ${desc}${extra !== '' ? '  ' + extra : ''}`);
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const D = Math.PI / 180;

console.log('=== [1/5] The building can be walked ===');
{
  // flood fill from the entrance on a 10 cm grid
  const G = 0.1;
  const key = (i, j) => i * 10007 + j;
  const seen = new Set();
  const q = [[Math.round(layout.spawn.x / G), Math.round(layout.spawn.z / G)]];
  ok(canStand(layout.spawn.x, layout.spawn.z), 'the visitor starts on clear floor');
  seen.add(key(...q[0]));
  while (q.length) {
    const [i, j] = q.pop();
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(i + a, j + b);
      if (seen.has(k) || !canStand((i + a) * G, (j + b) * G)) continue;
      seen.add(k);
      q.push([i + a, j + b]);
    }
  }
  const reach = (p) => {
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (seen.has(key(Math.round(p.x / G) + a, Math.round(p.z / G) + b))) return true;
    return false;
  };
  for (const s of layout.stations) {
    const p = standPoint(s);
    ok(canStand(p.x, p.z) && reach(p), `can walk up to "${s.id}"`);
    ok(roomAt(s.x, s.z) === s.room, `"${s.id}" is in the room it says`, s.room);
  }
  for (const c of layout.cases) ok(reach(standPoint(c)), `can walk up to the case "${c.prop}"`);
  ok(new Set([...seen].map((k) => roomAt((Math.round(k / 10007)) * G, 0))).size > 0 && seen.size > 20000, 'walkable cells', seen.size);
  for (let a = 0; a < layout.stations.length; a++)
    for (let b = a + 1; b < layout.stations.length; b++) {
      const [p, r] = [layout.stations[a], layout.stations[b]];
      if (Math.hypot(p.x - r.x, p.z - r.z) < 2.5 + RADIUS) ok(false, `${p.id} and ${r.id} are too close`);
    }
}

console.log('=== [2/5] Every light, rover and reaction puzzle has an answer, and is not solved already ===');
const spin = (p, rots) => p.optics.map((o, i) => (p.turn.includes(i) ? { ...o, rot: rots[p.turn.indexOf(i)] } : o));
S.LIGHT_PUZZLES.forEach((p, n) => {
  ok(!S.runLight(p).solved, `light ${n + 1} starts unsolved`);
  let hits = 0;
  if (p.turn.length === 1) for (let a = 0; a < 360; a += 0.5) hits += S.runLight(p, spin(p, [a])).solved ? 1 : 0;
  else for (let a = 30; a < 60; a++) for (let b = 120; b < 150; b++) hits += S.runLight(p, spin(p, [a, b])).solved ? 1 : 0;
  ok(hits > 0, `light ${n + 1} can be solved`, `${hits} settings`);
});
ok(S.runLight(S.LIGHT_PUZZLES[1], spin(S.LIGHT_PUZZLES[1], [150])).solved, 'hint "about 150°" works for the slab');
ok([23, 23.5, 24, 24.5, 25].some((a) => S.runLight(S.LIGHT_PUZZLES[2], spin(S.LIGHT_PUZZLES[2], [a])).solved), 'hint "about 24°" works for the prism');
{
  // a parallel-sided block shifts the beam but keeps its direction; blue bends more than red
  const { optics, src } = S.LIGHT_PUZZLES[1];
  const out = S.traceLight(src, 650, [{ ...optics[0], rot: 120 }], S.LIGHT_BOUND);
  const pts = out.pts ?? out.points;
  const [a, b] = pts.slice(-2);
  ok(near(a[1] ?? a.y, b[1] ?? b.y, 1e-6), 'light leaves a parallel block in the direction it came in');
  ok(S.glassIndex(450) > S.glassIndex(530) && S.glassIndex(530) > S.glassIndex(650), 'glass slows blue more than green, green more than red');
}
['FRFFFLFFRF', 'FLFR', 'FFRFFRFFLFFL'].forEach((prog, i) => {
  const m = S.ROVER_MAPS[i];
  ok(prog.length <= m.slots && S.runRover(m, [...prog]).ok, `rover ${i + 1} is solvable in its ${m.slots} slots`, prog);
  ok(!S.runRover(m, [...'FFFFFFFF'].slice(0, m.slots)).ok, `rover ${i + 1} is not solved by driving straight`);
});
[[[4, 2], 4], [[2, 6], 4], [[3, 6], 3]].forEach(([amt, made], i) => {
  const o = S.react(S.REACTIONS[i], amt);
  ok(S.REACTION_GOALS[i](amt, o) && o.made[0] === made, `reaction ${i + 1}: the hinted amounts work`, amt.join(' + '));
  ok(!S.REACTION_GOALS[i]([amt[0] + 1, amt[1]], S.react(S.REACTIONS[i], [amt[0] + 1, amt[1]])), `reaction ${i + 1}: one extra leaves something over`);
});
ok(S.react(S.REACTIONS[0], [4, 4]).made[0] === 4, 'prediction: 4 H₂ and 4 O₂ make 4 waters');

console.log('=== [3/5] The physics matches known values ===');
ok(near(S.swingTurn(90) * 23.934, 360, 0.01), 'at the pole the swing turns 360° in one sidereal day');
ok(near(S.swingTurn(0), 0, 1e-9), 'at the equator it does not turn');
ok(near(S.hoursPerTurn(34), 42.8, 0.3), 'at 34° one turn takes about 43 hours', S.hoursPerTurn(34).toFixed(1));
ok(S.swingTurn(-34) < 0, 'south of the equator it turns the other way');
ok(near(S.gapToKm(S.shakeGap(123)), 123, 1e-6) && near(S.shakeGap(100), 13.19, 0.05), '100 km gives a gap of about 13 s');
{
  const [A, B, C, Dd] = S.BEAMS.map((b) => S.beamHeight(b.q ?? b.charge, 40));
  ok(Math.sign(A) === -Math.sign(C) && near(Math.abs(A), Math.abs(C), 1e-9) && near(B, 0, 1e-12), 'beams A and C mirror each other and B flies straight');
  ok(A > 0 && C < 0, 'with a positive top plate, electrons rise and protons sink');
  ok(Math.abs(S.beamHeight(-1, 92) - S.BEAM_GOAL) < 0.017, 'the target ring is within reach of the dial', '+92 V');
  ok([0.5, 0.8, 1.12].every((x) => S.beamAt(-1, 60, x) > S.beamAt(-1, 60, x - 0.1)) && near(S.beamAt(1, 60, S.TUBE.plateL + S.TUBE.drift), S.beamHeight(1, 60), 1e-9), 'the drawn path ends where the height says');
  ok(near(Dd / C, 2, 0.03), 'beam D bends twice as far as C', (Dd / C).toFixed(3));
}
ok(near(S.shiftLine(656.28, 3000), 662.85, 0.05), 'hydrogen red line shifts right for a source moving away');
{
  const last = (r) => r[r.length - 1];
  const noFox = S.runIsland({ grass: 80, rabbits: 20, foxes: 0 }, 40);
  const top = Math.max(...noFox.map((p) => p.rabbits));
  ok(top > 110 && Math.min(...noFox.slice(noFox.findIndex((p) => p.rabbits === top)).map((p) => p.rabbits)) < top / 4, 'no foxes: rabbits boom, then crash', top.toFixed(0));
  const r = S.runIsland({ grass: 80, rabbits: 40, foxes: 10 }, 40);
  ok(Math.max(...r.map((p) => p.rabbits)) <= 110 && last(r).rabbits > 1 && last(r).foxes > 1, 'hint "40 rabbits and 10 foxes" keeps all three alive');
}
{
  let teal = 0;
  const rnd = S.seeded(5);
  for (let i = 0; i < 4000; i++) teal += S.isTeal(S.pup('Bb', 'Bb', rnd)) ? 1 : 0;
  ok(near(teal / 4000, 0.75, 0.03), 'two carriers have about 3 in 4 teal pups', (teal / 4000).toFixed(3));
}
{
  const fly = (st, deg, k, m = 0) => {
    const q = stageAt(st, m / 12);
    return q.evaluate(simulate(q.world, q.makeLaunch(deg * D, kmsToAu(k))), kmsToAu(k), [], m / 12).done;
  };
  ok(fly(STAGES[0], 0, 30), 'hint for the first launch works', '0°, 30 km/s');
  ok(fly(STAGES[2], 85, 1.2), 'hint for Jupiter works', '85°, 1.2 km/s');
  ok([4.25, 4.5, 5, 5.5].every((m) => fly(STAGES[4], 0, 8.9, m)), 'there is a launch window at full fuel', '4.25 to 5.5 months');
}

console.log('=== [4/5] Words and hints follow the teaching rules ===');
ok(layout.stations.every((s) => STATION_TEXT[s.id]) && Object.keys(STATION_TEXT).length === layout.stations.length, 'every table has its text', `${layout.stations.length} tables`);
for (const [id, t] of Object.entries(STATION_TEXT)) {
  const bad = [];
  let known = '';
  const uses = (txt, i, what) => {
    for (const w of t.terms) if (new RegExp(`\\b${w}`, 'i').test(txt) && !new RegExp(`\\b${w}`, 'i').test(known)) bad.push(`${what} ${i + 1} says "${w}" too early`);
  };
  uses(t.title + ' ' + t.ask, 0, 'sign');
  t.steps.forEach((s, i) => {
    uses([s.goal, ...s.hints, s.predict?.q ?? '', ...(s.predict?.options ?? [])].join(' '), i, 'puzzle');
    known += ' ' + s.after;
    if (!s.hints[0].trim().endsWith('?') && !s.hints[0].includes('?')) bad.push(`hint 1 of puzzle ${i + 1} is not a question`);
    if (!s.hints[1].includes('?') && !/how|which|what/i.test(s.hints[1])) bad.push(`hint 2 of puzzle ${i + 1} is not a question`);
    if (s.hints[2].includes('?')) bad.push(`hint 3 of puzzle ${i + 1} should be an action`);
    if (s.predict && !(s.predict.right in s.predict.options)) bad.push(`puzzle ${i + 1} has no right option`);
    for (const line of [s.goal, ...s.hints, s.after])
      for (const sen of line.split(/(?<=[.?])\s+/)) if (sen.split(/\s+/).length > 26) bad.push(`long sentence: ${sen}`);
    if (/!/.test(s.goal + s.after + s.hints.join(''))) bad.push('exclamation mark');
  });
  ok(!bad.length, `"${id}" text`, bad.join('; '));
}

console.log('=== [5/5] Files the page loads exist ===');
{
  const need = ['bake.json', 'sky.webp', 'moon_color.webp', 'moon_normal.webp', ...Object.keys(layout.rooms).flatMap((r) => [`lm_${r}.webp`, `room_${r}.glb`, `props_${r}.glb`])];
  const mats = JSON.parse(readFileSync(new URL('../src/components/museum/materials.json', import.meta.url)));
  for (const m of Object.values(mats)) if (m.tex) need.push(...(m.flat ? ['n'] : ['d', 'n']).map((k) => `tex/${m.tex}_${k}.webp`), ...(m.roughMap ? [`tex/${m.tex}_r.webp`] : []));
  const miss = [...new Set(need)].filter((f) => !existsSync(new URL(`../public/museum/${f}`, import.meta.url)));
  ok(!miss.length, 'all baked rooms, props and textures are in public/museum', miss.join(', '));
  for (const t of Object.values(STATION_TEXT)) for (const f of t.full) if (f.kind === 'frame') ok(existsSync(new URL(`../public/${f.url}`, import.meta.url)), `full game file ${f.url}`);
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll museum checks passed');
process.exit(failed ? 1 : 0);
