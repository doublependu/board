// Toon materials, the outline and the rewind's time-warp grade, from Sky Arena Chess. Every patched material shares one set of
// uniforms, so the wind, the clock and the rewind look update every shader at once.
import { MeshToonMaterial, MeshBasicMaterial, DataTexture, RedFormat, NearestFilter, Color, BackSide } from 'three';

export const globalUniforms = {
  uTime: { value: 0 },
  uWind: { value: 0 }, // current gust strength 0..1
  uWindDir: { value: [1, 0, -0.3] },
  uTimeWarp: { value: 0 } // 0..1 rewind look (desaturate + sepia)
};

const WARP_CHUNK = /* glsl */`
  {
    vec3 c = gl_FragColor.rgb;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 sepia = vec3(l * 1.07 + 0.03, l * 0.93 + 0.01, l * 0.72);
    gl_FragColor.rgb = mix(c, sepia, uTimeWarp * 0.85);
  }
`;

export const WARP_GLSL = { decl: 'uniform float uTimeWarp;', apply: WARP_CHUNK };

/** Adds the global time-warp grade to a built-in material (no extra render pass needed) */
export function patchWarp(material, extraKey = '') {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.uTimeWarp = globalUniforms.uTimeWarp;
    shader.fragmentShader = 'uniform float uTimeWarp;\n' + shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\n' + WARP_CHUNK
    );
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => 'warp' + extraKey + (prevKey && prev ? prevKey() : '');
  return material;
}

let toonRamp = null;
export function getToonRamp() {
  if (toonRamp) return toonRamp;
  const data = new Uint8Array([70, 135, 195, 255]);
  toonRamp = new DataTexture(data, data.length, 1, RedFormat);
  toonRamp.minFilter = toonRamp.magFilter = NearestFilter;
  toonRamp.generateMipmaps = false;
  toonRamp.needsUpdate = true;
  return toonRamp;
}

export const OUTLINE_COLOR = new Color('#1a1222');

/** Rim light (fresnel) on top of toon shading, so dark pieces read against the board */
function patchRim(material, strength, color, key) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = { value: strength };
    shader.uniforms.uRimColor = { value: color };
    shader.fragmentShader = 'uniform float uRim;\nuniform vec3 uRimColor;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), -normal) * -1.0 + 0.0, 0.0, 1.0), 3.0);
       outgoingLight += uRimColor * rim * uRim;
       #include <opaque_fragment>`
    );
  };
  material.customProgramCacheKey = () => 'rim' + key;
}

/**
 * A piece's toon material: `color` the body, `rim` how much fresnel light, `map` an optional label texture (Xiangqi's characters,
 * a king's crown). Cloned per piece so a hit can flash it through `emissive`.
 */
export function createPieceMaterial({ color = '#f4e8d2', rim = 0.25, rimColor = '#fff1d6', map = null, vertexColors = false } = {}) {
  const m = new MeshToonMaterial({ color: new Color(color), gradientMap: getToonRamp(), map, vertexColors });
  patchRim(m, rim, new Color(rimColor), map ? 'm' : '');
  patchWarp(m, 'piece');
  return m;
}

/** The inside of a shattered piece: glowing hot at the moment of impact */
export function createInnerMaterial({ color = '#e2c79c', glow = '#ffb347' } = {}) {
  const m = new MeshToonMaterial({ color: new Color(color), gradientMap: getToonRamp(), emissive: new Color(glow), emissiveIntensity: 1.2 });
  patchWarp(m, 'inner');
  return m;
}

/** Plain toon material for props (board slabs, the goban, the case) */
export function createToonMaterial(params = {}, key = 'toon') {
  return patchWarp(new MeshToonMaterial({ gradientMap: getToonRamp(), ...params }), key);
}

/**
 * The outline's width on screen, set by the stage: never under `uMinPx` render pixels (`uWorldPerPx` is the size of one at distance
 * 1). Thinner than that, and without MSAA, a line breaks into dashes that crawl as the pieces move.
 */
export const outlineUniforms = {
  uMinPx: { value: 1.5 },
  uWorldPerPx: { value: 0 }
};

/**
 * Inverted-hull outline: back faces pushed out along the normal, by `thickness` or the minimum width, whichever is more. Below `foot`
 * (the bevel at the bottom of a piece) the hull goes out, not down: pushed down it would sink into the board, and the line where the
 * piece stands would come and go as it bobs. `instanced` for InstancedMesh hulls (Go's stones).
 */
export function createOutlineMaterial({ thickness = 0.014, foot = 0.03, floor = 0.008, instanced = false } = {}) {
  const m = new MeshBasicMaterial({ color: OUTLINE_COLOR, side: BackSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uThick = { value: thickness };
    shader.uniforms.uMinPx = outlineUniforms.uMinPx;
    shader.uniforms.uWorldPerPx = outlineUniforms.uWorldPerPx;
    shader.uniforms.uTimeWarp = globalUniforms.uTimeWarp;
    shader.vertexShader = 'uniform float uThick;\nuniform float uMinPx;\nuniform float uWorldPerPx;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vec4 outlineView = modelViewMatrix * ${instanced ? 'instanceMatrix * ' : ''}vec4(transformed, 1.0);
       float outlineDepth = -outlineView.z;
       vec3 outlineDir = normalize(normal);
       if (transformed.y < ${foot.toFixed(3)} && outlineDir.y < 0.0) {
         float side = length(outlineDir.xz);
         outlineDir = side > 0.001 ? vec3(outlineDir.x, 0.0, outlineDir.z) * (1.3 / side) : vec3(0.0);
       }
       transformed += outlineDir * max(uThick, uMinPx * uWorldPerPx * outlineDepth);
       transformed.y = max(transformed.y, ${floor.toFixed(3)});`
    );
  };
  m.customProgramCacheKey = () => `outline${instanced ? 'i' : ''}${foot.toFixed(3)}`;
  return m;
}

export function createDecorMaterial(color = '#120c18') {
  return patchWarp(new MeshBasicMaterial({ color }), 'decor');
}
