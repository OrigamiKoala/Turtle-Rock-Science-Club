import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { planar } from './materials';

export type Quality = 'low' | 'medium' | 'high';

/** Draws the baked museum, then the live exhibits over it into the same buffer. */
class TwoScenePass extends Pass {
  constructor(
    private a: THREE.Scene,
    private b: THREE.Scene,
    private cam: THREE.Camera,
  ) {
    super();
    this.needsSwap = false;
  }
  render(r: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const ac = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.renderToScreen ? null : read);
    r.clear();
    r.render(this.a, this.cam);
    r.render(this.b, this.cam);
    r.autoClear = ac;
  }
}

/** Exposure, film-like tone curve, slight vignette, and dither so dark walls don't band. */
class GradePass extends Pass {
  mat = new THREE.RawShaderMaterial({
    uniforms: { tDiffuse: { value: null }, toneMappingExposure: { value: 1 }, uFade: { value: 1 }, uSeed: { value: 0 } },
    vertexShader: `precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`,
    fragmentShader: `precision highp float; uniform sampler2D tDiffuse; uniform float uFade, uSeed; varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      float h( vec2 p ){ return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) + uSeed ) * 43758.5453 ); }
      void main(){
        vec3 c = max( texture2D( tDiffuse, vUv ).rgb, 0.0 );
        vec2 q = vUv - 0.5; c *= 1.0 - dot( q, q ) * 0.42;
        c = AgXToneMapping( c );
        float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
        c = mix( vec3( l ), c, 1.22 );
        c = pow( max( c, 0.0 ), vec3( 1.16 ) ) * 1.07;
        c = sRGBTransferOETF( vec4( c, 1.0 ) ).rgb * uFade;
        c += ( h( gl_FragCoord.xy ) - 0.5 ) / 200.0;
        gl_FragColor = vec4( c, 1.0 );
      }`,
    depthTest: false,
    depthWrite: false,
  });
  private quad = new FullScreenQuad(this.mat);
  render(r: THREE.WebGLRenderer, w: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    this.mat.uniforms.tDiffuse.value = read.texture;
    r.setRenderTarget(this.renderToScreen ? null : w);
    this.quad.render(r);
  }
  dispose() {
    this.mat.dispose();
    this.quad.dispose();
  }
}

export class Pipeline {
  composer!: EffectComposer;
  grade = new GradePass();
  private bloom: UnrealBloomPass | null = null;
  private rt!: THREE.WebGLRenderTarget;
  private refl: THREE.WebGLRenderTarget | null = null;
  private mirrorCam = new THREE.PerspectiveCamera();
  quality: Quality = 'medium';
  private w = 2;
  private h = 2;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private stat: THREE.Scene,
    private dyn: THREE.Scene,
    private cam: THREE.PerspectiveCamera,
  ) {}

  configure(q: Quality, w: number, h: number, maxDpr = Infinity) {
    this.quality = q;
    this.w = w;
    this.h = h;
    const dpr = Math.min(window.devicePixelRatio || 1, q === 'low' ? 1 : q === 'medium' ? 1.25 : 1.75, maxDpr);
    this.disposeTargets();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const W = Math.floor(w * dpr);
    const H = Math.floor(h * dpr);
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q === 'low' ? 2 : 4 });
    this.composer = new EffectComposer(this.renderer, this.rt);
    this.composer.setPixelRatio(1);
    this.composer.setSize(W, H);
    this.composer.addPass(new TwoScenePass(this.stat, this.dyn, this.cam));
    if (q !== 'low') {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.16, 0.6, 1.4);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(this.grade);
    if (q === 'high') {
      this.refl = new THREE.WebGLRenderTarget(Math.floor(W / 2), Math.floor(H / 2), {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      });
      planar.uRefl.value = this.refl.texture;
    }
    planar.uReflOn.value = 0;
  }

  private mirror() {
    const c = this.cam;
    const m = this.mirrorCam;
    const pos = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(c.matrixWorld);
    m.position.set(pos.x, -pos.y, pos.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(pos.x + dir.x, -pos.y - dir.y, pos.z + dir.z);
    m.near = c.near;
    m.far = c.far;
    m.updateMatrixWorld();
    m.projectionMatrix.copy(c.projectionMatrix);
    planar.uReflMat.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);
    // cut away everything below the floor (Lengyel's oblique near plane)
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0).applyMatrix4(m.matrixWorldInverse);
    const cp = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const e = m.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cp.multiplyScalar(2 / cp.dot(q));
    e[2] = cp.x;
    e[6] = cp.y;
    e[10] = cp.z + 1 - 0.003;
    e[14] = cp.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
  }

  render(exposure: number, fade: number) {
    this.grade.mat.uniforms.toneMappingExposure.value = exposure;
    this.grade.mat.uniforms.uFade.value = fade;
    this.grade.mat.uniforms.uSeed.value = (this.grade.mat.uniforms.uSeed.value + 1.7) % 61;
    if (this.refl) {
      this.mirror();
      planar.uReflOn.value = 0;
      planar.uRefl.value = null;
      const r = this.renderer;
      const sh = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      const ac = r.autoClear;
      r.autoClear = false;
      r.setRenderTarget(this.refl);
      r.clear();
      r.render(this.stat, this.mirrorCam);
      r.render(this.dyn, this.mirrorCam);
      r.setRenderTarget(null);
      r.autoClear = ac;
      r.shadowMap.autoUpdate = sh;
      planar.uRefl.value = this.refl.texture;
      planar.uReflOn.value = 1;
    }
    this.composer.render();
  }

  get dpr() {
    return this.renderer.getPixelRatio();
  }
  get dims() {
    return [this.w, this.h];
  }

  private disposeTargets() {
    this.bloom?.dispose();
    this.bloom = null;
    this.refl?.dispose();
    this.refl = null;
    this.rt?.dispose();
    this.composer?.dispose();
  }
  dispose() {
    this.disposeTargets();
    this.grade.dispose();
    planar.uRefl.value = null;
    planar.uReflOn.value = 0;
  }
}
