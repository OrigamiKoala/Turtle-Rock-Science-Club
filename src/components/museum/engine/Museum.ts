import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import layout from '../layout.json';
import { STATION_TEXT } from '../content';
import { STATION_CLASSES } from '../stations';
import { MAT_DEFS, RoomUniforms, TextureBank, glass, patchBaked, std, surface } from './materials';
import { Pipeline, Quality } from './pipeline';
import { RoomId, canStand, move, roomAt, standPoint } from './collision';
import { Sfx } from './sound';
import { Station } from './Station';
import { Control, Ptr, canvasTexture, disposeTree, font, roundedBox, wrapText } from './widgets';

const ROOMS = Object.keys(layout.rooms) as RoomId[];
const EYE = 1.62;
/** how far the eye opens in each room; the change between rooms is gradual, like walking in from outside */
const EXPOSURE: Record<RoomId, number> = { atrium: 0.62, matter: 1.1, life: 1.05, energy: 1.45, computing: 1.15, space: 1.6 };

export type Target = { kind: 'station' | 'case' | 'hero'; id: string; title: string };

export interface MuseumCallbacks {
  progress: (p: number, label: string) => void;
  ready: () => void;
  near: (t: Target | null) => void;
  focus: (id: string | null) => void;
  say: (text: string) => void;
  solve: (id: string, step: number) => void;
  touch: () => void;
  /** someone tried a control before making a guess */
  locked: () => void;
  room: (id: RoomId) => void;
  quality: (q: Quality) => void;
  lost: () => void;
}

interface Pose {
  p: THREE.Vector3;
  yaw: number;
  pitch: number;
  fov: number;
  /** picture shift in pixels, so the exhibit sits beside the page's panel */
  sx: number;
  sy: number;
}

const ease = (t: number) => t * t * (3 - 2 * t);

export class Museum {
  readonly renderer: THREE.WebGLRenderer;
  readonly stat = new THREE.Scene();
  readonly dyn = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(60, 1, 0.05, 90);
  readonly stations = new Map<string, Station>();
  readonly sfx = new Sfx();
  private pipe: Pipeline;
  private bank: TextureBank;
  private roomU = {} as Record<RoomId, RoomUniforms>;
  private probes: Partial<Record<RoomId, THREE.WebGLRenderTarget>> = {};
  private stationRoom = new Map<string, RoomId>();
  private spots: THREE.SpotLight[] = [];
  private raf = 0;
  private last = 0;
  private time = 0;
  private exposure = 0.2;
  private fade = 0;
  private disposed = false;
  private ready = false;
  paused = false;

  pos = new THREE.Vector3(layout.spawn.x, EYE, layout.spawn.z);
  yaw = 0;
  pitch = 0.05;
  private vel = new THREE.Vector2();
  private keys = new Set<string>();
  /** touch stick, -1..1 */
  stick = { x: 0, y: 0 };
  private walkTo: { x: number; z: number; then?: () => void; stuck: number } | null = null;
  private bob = 0;
  private stepAcc = 0;
  private room: RoomId = 'atrium';
  private nearNow: Target | null = null;

  focusId: string | null = null;
  /** controls wait while the visitor still has a guess to make */
  locked = false;
  private tween: { from: Pose; to: Pose; t: number; dur: number; done?: () => void } | null = null;
  /** window space the page covers while an exhibit is in use, in pixels */
  inset = { left: 0, top: 0, right: 0, bottom: 0 };
  private framing: Pose | null = null;
  private lookOff = new THREE.Vector2();
  private zoom = 0;
  private teleport: { x: number; z: number; yaw: number } | null = null;

  private ptr = { down: false, x: 0, y: 0, sx: 0, sy: 0, moved: false, id: -1 };
  private active: Control | null = null;
  private hovered: Control | null = null;
  private rayc = new THREE.Raycaster();
  private moon: THREE.Mesh | null = null;
  private motes: THREE.Points | null = null;
  private frameMs: number[] = [];
  private autoQ = true;
  private maxDpr = Infinity;
  private cleanup: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private base: string,
    private cb: MuseumCallbacks,
    private reduceMotion: boolean,
    quality: Quality | null,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.stat.matrixWorldAutoUpdate = false;
    this.pipe = new Pipeline(this.renderer, this.stat, this.dyn, this.cam);
    this.bank = new TextureBank(base, THREE.DefaultLoadingManager, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    const coarse = matchMedia('(pointer: coarse)').matches;
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const soft = /swiftshader|llvmpipe|software/i.test(gpu);
    this.autoQ = quality === null;
    this.pipe.quality = quality ?? (soft ? 'low' : coarse || /intel/i.test(gpu) ? 'medium' : 'high');
    for (const r of ROOMS) {
      const R = layout.rooms[r];
      this.roomU[r] = {
        uBoxMin: { value: new THREE.Vector3(R.x[0], 0, R.z[0]) },
        uBoxMax: { value: new THREE.Vector3(R.x[1], R.h + (r === 'atrium' ? 1.7 : 0), R.z[1]) },
        uProbePos: { value: new THREE.Vector3((R.x[0] + R.x[1]) / 2, r === 'atrium' ? 3 : 2, (R.z[0] + R.z[1]) / 2 + (r === 'atrium' ? -3 : r === 'space' ? 4 : 3)) },
      };
    }
    this.bind();
  }

  // ------------------------------------------------------------ loading

