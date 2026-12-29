// Poly Haven PBR textures (CC0) and a world-space triplanar material helper.
import * as THREE from "three";
import { withSource } from "./prefetch.js";

let manager = THREE.DefaultLoadingManager;
const cache = new Map();

export function setLoadingManager(m) { manager = m; }

// Images decode off the main thread, so a texture's first upload never stalls a frame: as ImageBitmaps
// (flipped while decoding), or where those are unreliable (Safari, old Firefox; as in three's
// GLTFLoader) as <img> decoded ahead with img.decode(). Returns the texture at once, like
// TextureLoader.load; onLoad(texture) follows once it's ready to upload. upright: keep an <img> (for
// textures that are also drawn on 2D canvases, where a pre-flipped bitmap would be upside down).
const ff = navigator.userAgent.match(/firefox\/(\d+)/i);
const useBitmaps = typeof createImageBitmap !== "undefined" && !/^((?!chrome|android).)*safari/i.test(navigator.userAgent) && !(ff && +ff[1] < 98);
export function loadTexture(url, onLoad, upright = false) {
  const t = new THREE.Texture();
  if (useBitmaps && !upright) t.flipY = false;
  // The bytes may already be here (prefetch.js): then the loader reads them from a blob: URL.
  withSource(url, manager, (src, release) => {
    const done = (image) => { release(); t.image = image; t.needsUpdate = true; onLoad?.(t); };
    if (useBitmaps && !upright) {
      new THREE.ImageBitmapLoader(manager).setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" }).load(src, done, undefined, release);
    } else {
      manager.itemStart(`${url}#decode`);   // counted until decoded, not just downloaded
      new THREE.ImageLoader(manager).load(src, (img) => img.decode().catch(() => {}).then(() => done(img)).finally(() => manager.itemEnd(`${url}#decode`)),
        undefined, () => { release(); manager.itemEnd(`${url}#decode`); });
    }
  });
  return t;
}

// {map, normalMap, roughnessMap} for public/assets/tex/<id>/, tiled `repeat` times. Each map is
// only downloaded when something actually reads it.
export function pbr(id, repeat = 1, base = "/") {
  const key = `${id}@${repeat}`;
  if (cache.has(key)) return cache.get(key);
  const load = (name, srgb) => {
    const t = loadTexture(`${base}assets/tex/${id}/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const got = {};
  const maps = {};
  for (const [prop, file, srgb] of [["map", "diff", true], ["normalMap", "nor", false], ["roughnessMap", "rough", false]]) {
    Object.defineProperty(maps, prop, { enumerable: true, get: () => (got[prop] ||= load(file, srgb)) });
  }
  cache.set(key, maps);
  return maps;
}

// Same maps with an independent (non-uniform) repeat.
export function pbrRepeat(id, rx, ry, base = "/") {
  const src = pbr(id, 1, base), out = {};
  for (const [k, t] of Object.entries(src)) { out[k] = t.clone(); out[k].repeat.set(rx, ry); }
  return out;
}

// Sample map + roughnessMap by world position (metres × scale) instead of UVs.
export function triplanar(material, scale = 0.25) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTriScale = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTriPos; varying vec3 vTriN;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 triW = vec4(transformed, 1.0);
        vec3 triN = objectNormal;
        #ifdef USE_INSTANCING
          triW = instanceMatrix * triW; triN = mat3(instanceMatrix) * triN;
        #endif
        vTriPos = (modelMatrix * triW).xyz;
        vTriN = normalize(mat3(modelMatrix) * triN);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uTriScale; varying vec3 vTriPos; varying vec3 vTriN;
        vec4 tri(sampler2D t) {
          vec3 w = pow(abs(vTriN), vec3(4.0)); w /= (w.x + w.y + w.z);
          vec3 p = vTriPos * uTriScale;
          return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
        }`)
      .replace("#include <map_fragment>", "diffuseColor *= tri(map);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness * tri(roughnessMap).g;");
  };
  material.customProgramCacheKey = () => `tri-${scale}`;
  return material;
}

// A triplanar material that keeps its texture's grain but not its colour (material.color sets that).
// mean: the texture's average luminance (linear); strength: how much grain shows. extra: GLSL that can
// draw on the surface (world position vTriPos, normal vTriN, diffuseColor) and set `wash`, light that
// falls on it without costing a real lamp.
export function neutral(material, mean, strength, extra = "") {
  const triplanarCompile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, renderer) => {
    triplanarCompile(sh, renderer);
    sh.fragmentShader = sh.fragmentShader
      .replace("diffuseColor *= tri(map);", `
        float grain = dot(tri(map).rgb, vec3(0.3, 0.59, 0.11)) / ${mean.toFixed(4)};
        diffuseColor.rgb *= mix(1.0, clamp(grain, 0.2, 1.8), ${strength.toFixed(3)});
        vec3 wash = vec3(0.0);
        ${extra}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += wash * diffuseColor.rgb;");
  };
  material.customProgramCacheKey = () => `${key}|${mean}|${strength}|${extra}`;
  return material;
}
