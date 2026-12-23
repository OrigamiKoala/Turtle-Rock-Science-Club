import * as THREE from 'three';
import matDefs from '../materials.json';

/**
 * Static surfaces carry lighting that was path-traced offline (scripts/museum/build.py):
 * walls and floors in lightmaps, furniture and specimens in a vertex colour. These
 * materials read that light instead of doing it in real time. Reflections come from
 * a probe per room, corrected for the room's box, plus a mirrored render on floors.
 */

export interface MatDef {
  tex?: string;
  m?: number;
  tint: string;
  rough: number;
  metal?: number;
  roughMap?: boolean;
  normal?: number;
  floor?: boolean;
  flat?: boolean;
  emit?: string;
  emitPower?: number;
  /** brightness on screen, when it should differ from the light it gives in the bake */
  show?: number;
}
export const MAT_DEFS = matDefs as Record<string, MatDef>;
/** mean of each roughness map, so `rough` in materials.json is the average you see */
const ROUGH_MEAN: Record<string, number> = {
  terrazzo: 0.283,
  concrete_floor_worn_001: 0.541,
  herringbone_parquet: 0.098,
  granite_tile: 0.543,
};

export interface RoomUniforms {
  uBoxMin: { value: THREE.Vector3 };
  uBoxMax: { value: THREE.Vector3 };
  uProbePos: { value: THREE.Vector3 };
}

export const planar = {
  uRefl: { value: null as THREE.Texture | null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 0 },
};

const envChunk = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
  'vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );',
  `vec3 invR = 1.0 / ( reflectVec + vec3( 1e-6 ) );
			vec3 tA = ( uBoxMax - vWPos ) * invR, tB = ( uBoxMin - vWPos ) * invR;
			vec3 tM = max( tA, tB );
			float tHit = max( min( min( tM.x, tM.y ), tM.z ), 0.0 );
			reflectVec = normalize( vWPos + reflectVec * tHit - uProbePos );
			vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );`,
);

type Mode = 'lm' | 'vl';

/** Largest irradiance the 8-bit vertex colours can hold (see build.py). */
const VL_MAX = 16;

export function patchBaked(
  mat: THREE.MeshStandardMaterial,
  mode: Mode,
  room: RoomUniforms,
  opts: { floor?: boolean; lmScale?: number } = {},
) {
  mat.defines = { ...(mat.defines ?? {}), BAKED: 1 };
  if (opts.floor) mat.defines.PLANAR = 1;
  mat.vertexColors = mode === 'vl';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, room, planar, { uLmScale: { value: opts.lmScale ?? 1 } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    const bakedE =
      mode === 'lm'
        ? 'vec3 lmc = texture2D( lightMap, vLightMapUv ).rgb; vec3 bakedE = lmc * lmc * uLmScale * PI;'
        : `vec3 bakedE = vColor.rgb * vColor.rgb * ${VL_MAX.toFixed(1)} * PI;`;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
uniform vec3 uBoxMin, uBoxMax, uProbePos;
uniform float uLmScale;
uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflOn;`,
      )
      .replace('#include <color_fragment>', '')
      .replace('#include <envmap_physical_pars_fragment>', envChunk)
      .replace(
        '#include <lights_fragment_maps>',
        `${bakedE}
irradiance += bakedE;
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	float bakedLum = dot( bakedE, vec3( 0.2126, 0.7152, 0.0722 ) );
	vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	float specOcc = mix( 0.12, 1.0, clamp( bakedLum * 2.2, 0.0, 1.0 ) );
	#ifdef PLANAR
		if ( uReflOn > 0.5 ) {
			vec4 rp = uReflMat * vec4( vWPos, 1.0 );
			vec3 wn = transformDirectionByInverseViewMatrix( normal, viewMatrix );
			vec2 ruv = rp.xy / rp.w + wn.xz * 0.035;
			float lod = clamp( material.roughness * 9.0, 0.0, 5.0 );
			vec3 pr = textureLod( uRefl, ruv, lod ).rgb * 0.5
				+ textureLod( uRefl, ruv + vec2( 0.0, 0.008 * material.roughness ), lod + 0.6 ).rgb * 0.5;
			iblRadiance = min( pr, vec3( 24.0 ) );
			specOcc = 1.0;
		}
	#endif
	radiance += iblRadiance * specOcc;
#endif`,
      );
  };
  mat.customProgramCacheKey = () => `baked-${mode}-${opts.floor ? 1 : 0}`;
}

export class TextureBank {
  private loader: THREE.TextureLoader;
  private cache = new Map<string, THREE.Texture>();
  constructor(
    private base: string,
    manager: THREE.LoadingManager,
    private aniso: number,
  ) {
    this.loader = new THREE.TextureLoader(manager);
  }
  get(file: string, srgb: boolean, repeat = true): THREE.Texture {
    const hit = this.cache.get(file);
    if (hit) return hit;
    const t = this.loader.load(this.base + file);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = this.aniso;
    this.cache.set(file, t);
    return t;
  }
  dispose() {
    this.cache.forEach((t) => t.dispose());
  }
}

/** Builds the runtime material for a named surface from materials.json. */
export function surface(name: string, bank: TextureBank): THREE.MeshStandardMaterial {
  const d = MAT_DEFS[name];
  const mat = new THREE.MeshStandardMaterial({ color: d.tint, roughness: d.rough, metalness: d.metal ?? 0 });
  mat.name = name;
  if (d.tex) {
    if (!d.flat) mat.map = bank.get(`tex/${d.tex}_d.webp`, true);
    mat.normalMap = bank.get(`tex/${d.tex}_n.webp`, false);
    mat.normalScale.setScalar(d.normal ?? 1);
    if (d.roughMap) {
      mat.roughnessMap = bank.get(`tex/${d.tex}_r.webp`, false);
      mat.roughness = d.rough / (ROUGH_MEAN[d.tex] ?? 1);
    }
  }
  if (d.emit) {
    mat.emissive.set(d.emit);
    mat.emissiveIntensity = d.show ?? d.emitPower ?? 1;
    mat.color.set('#000');
  }
  return mat;
}

// ---- materials for the live exhibits ----

export const std = (color: THREE.ColorRepresentation, roughness = 0.5, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const glow = (color: THREE.ColorRepresentation, power = 3) =>
  new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: power, roughness: 0.6 });

/** Thin clear glass that costs no extra render pass. */
export const glass = (opacity = 0.12, tint: THREE.ColorRepresentation = 0xdfeeee) =>
  new THREE.MeshPhysicalMaterial({
    color: tint,
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    specularIntensity: 1,
    envMapIntensity: 1.4,
  });

export const liquid = (color: THREE.ColorRepresentation, opacity = 0.62) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, transparent: true, opacity, depthWrite: false });