  async load() {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const jobs = ROOMS.flatMap((r) => [`room_${r}`, `props_${r}`]);
    const done = new Map<string, number>();
    const report = (label: string) => {
      let s = 0;
      done.forEach((v) => (s += v));
      this.cb.progress((s / (jobs.length + 8)) * 0.9, label);
    };
    const bake = (await (await fetch(this.base + 'bake.json')).json()) as Record<string, number>;
    await document.fonts.load('32px "Hedvig Letters Serif"').catch(() => undefined);
    const texDone = new Promise<void>((res) => {
      THREE.DefaultLoadingManager.onLoad = () => res();
    });
    const lm: Partial<Record<RoomId, THREE.Texture>> = {};
    for (const r of ROOMS) {
      const t = this.bank.get(`lm_${r}.webp`, false, false);
      t.channel = 1;
      t.flipY = false;
      t.anisotropy = 4;
      lm[r] = t;
    }
    const mats = new Map<string, THREE.MeshStandardMaterial>();
    const surf = (name: string, r: RoomId, mode: 'lm' | 'vl') => {
      const key = `${name}|${r}|${mode}`;
      let m = mats.get(key);
      if (!m) {
        m = surface(name, this.bank);
        if (mode === 'lm') {
          m.lightMap = lm[r]!;
          m.lightMapIntensity = 1;
        }
        patchBaked(m, mode, this.roomU[r], { floor: !!MAT_DEFS[name].floor && mode === 'lm', lmScale: bake[r] });
        m.userData.room = r;
        mats.set(key, m);
      }
      return m;
    };
    await Promise.all(
      jobs.map(async (n) => {
        const [kind, r] = n.split('_') as [string, RoomId];
        const g = await loader.loadAsync(`${this.base}${n}.glb`, (e) => {
          if (e.total) done.set(n, Math.min(0.95, e.loaded / e.total));
          report('Hanging the specimens');
        });
        done.set(n, 1);
        report('Hanging the specimens');
        g.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const src = m.material as THREE.MeshStandardMaterial;
          if (kind === 'room') {
            const mode = m.geometry.attributes.color ? 'vl' : 'lm';
            m.material = surf(src.name.replace(/\.\d+$/, ''), r, mode);
          } else {
            if (src.userData.room) return;
            // shared bounce light is already in the vertex colours; the scan's own occlusion map only darkens reflections
            src.aoMap = null;
            if (src.transparent && src.map && !/glass|lens/i.test(src.name)) {
              src.transparent = false;
              src.alphaTest = 0.45;
              src.side = THREE.DoubleSide;
            }
            src.envMapIntensity = 1;
            // the dinosaur's photographed colour is very orange once warm light is added on top
            if (src.name.startsWith('default')) src.color.setRGB(1.25, 1.45, 1.75);
            // and the pale capsule sits right under three spotlights
            if (src.name.startsWith('Default OBJ')) src.color.setScalar(0.55);
            patchBaked(src, 'vl', this.roomU[r]);
            src.userData.room = r;
          }
        });
        g.scene.name = n;
        this.stat.add(g.scene);
      }),
    );
    if (this.disposed) return;
    this.cb.progress(0.9, 'Polishing the floors');
    // The sky is a pane over the roof opening that samples a panorama by view direction. As a scene
    // background it would show through every hairline crack between walls.
    const sky = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 56),
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uSky: { value: this.bank.get('sky.webp', true) } },
        vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4( position, 1.0 ); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform sampler2D uSky; varying vec3 vP;
          void main(){ vec3 d = normalize( vP - cameraPosition );
            vec2 uv = vec2( atan( d.z, d.x ) * 0.15915494 + 0.5, asin( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989 + 0.5 );
            gl_FragColor = vec4( textureLod( uSky, uv, 0.0 ).rgb * 2.6, 1.0 ); }`,
      }),
    );
    sky.rotation.x = Math.PI / 2;
    sky.position.y = 13;
    this.stat.add(sky);
    this.stat.background = new THREE.Color(0);
    this.buildMoon();
    this.stat.updateMatrixWorld(true);
    await Promise.race([texDone, new Promise((r) => setTimeout(r, 20000))]);
    if (this.disposed) return;
    this.makeProbes();
    this.cb.progress(0.95, 'Switching on the exhibits');
    await new Promise((r) => setTimeout(r, 0));
    this.buildDynamic();
    this.resize();
    this.snapCamera();
    this.ready = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    this.cb.progress(1, '');
    this.cb.ready();
    this.cb.room('atrium');
  }

  /** One reflection probe per room, captured from the finished baked scene. */
  private makeProbes() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const dark = new THREE.Scene();
    dark.background = new THREE.Color(0x0a0a0a);
    const none = pm.fromScene(dark, 0, 0.1, 10, { size: 64 });
    const assign = (get: (r: RoomId) => THREE.Texture) =>
      this.stat.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && !Array.isArray(m) && m.userData?.room) m.envMap = get(m.userData.room);
      });
    assign(() => none.texture);
    const size = this.pipe.quality === 'low' ? 128 : 256;
    for (let pass = 0; pass < 2; pass++) {
      const next: Partial<Record<RoomId, THREE.WebGLRenderTarget>> = {};
      for (const r of ROOMS) next[r] = pm.fromScene(this.stat, 0, 0.1, 90, { size, position: this.roomU[r].uProbePos.value });
      for (const r of ROOMS) this.probes[r]?.dispose();
      this.probes = next;
      assign((r) => next[r]!.texture);
    }
    none.dispose();
    pm.dispose();
  }

  private buildMoon() {
    // The rooms are many separate faces, so rounding leaves pinholes along seams. Two dark layers hide them:
    // a thin trim where wall meets ceiling, and a core inside each wall that has a doorway.
    type Box = [w: number, h: number, d: number, x: number, y: number, z: number];
    const dark: Box[] = [];
    for (const r of ROOMS) {
      if (r === 'atrium') continue;
      const { x, z, h } = layout.rooms[r];
      const [w, d, t, y] = [x[1] - x[0], z[1] - z[0], 0.05, h - 0.02];
      const [cx, cz] = [(x[0] + x[1]) / 2, (z[0] + z[1]) / 2];
      dark.push([w, t, t, cx, y, z[0] + t / 2], [w, t, t, cx, y, z[1] - t / 2], [t, t, d, x[0] + t / 2, y, cz], [t, t, d, x[1] - t / 2, y, cz]);
    }
    const walls = new Map<string, typeof layout.doors>();
    for (const q of layout.doors) {
      const k = q.axis === 'x' ? `x${q.at[0]}` : `z${q.at[0]},${Math.sign(q.c)}`;
      walls.set(k, [...(walls.get(k) ?? []), q]);
    }
    for (const list of walls.values()) {
      const { axis, at, a, b } = list[0];
      const [A, B] = [layout.rooms[a as RoomId], layout.rooms[b as RoomId]];
      const along = axis === 'x' ? 'z' : 'x';
      const [lo, hi] = [Math.min(A[along][0], B[along][0]), Math.max(A[along][1], B[along][1])];
      const [mid, thick, H] = [(at[0] + at[1]) / 2, at[1] - at[0] - 0.1, Math.max(A.h, B.h) - 0.1];
      const put = (u0: number, u1: number, y0: number, y1: number) => {
        const [l, u, y] = [u1 - u0, (u0 + u1) / 2, (y0 + y1) / 2];
        dark.push(axis === 'x' ? [thick, y1 - y0, l, mid, y, u] : [l, y1 - y0, thick, u, y, mid]);
      };
      let from = lo;
      for (const q of [...list].sort((m, n) => m.c - n.c)) {
        put(from, q.c - q.w / 2 - 0.02, 0, H);
        put(q.c - q.w / 2 - 0.02, q.c + q.w / 2 + 0.02, q.h + 0.02, H);
        from = q.c + q.w / 2 + 0.02;
      }
      put(from, hi, 0, H);
    }
    const seams = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x060708 }), dark.length);
    dark.forEach(([w, h, d, x, y, z], i) => seams.setMatrixAt(i, new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z)));
    this.stat.add(seams);
    const M = layout.moon;
    const col = this.bank.get('moon_color.webp', true);
    const nrm = this.bank.get('moon_normal.webp', false);
    const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: col, emissiveIntensity: 1.55, roughness: 1, normalMap: nrm });
    // lit from inside: brightest where the shell faces you, softer at the rim
    mat.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float rim = saturate( dot( normal, normalize( vViewPosition ) ) );
        totalEmissiveRadiance = pow( totalEmissiveRadiance, vec3( 1.25 ) ) * mix( 0.45, 1.05, pow( rim, 0.6 ) );`,
      );
    };
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(M.r, 96, 64), mat);
    this.moon.position.set(M.x, M.y, M.z);
    this.moon.rotation.y = 0.4;
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, layout.rooms.space.h - M.y - M.r, 6), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    wire.position.set(M.x, (layout.rooms.space.h + M.y + M.r) / 2, M.z);
    this.stat.add(this.moon, wire);
    // fibre-optic stars in the space hall ceiling
    const n = 700;
    const p = new Float32Array(n * 3);
    const c = new Float32Array(n * 3);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      p.set([-11.8 + rnd() * 23.6, 8.47, -31.8 + rnd() * 16], i * 3);
      const b = Math.pow(rnd(), 4) * 5 + 0.5;
      const w = rnd();
      c.set([b * (0.8 + 0.2 * w), b * 0.9, b * (1.1 - 0.25 * w)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.stat.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, map: dotTexture(), depthWrite: false, blending: THREE.AdditiveBlending })));
  }

  private buildDynamic() {
    for (let i = 0; i < 4; i++) {
      const L = new THREE.SpotLight(0xffeedd, 0, 9, 0.62, 0.7, 1.4);
      if (i === 0) {
        L.castShadow = true;
        L.shadow.mapSize.set(1024, 1024);
        L.shadow.camera.near = 0.8;
        L.shadow.camera.far = 6;
        L.shadow.bias = -0.0004;
        L.shadow.normalBias = 0.008;
        L.shadow.radius = 5;
      }
      this.spots.push(L);
      this.dyn.add(L, L.target);
    }
    for (const s of layout.stations) {
      const Cls = STATION_CLASSES[s.id];
      const text = STATION_TEXT[s.id];
      if (!Cls) continue;
      const st = new Cls(
        {
          say: (t) => this.focusId === s.id && this.cb.say(t),
          solve: (i) => {
            this.sfx.play('good');
            this.cb.solve(s.id, i);
          },
          sfx: (x) => this.focusId === s.id && this.sfx.play(x),
          touch: () => this.focusId === s.id && this.cb.touch(),
          reduceMotion: this.reduceMotion,
        },
        { id: s.id, w: s.w, d: s.d, form: s.form },
      );
      st.root.position.set(s.x, 0, s.z);
      st.root.rotation.y = THREE.MathUtils.degToRad(s.rot);
      st.root.add(titlePanel(s, text));
      st.setStep(0);
      this.dyn.add(st.root);
      this.stations.set(s.id, st);
      this.stationRoom.set(s.id, s.room as RoomId);
    }
    const catcher = new THREE.ShadowMaterial({ opacity: 0.5 });
    for (const s of layout.stations) {
      if (s.form !== 'table' && s.form !== 'wall') continue;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(s.w - 0.02, s.d - 0.35), catcher);
      p.rotation.x = -Math.PI / 2;
      p.position.set(0, 0.9205, -0.17);
      p.receiveShadow = true;
      this.stations.get(s.id)?.root.add(p);
    }
    // glass cases, labels and lecterns
    const g = glass(0.09, 0xe8f4f2);
    const label = std('#e9e5da', 0.6);
    for (const c of layout.cases) {
      const grp = new THREE.Group();
      grp.position.set(c.x, 0, c.z);
      grp.rotation.y = THREE.MathUtils.degToRad(c.rot);
      grp.userData.room = c.room;
      if (c.glass) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(c.w - 0.02, c.glass, c.d - 0.02), g);
        b.position.y = c.base + c.glass / 2;
        b.renderOrder = 5;
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry), new THREE.LineBasicMaterial({ color: 0x9fb5b0, transparent: true, opacity: 0.35 }));
        edge.position.copy(b.position);
        grp.add(b, edge);
      }
      const plate = new THREE.Mesh(roundedBox(0.34, 0.11, 0.008, 0.002), label);
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(0.33, 0.1),
        new THREE.MeshStandardMaterial({
          roughness: 0.6,
          map: canvasTexture(660, 200, (k, w, h) => {
            k.fillStyle = '#ece8dc';
            k.fillRect(0, 0, w, h);
            k.fillStyle = '#1f3a42';
            k.textAlign = 'center';
            k.textBaseline = 'middle';
            let px = 58;
            do k.font = font(px--);
            while (k.measureText(c.title).width > w - 50);
            k.fillText(c.title, w / 2, h / 2);
          }),
        }),
      );
      plate.position.set(0, c.base - 0.12, c.d / 2 + 0.006);
      face.position.set(0, c.base - 0.12, c.d / 2 + 0.0112);
      grp.add(plate, face);
      this.dyn.add(grp);
    }
    for (const h of layout.heroes) {
      const grp = new THREE.Group();
      const lx = h.id === 'apollo' ? h.x - 2.2 : h.x + h.w / 2 - 0.5;
      const lz = h.z + h.d / 2 + (h.id === 'apollo' ? -0.35 : 0.42);
      grp.position.set(lx, 0, lz);
      grp.userData.room = h.id === 'apollo' ? 'space' : 'atrium';
      const steel = std('#1a1b1d', 0.45, 0.6);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.98, 16), steel);
      post.position.y = 0.49;
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.014, 40), steel);
      foot.position.y = 0.007;
      const top = new THREE.Group();
      top.position.y = 1.0;
      top.rotation.x = 0.62;
      const pl = new THREE.Mesh(roundedBox(0.78, 0.02, 0.5, 0.006), steel);
      const tx = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.47), new THREE.MeshStandardMaterial({ roughness: 0.55, envMapIntensity: 0.25, emissive: 0xffffff, emissiveIntensity: 0.55, color: 0x222222, emissiveMap: panelTexture(1200, 752, h.title, h.note) }));
      tx.rotation.x = -Math.PI / 2;
      tx.position.y = 0.0115;
      top.add(pl, tx);
      grp.add(post, foot, top);
      this.dyn.add(grp);
    }
    // dust in the atrium light
    const n = 260;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * 16, Math.random() * 8 + 0.3, (Math.random() - 0.5) * 26], i * 3);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.motes = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.011, color: 0xfff2d8, transparent: true, opacity: 0.35, map: dotTexture(), depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dyn.add(this.motes);

    // give everything live the reflections of the room it stands in
    for (const child of this.dyn.children) {
      let room = child.userData.room as RoomId | undefined;
      if (!room) for (const [id, st] of this.stations) if (st.root === child) room = this.stationRoom.get(id);
      this.applyProbe(child, room ?? 'atrium');
    }
    this.dyn.environment = this.probes.atrium!.texture;
  }

  /** Stations call this through the scene for parts they create later. */
  applyProbe(root: THREE.Object3D, room: RoomId) {
    const tex = this.probes[room]?.texture;
    if (!tex) return;
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && !Array.isArray(m) && m.isMeshStandardMaterial && !m.envMap) {
        m.envMap = tex;
        m.envMapIntensity *= room === 'atrium' ? 0.8 : 1.6;
      }
    });
  }

  // ------------------------------------------------------------ frame

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = now - this.last;
    this.last = now;
    if (this.paused || document.hidden) return;
    try {
      this.tick(Math.min(raw / 1000, 0.05));
      this.watchSpeed(raw);
    } catch (e) {
      console.error('museum frame', e);
    }
  };

  /** Advance and draw one frame. The test hook calls this directly. */
  tick(dt: number) {
    this.time += dt;
    const t = this.time;
    if (this.teleport) {
      this.fade -= dt * 4.5;
      if (this.fade <= 0) {
        this.fade = 0;
        this.pos.set(this.teleport.x, EYE, this.teleport.z);
        this.yaw = this.teleport.yaw;
        this.pitch = -0.04;
        this.teleport = null;
        this.vel.set(0, 0);
        this.snapCamera();
      }
    } else this.fade = Math.min(1, this.fade + dt * 1.8);

    if (this.tween) {
      const w = this.tween;
      w.t = Math.min(1, w.t + dt / w.dur);
      const k = ease(w.t);
      this.cam.position.lerpVectors(w.from.p, w.to.p, k);
      let dy = w.to.yaw - w.from.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.setCam(w.from.yaw + dy * k, w.from.pitch + (w.to.pitch - w.from.pitch) * k, w.from.fov + (w.to.fov - w.from.fov) * k, w.from.sx + (w.to.sx - w.from.sx) * k, w.from.sy + (w.to.sy - w.from.sy) * k);
      if (w.t >= 1) {
        const d = w.done;
        this.tween = null;
        d?.();
      }
    } else if (this.focusId) {
      const f = this.focusPose(this.focusId);
      this.cam.position.copy(f.p);
      this.setCam(f.yaw + this.lookOff.x, f.pitch + this.lookOff.y, f.fov - this.zoom, f.sx, f.sy);
    } else this.walk(dt);

    this.updateNear();
    const room = roomAt(this.cam.position.x, this.cam.position.z);
    if (room !== this.room) {
      this.room = room;
      this.cb.room(room);
    }
    this.exposure += (EXPOSURE[room] - this.exposure) * (1 - Math.exp(-dt * 1.6));
    this.placeLights(dt);
    if (this.moon) {
      this.moon.rotation.y = 0.4 + t * 0.006;
      this.moon.updateMatrixWorld();
    }
    if (this.motes && !this.reduceMotion) {
      this.motes.visible = room === 'atrium';
      this.motes.position.set(Math.sin(t * 0.05) * 0.4, Math.sin(t * 0.03) * 0.25, Math.cos(t * 0.04) * 0.4);
    }
    for (const [id, s] of this.stations) {
      const r = this.stationRoom.get(id)!;
      const d = Math.hypot(s.root.position.x - this.cam.position.x, s.root.position.z - this.cam.position.z);
      s.root.visible = r === room || d < 17;
      if (r === room || d < 9) s.update(dt, t, id === this.focusId);
    }
    for (const c of this.dyn.children) if (c.userData.room) c.visible = c.userData.room === room || c.position.distanceTo(this.cam.position) < 14;
    this.renderer.info.reset();
    this.pipe.render(this.exposure, this.fade);
  }

  private setCam(yaw: number, pitch: number, fov: number, sx = 0, sy = 0) {
    this.cam.rotation.set(pitch, yaw, 0, 'YXZ');
    const v = this.cam.view;
    if (Math.abs(this.cam.fov - fov) > 0.01 || Math.abs((v?.enabled ? -v.offsetX : 0) - sx) > 0.3 || Math.abs((v?.enabled ? v.offsetY : 0) - sy) > 0.3) {
      this.cam.fov = fov;
      const w = this.canvas.clientWidth || 2;
      const h = this.canvas.clientHeight || 2;
      if (sx || sy) this.cam.setViewOffset(w, h, -sx, sy, w, h);
      else this.cam.clearViewOffset();
      this.cam.updateProjectionMatrix();
    }
    this.cam.updateMatrixWorld();
  }
  private baseFov() {
    // hold the horizontal view roughly steady on tall phone screens
    const a = this.cam.aspect;
    return a >= 1.2 ? 58 : Math.min(84, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(33)) / a)));
  }
  private snapCamera() {
    this.cam.position.copy(this.pos);
    this.setCam(this.yaw, this.pitch, this.baseFov());
  }

  private walk(dt: number) {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - this.stick.y;
    let s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + this.stick.x;
    const turn = (k.has('ArrowLeft') || k.has('KeyQ') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    this.yaw += turn * dt * 1.7;
    let speed = k.has('ShiftLeft') || k.has('ShiftRight') ? 4.4 : 2.5;
    if (f || s) this.walkTo = null;
    if (this.walkTo) {
      const dx = this.walkTo.x - this.pos.x;
      const dz = this.walkTo.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.12 || this.walkTo.stuck > 0.5) {
        const then = this.walkTo.then;
        this.walkTo = null;
        then?.();
      } else {
        const ang = Math.atan2(-dx, -dz);
        const rel = ang - this.yaw;
        f = Math.cos(rel);
        s = -Math.sin(rel);
        speed = Math.min(2.9, d * 3 + 0.4);
      }
    }
    const len = Math.max(1, Math.hypot(f, s));
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const tx = ((-sin * f + cos * s) / len) * speed;
    const tz = ((-cos * f - sin * s) / len) * speed;
    const a = 1 - Math.exp(-dt * 9);
    this.vel.x += (tx - this.vel.x) * a;
    this.vel.y += (tz - this.vel.y) * a;
    const [nx, nz] = move(this.pos.x, this.pos.z, this.vel.x * dt, this.vel.y * dt);
    const went = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    if (this.walkTo && went < speed * dt * 0.25) this.walkTo.stuck += dt;
    this.pos.x = nx;
    this.pos.z = nz;
    this.stepAcc += went;
    if (this.stepAcc > 0.78) {
      this.stepAcc = 0;
      this.sfx.step(this.room === 'atrium' || this.room === 'space');
    }
    this.bob += went * 8;
    const v = Math.min(1, Math.hypot(this.vel.x, this.vel.y) / 2.5);
    this.cam.position.set(this.pos.x, EYE + (this.reduceMotion ? 0 : Math.sin(this.bob) * 0.011 * v), this.pos.z);
    this.setCam(this.yaw, this.pitch, this.baseFov());
  }

  /** The live exhibits near you get real lights; the nearest one casts shadows. */
  private placeLights(dt: number) {
    const near = layout.stations
      .filter((s) => s.room === this.room)
      .map((s) => ({ s, d: this.focusId === s.id ? -1 : Math.hypot(s.x - this.cam.position.x, s.z - this.cam.position.z) }))
      .sort((a, b) => a.d - b.d);
    this.spots.forEach((L, i) => {
      const n = near[i];
      const want = n ? (this.room === 'atrium' ? 34 : this.room === 'energy' || this.room === 'space' ? 30 : 40) : 0;
      if (n && L.userData.id !== n.s.id) {
        L.userData.id = n.s.id;
        const a = THREE.MathUtils.degToRad(n.s.rot);
        const lx = -0.7;
        const lz = n.s.form === 'ring' ? 0.5 : 0.95;
        L.position.set(n.s.x + lx * Math.cos(a) + lz * Math.sin(a), n.s.form === 'ring' ? 5 : 3.7, n.s.z - lx * Math.sin(a) + lz * Math.cos(a));
        L.target.position.set(n.s.x, 0.95, n.s.z);
        L.angle = n.s.form === 'ring' ? 0.55 : 0.62;
        L.shadow.camera.far = 6.5;
        L.target.updateMatrixWorld();
        if (i > 0) L.intensity = 0;
      }
      L.intensity += (want - L.intensity) * (i === 0 ? 1 : 1 - Math.exp(-dt * 6));
    });
  }

  private watchSpeed(ms: number) {
    if (!this.autoQ || !this.ready || ms > 500) return;
    this.frameMs.push(ms);
    if (this.frameMs.length < 90) return;
    const s = [...this.frameMs].sort((a, b) => a - b)[45];
    this.frameMs = [];
    if (s > 26) {
      if (this.pipe.quality === 'high') this.setQuality('medium', true);
      else if (this.pipe.quality === 'medium') this.setQuality('low', true);
      else if (this.maxDpr > 0.6) {
        this.maxDpr = Math.max(0.6, Math.min(this.maxDpr, 1) - 0.2);
        this.resize();
      }
    }
  }

  setQuality(q: Quality, auto = false) {
    if (!auto) {
      this.autoQ = false;
      this.maxDpr = Infinity;
    }
    this.frameMs = [];
    this.pipe.quality = q;
    this.resize();
    this.cb.quality(q);
  }
  get quality() {
    return this.pipe.quality;
  }

  resize = () => {
    const w = this.canvas.clientWidth || 2;
    const h = this.canvas.clientHeight || 2;
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.pipe.configure(this.pipe.quality, w, h, this.maxDpr);
    this.reframe();
  };

  // ------------------------------------------------------------ what is in front of you

  private updateNear() {
    let best: Target | null = null;
    if (!this.focusId && !this.tween && this.ready) {
      let bs = 0.45;
      const fx = -Math.sin(this.yaw);
      const fz = -Math.cos(this.yaw);
      const look = (x: number, z: number, hx: number, hz: number, reach: number, t: () => Target) => {
        // distance to the footprint, not the centre, so long tables work from either end
        const px = THREE.MathUtils.clamp(this.pos.x, x - hx, x + hx);
        const pz = THREE.MathUtils.clamp(this.pos.z, z - hz, z + hz);
        const d = Math.hypot(px - this.pos.x, pz - this.pos.z);
        if (d > reach) return;
        const cx = (px + x) / 2 - this.pos.x;
        const cz = (pz + z) / 2 - this.pos.z;
        const c = (cx * fx + cz * fz) / (Math.hypot(cx, cz) || 1);
        const score = c - d * 0.18;
        if (score > bs) {
          bs = score;
          best = t();
        }
      };
      const box = (o: { w: number; d: number; rot: number }) => (Math.abs(o.rot) === 90 ? [o.d / 2, o.w / 2] : [o.w / 2, o.d / 2]);
      for (const s of layout.stations) look(s.x, s.z, box(s)[0], box(s)[1], 1.9, () => ({ kind: 'station', id: s.id, title: STATION_TEXT[s.id]?.title ?? s.id }));
      for (const c of layout.cases) look(c.x, c.z, box(c)[0], box(c)[1], 1.5, () => ({ kind: 'case', id: c.prop, title: c.title }));
      for (const h of layout.heroes) look(h.x, h.z, h.w / 2, h.d / 2, 1.6, () => ({ kind: 'hero', id: h.id, title: h.title }));
    }
    const b = best as Target | null;
    if (b?.id !== this.nearNow?.id) {
      this.nearNow = b;
      this.cb.near(b);
    }
  }

  // ------------------------------------------------------------ stations

  /**
   * Backs away along the exhibit's own viewing line until every control and screen fits in the
   * part of the window the page leaves free, then slides the picture to the middle of that part.
   */
  private focusPose(id: string): Pose {
    if (this.framing) return this.framing;
    const s = this.stations.get(id)!;
    s.root.updateMatrixWorld(true);
    const e0 = new THREE.Vector3(...s.view.eye).applyMatrix4(s.root.matrixWorld);
    const l = new THREE.Vector3(...s.view.look).applyMatrix4(s.root.matrixWorld);
    const d = l.clone().sub(e0);
    const dist = d.length();
    d.normalize();
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    const pts = s.fit.map((p) => new THREE.Vector3(...p).applyMatrix4(s.root.matrixWorld));
    const box = new THREE.Box3();
    const add = (o: THREE.Object3D) => {
      box.setFromObject(o);
      if (box.isEmpty()) return;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
    };
    for (const c of s.controls) for (const h of c.hits) if (h.visible) add(h);
    s.root.traverse((o) => o.userData.fit && o.visible && add(o));
    const w = this.canvas.clientWidth || 2;
    const h = this.canvas.clientHeight || 2;
    const { left, top, right, bottom } = this.inset;
    const fov = this.baseFov();
    const px = h / 2 / Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')).invert();
    const e = new THREE.Vector3();
    const v = new THREE.Vector3();
    let out: Pose | null = null;
    for (let k = 0.62; k < 3; k += 0.02) {
      e.copy(l).addScaledVector(d, -dist * k);
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      let behind = false;
      for (const p of pts) {
        v.copy(p).sub(e).applyQuaternion(q);
        if (v.z > -0.15) behind = true;
        const X = (v.x / -v.z) * px;
        const Y = (v.y / -v.z) * px;
        x0 = Math.min(x0, X);
        x1 = Math.max(x1, X);
        y0 = Math.min(y0, Y);
        y1 = Math.max(y1, Y);
      }
      if (behind) continue;
      const pad = 1.06;
      if ((x1 - x0) * pad <= w - left - right && (y1 - y0) * pad <= h - top - bottom) {
        out = { p: e.clone(), yaw, pitch, fov, sx: left + (w - left - right) / 2 - w / 2 - (x0 + x1) / 2, sy: h / 2 - top - (h - top - bottom) / 2 - (y0 + y1) / 2 };
        break;
      }
    }
    this.framing = out ?? { p: e.clone(), yaw, pitch, fov, sx: 0, sy: 0 };
    return this.framing;
  }
  /** Something on the table appeared or the window changed: glide to the new best view. */
  reframe() {
    if (!this.focusId) return;
    const from = this.pose();
    this.framing = null;
    this.tween = { from, to: this.focusPose(this.focusId), t: 0, dur: this.reduceMotion ? 0.01 : 0.5 };
  }
  private pose(): Pose {
    const v = this.cam.view;
    return { p: this.cam.position.clone(), yaw: this.cam.rotation.y, pitch: this.cam.rotation.x, fov: this.cam.fov, sx: v?.enabled ? -v.offsetX : 0, sy: v?.enabled ? v.offsetY : 0 };
  }

  focus(id: string) {
    const s = this.stations.get(id);
    if (!s || this.focusId === id) return;
    if (this.focusId) this.stations.get(this.focusId)?.onLeave();
    this.walkTo = null;
    this.focusId = id;
    this.lookOff.set(0, 0);
    this.zoom = 0;
    // the page puts the exhibit in the right step first, so the framing sees what will be on the table
    s.onEnter();
    this.cb.focus(id);
    this.framing = null;
    this.tween = { from: this.pose(), to: this.focusPose(id), t: 0, dur: this.reduceMotion ? 0.01 : 0.85 };
  }

  leave() {
    if (!this.focusId) return;
    const L = layout.stations.find((s) => s.id === this.focusId)!;
    const s = this.stations.get(this.focusId)!;
    s.onLeave();
    this.release();
    this.setHover(null);
    // step back to a legal standing spot in front of the exhibit
    let sp = standPoint(L, 0.95);
    for (let g = 0.95; g < 2 && !canStand(sp.x, sp.z); g += 0.1) sp = standPoint(L, g);
    this.focusId = null;
    this.pos.set(sp.x, EYE, sp.z);
    this.yaw = sp.yaw;
    this.pitch = -0.12;
    this.vel.set(0, 0);
    this.tween = { from: this.pose(), to: { p: this.pos.clone(), yaw: sp.yaw, pitch: this.pitch, fov: this.baseFov(), sx: 0, sy: 0 }, t: 0, dur: this.reduceMotion ? 0.01 : 0.6 };
    this.cb.focus(null);
  }

  /** Jump to an exhibit from the map. */
  goTo(id: string) {
    const L = layout.stations.find((s) => s.id === id) ?? layout.cases.find((c) => c.prop === id);
    const H = layout.heroes.find((h) => h.id === id);
    let sp: { x: number; z: number; yaw: number };
    if (L) {
      const far = 'prop' in L ? 1.1 : 1.7;
      sp = standPoint(L, far);
      for (let g = far; g > 0.5 && !canStand(sp.x, sp.z); g -= 0.1) sp = standPoint(L, g);
    } else if (H) sp = { x: H.x, z: H.z + H.d / 2 + 1.8, yaw: 0 };
    else return;
    if (this.focusId) {
      this.stations.get(this.focusId)?.onLeave();
      this.focusId = null;
      this.cb.focus(null);
    }
    this.tween = null;
    this.walkTo = null;
    this.teleport = sp;
  }

  /** Run a control from the page's button list. */
  useControl(id: string, how: 'press' | 1 | -1) {
    const s = this.focusId ? this.stations.get(this.focusId) : null;
    const c = s?.controls.find((x) => x.id === id);
    if (!c || this.locked || (c.enabled && !c.enabled())) return;
    if (how === 'press') c.press?.();
    else c.nudge?.(how);
    this.cb.touch();
  }

  // ------------------------------------------------------------ input

  private bind() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as unknown as EventListener, o);
      this.cleanup.push(() => t.removeEventListener(k, f as unknown as EventListener, o));
    };
    on(c, 'pointerdown', (e: PointerEvent) => this.onDown(e));
    on(c, 'pointermove', (e: PointerEvent) => this.onMove(e));
    on(c, 'pointerup', (e: PointerEvent) => this.onUp(e));
    on(c, 'pointercancel', (e: PointerEvent) => {
      this.active?.up?.(this.makePtr(e));
      this.release();
    });
    on(c, 'wheel', (e: WheelEvent) => {
      if (!this.focusId) return;
      e.preventDefault();
      this.zoom = THREE.MathUtils.clamp(this.zoom - e.deltaY * 0.02, -8, 34);
    }, { passive: false });
    on(c, 'webglcontextlost', (e: Event) => {
      e.preventDefault();
      this.paused = true;
      this.cb.lost();
    });
    on(window, 'keydown', (e: KeyboardEvent) => this.onKey(e, true));
    on(window, 'keyup', (e: KeyboardEvent) => this.onKey(e, false));
    on(window, 'blur', () => this.keys.clear());
    const ro = new ResizeObserver(() => this.ready && this.resize());
    ro.observe(c);
    this.cleanup.push(() => ro.disconnect());
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const el = e.target as HTMLElement | null;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if (this.paused) return;
    if (this.focusId) {
      if (down && e.code === 'Escape') return this.leave();
      // let the page's own buttons keep Space and Enter
      if (el && el.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
      if (!this.locked && this.stations.get(this.focusId)!.onKey(e.code, down)) e.preventDefault();
      return;
    }
    if (down) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^Arrow|^Space$/.test(e.code)) e.preventDefault();
      this.keys.add(e.code);
    } else this.keys.delete(e.code);
  }

  private makePtr(e: PointerEvent): Ptr {
    const r = this.canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    this.rayc.setFromCamera(new THREE.Vector2((px / r.width) * 2 - 1, 1 - (py / r.height) * 2), this.cam);
    return { ray: this.rayc.ray, px, py, dx: px - this.ptr.x, dy: py - this.ptr.y, camera: this.cam, size: { w: r.width, h: r.height } };
  }
  private pick(): Control | null {
    const s = this.focusId ? this.stations.get(this.focusId) : null;
    if (!s) return null;
    let best: Control | null = null;
    let bd = Infinity;
    for (const c of s.controls) {
      if (c.enabled && !c.enabled()) continue;
      for (const h of c.hits) {
        if (!h.visible) continue;
        const hit = this.rayc.intersectObject(h, true)[0];
        if (hit && hit.distance < bd) {
          bd = hit.distance;
          best = c;
        }
      }
    }
    return best;
  }
  private setHover(c: Control | null) {
    if (c === this.hovered) return;
    this.hovered?.hover?.(false);
    this.hovered = c;
    c?.hover?.(true);
    this.canvas.style.cursor = c ? (c.cursor ?? 'pointer') : this.focusId ? 'default' : 'grab';
  }
  private release() {
    this.ptr.down = false;
    this.active = null;
  }

  private onDown(e: PointerEvent) {
    if (!this.ready || this.paused || this.ptr.down) return;
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    const p = this.makePtr(e);
    this.ptr = { down: true, x: p.px, y: p.py, sx: p.px, sy: p.py, moved: false, id: e.pointerId };
    this.canvas.setPointerCapture(e.pointerId);
    if (this.focusId) {
      const c = this.pick();
      if (c && this.locked) this.cb.locked();
      else if (c) {
        this.active = c;
        this.setHover(c);
        c.down?.(p);
      }
    }
  }
  private onMove(e: PointerEvent) {
    if (!this.ready || this.paused) return;
    if (this.ptr.down && e.pointerId !== this.ptr.id) return;
    const p = this.makePtr(e);
    if (!this.ptr.down) {
      this.setHover(this.pick());
      return;
    }
    if (Math.hypot(p.px - this.ptr.sx, p.py - this.ptr.sy) > 6) this.ptr.moved = true;
    if (this.active) this.active.drag?.(p);
    else if (this.focusId) {
      this.lookOff.x = THREE.MathUtils.clamp(this.lookOff.x + p.dx * 0.0022, -0.7, 0.7);
      this.lookOff.y = THREE.MathUtils.clamp(this.lookOff.y + p.dy * 0.0022, -0.4, 0.5);
    } else {
      const k = 0.0042 * (this.cam.fov / 58);
      this.yaw += p.dx * k;
      this.pitch = THREE.MathUtils.clamp(this.pitch + p.dy * k, -1.2, 1.25);
    }
    this.ptr.x = p.px;
    this.ptr.y = p.py;
  }
  private onUp(e: PointerEvent) {
    if (!this.ptr.down || e.pointerId !== this.ptr.id) return;
    const p = this.makePtr(e);
    const c = this.active;
    const moved = this.ptr.moved;
    this.release();
    if (c) {
      c.up?.(p);
      if (!c.drag && c.press) {
        if (this.pick() === c) c.press();
      } else if (!moved && c.drag && c.press) c.press();
      return;
    }
    if (!moved && !this.focusId && !this.paused && !this.tween) this.clickWorld();
  }

  /** Click an exhibit to use it, or a patch of floor to walk there. */
  private clickWorld() {
    const ray = this.rayc.ray;
    const box = new THREE.Box3();
    const at = new THREE.Vector3();
    let best: { id: string; d: number } | null = null;
    for (const s of layout.stations) {
      const q = Math.abs(s.rot) === 90;
      box.min.set(s.x - (q ? s.d : s.w) / 2, 0, s.z - (q ? s.w : s.d) / 2);
      box.max.set(s.x + (q ? s.d : s.w) / 2, s.form === 'wall' ? 2.6 : s.form === 'arcade' ? 1.9 : 1.5, s.z + (q ? s.w : s.d) / 2);
      if (ray.intersectBox(box, at)) {
        const d = at.distanceTo(ray.origin);
        if (d < 7 && (!best || d < best.d)) best = { id: s.id, d };
      }
    }
    if (best && roomAt(this.pos.x, this.pos.z) === this.stationRoom.get(best.id)) return this.focus(best.id);
    if (ray.direction.y < -0.02) {
      const k = -ray.origin.y / ray.direction.y;
      const x = ray.origin.x + ray.direction.x * k;
      const z = ray.origin.z + ray.direction.z * k;
      if (k < 26) this.walkTo = { x, z, stuck: 0 };
    }
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.keys.clear();
    this.release();
  }

  get stats() {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries, programs: i.programs?.length, quality: this.quality };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    disposeTree(this.dyn);
    disposeTree(this.stat);
    this.stat.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      m?.map?.dispose();
      m?.normalMap?.dispose();
      m?.roughnessMap?.dispose();
    });
    Object.values(this.probes).forEach((p) => p?.dispose());
    this.bank.dispose();
    this.pipe.dispose();
    this.sfx.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

let dotTex: THREE.CanvasTexture | null = null;
function dotTexture() {
  dotTex ??= canvasTexture(32, 32, (g) => {
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
  });
  return dotTex;
}

/** Printed graphic panel: cream type on the site's deep teal. */
function panelTexture(w: number, h: number, title: string, body: string, foot?: string) {
  return canvasTexture(w, h, (g) => {
    g.fillStyle = '#16292f';
    g.fillRect(0, 0, w, h);
    const m = w * 0.075;
    g.fillStyle = '#6cc24a';
    g.fillRect(m, m, w * 0.12, h * 0.008 + 3);
    g.fillStyle = '#fbf7ec';
    g.textBaseline = 'top';
    let px = w * 0.105;
    g.font = font(px);
    while (g.measureText(title).width > (w - m * 2) * (h > w ? 1.9 : 1)) g.font = font((px -= 2));
    let y = wrapText(g, title, m, m + h * 0.035 + 14, w - m * 2, px * 1.12) + px * 0.35;
    let bp = w * (h > w ? 0.062 : 0.05);
    g.fillStyle = '#d5ddd8';
    g.font = font(bp);
    y = wrapText(g, body, m, y, w - m * 2, bp * 1.42);
    if (foot) {
      bp = w * 0.048;
      g.font = font(bp);
      g.fillStyle = '#8fe07a';
      wrapText(g, foot, m, h - m - bp * 1.4, w - m * 2, bp * 1.4);
    }
  });
}

function titlePanel(s: (typeof layout.stations)[number], text: { title: string; ask: string } | undefined): THREE.Object3D {
  const g = new THREE.Group();
  if (!text || s.form === 'arcade') return g;
  const mk = (w: number, h: number, tex: THREE.Texture) =>
    new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.55, envMapIntensity: 0.25, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.6 }));
  if (s.form === 'table') {
    const p = mk(0.56, 1.03, panelTexture(700, 1288, text.title, text.ask));
    p.position.set(-s.w / 2 - 0.42, 1.085, s.d / 2 - 0.12 + 0.0265);
    g.add(p);
  } else if (s.form === 'wall') {
    const w = 0.62;
    const p = mk(w, 1.18, panelTexture(700, 1332, text.title, text.ask));
    p.position.set(-s.w / 2 + 0.06 + w / 2, 1.88, -s.d / 2 + 0.088);
    g.add(p);
  } else {
    const top = new THREE.Group();
    top.position.set(-1.75, 0.99, 2.25);
    top.rotation.set(0.62, 0, 0);
    const steel = std('#1a1b1d', 0.45, 0.6);
    const b = new THREE.Mesh(roundedBox(0.62, 0.02, 0.44, 0.006), steel);
    const p = mk(0.59, 0.41, panelTexture(1000, 695, text.title, text.ask));
    p.rotation.x = -Math.PI / 2;
    p.position.y = 0.0115;
    top.add(b, p);
    g.add(top);
  }
  return g;
}
