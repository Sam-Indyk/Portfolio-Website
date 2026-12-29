import * as THREE from "three";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import Lenis from "lenis";
import { gsap } from "gsap";
import "./style.css";
import { ITEMS, INDEX } from "./content.js";
import { voteHTML, mountVote, unmountVote, motionIndex } from "./union.js";
import { UNION_MOTIONS } from "./content.js";
import { setLoadingManager, loadTexture } from "./pbr.js";
import { blobOf, withSource } from "./prefetch.js";
import { buildSpace, EARTH } from "./world/space.js";
import { Rail, OUTRO_FROM, CUT_T, SURFACE_T, GATE_T } from "./rail.js";
import { CUT_Z } from "./world/loop.js";

// No WebGL (checked in index.html): the Index is the whole site, already in the page's HTML.
if (document.documentElement.classList.contains("no-webgl")) await new Promise(() => {});

const BASE = import.meta.env.BASE_URL;
// The world modules download alongside the opening, rather than after it.
const worldModules = Promise.all([import("./world/surface.js"), import("./world/underground.js"), import("./world/sky.js"), import("./world/terrain.js"), import("./world/polytopia.js")]);
const isMobile = matchMedia("(pointer: coarse)").matches || innerWidth < 700;
const portrait = innerHeight > innerWidth;
const $ = (id) => document.getElementById(id);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------- renderer: direct to the canvas with native MSAA (no post-processing targets) ----------
const canvas = $("gl");
const MAX_DPR = Math.min(devicePixelRatio, isMobile ? 1.75 : 2);
let dpr = MAX_DPR;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false });
renderer.setPixelRatio(dpr);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = !isMobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;       // the scene is static: render shadows once, on load

const scene = new THREE.Scene();
// Fog from the start (out of reach in orbit): adding it later would change every material's shader
// variant at once and recompile the whole opening in one frame.
scene.fog = new THREE.Fog(0x000000, 1e6, 2e6);
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(isMobile ? 55 : 40, innerWidth / innerHeight, 0.05, 14000);

// ---------- loading ----------
// The opening frame shows as soon as the orbit band is in. Scrolling stays locked until everything
// else has loaded and been drawn once offscreen (see warm-up below), so nothing pops in or stalls
// mid-descent. Every download goes through one manager, so one number tracks it all.
const manager = new THREE.LoadingManager();
const loading = { loaded: 0, total: 0, shown: 0, base: null };
// Two phases: the opening band counts for the first quarter, the rest of the descent for the
// remainder (it starts counting only once the opening is in, so the figure never runs ahead).
const loadFraction = () => (loading.base ? 0.25 + 0.69 * (loading.loaded - loading.base) / Math.max(1, loading.total - loading.base) : 0.25 * loading.loaded / Math.max(1, loading.total));
manager.onProgress = (_, loaded, total) => { loading.loaded = loaded; loading.total = total; showProgress(loadFraction()); };
manager.onStart = (_, loaded, total) => { loading.loaded = loaded; loading.total = total; };
function showProgress(f) {
  loading.shown = Math.max(loading.shown, f);   // the last few percent are the warm-up
  const pct = `${Math.round(loading.shown * 100)}%`;
  $("loader-text").textContent = `Loading ${pct}`;
  $("hero-down").style.setProperty("--p", loading.shown.toFixed(3));
  $("gate").textContent = `Loading the descent · ${pct}`;
}
const managerIdle = () => new Promise((done) => { const check = () => (loading.loaded >= loading.total ? done() : setTimeout(check, 60)); check(); });
const fetchAs = (url, kind) => {
  manager.itemStart(url);
  return blobOf(url).then((b) => (kind === "json" ? b.text().then(JSON.parse) : b[kind]())).finally(() => manager.itemEnd(url));
};
setLoadingManager(manager);
const res = isMobile ? "2k" : "4k";
const textures = {};
// The opening's cloud map is 2k everywhere (a quarter of the bytes). Desktops swap in the 4k map once
// the whole descent is ready: it's polish, so it never holds up the gate.
const loadTex = (key, url, srgb = true, upright = false) => new Promise((done) => loadTexture(url, (t) => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  textures[key] = t; done();
}, upright));

await Promise.all([
  loadTex(`day-${res}`, `${BASE}assets/earth/day-${res}.webp`),
  loadTex("clouds", `${BASE}assets/earth/clouds-2k.webp`),
  loadTex("specular-2k", `${BASE}assets/earth/specular-2k.webp`, false),
  loadTex("galaxies", `${BASE}assets/galaxies.webp`, true, true),   // upright: eigen.js crops it on a canvas
]);
const galaxyMeta = await fetchAs(`${BASE}assets/galaxies.json`, "json");
const space = buildSpace({ textures, galaxyMeta, isMobile, portrait });
scene.add(space.group);
const pmrem = new THREE.PMREMGenerator(renderer);
applyEnv(space.group, pmrem.fromScene(space.envScene, 0.02).texture, 1);
// Environment maps compile their shaders on the GPU's main thread as they render (no parallel
// compile), which froze the opening for a second or more mid-load. So they're made now, behind the
// loader: the underground's room light, and a one-pixel run of an HDR sky through the same path the
// plaza's sky light takes later, to compile its shaders.
const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
{
  const sky = new THREE.DataTexture(new Uint16Array(4 * 2 * 4), 4, 2, THREE.RGBAFormat, THREE.HalfFloatType);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.needsUpdate = true;
  const s = new THREE.Scene();
  s.background = sky;
  pmrem.fromScene(s, 0, 0.1, 100).dispose();
  sky.dispose();
}
for (const p of space.pickables) p.band = "space";
const pickables = [...space.pickables];
// The local world (sky over Austin, terrain, plaza, underground) arrives after the opening frame.
let surface = null, under = null, sky = null, terrain = null, island = null, local = null, DECK = null;

// Each band's PBR materials carry their own environment map, so the scene never swaps
// scene.environment (which would recompile every shader mid-scroll).
function applyEnv(group, env, intensity) {
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.isMeshStandardMaterial && !m.envMap) { m.envMap = env; m.envMapIntensity *= intensity; }
    }
  });
}

const rail = new Rail({ portrait, aspect: innerWidth / innerHeight });
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// The descent's shaders, a few materials per frame: each new program costs the main thread tens of
// milliseconds, so compiling them all at once froze the opening for seconds. Lights are counted as the
// local world will render (it shown, the orbit band hidden) only for the moment of each call, so the
// frames in between still draw the opening.
async function compileGradually() {
  const objects = [];
  local.traverse((o) => { if (o.material && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) objects.push(o); });
  const pending = new Set(), shown = [space.group.visible, local.visible];
  for (let i = 0; i < objects.length;) {
    const t0 = performance.now();
    space.group.visible = false; local.visible = true;
    while (i < objects.length && performance.now() - t0 < 8) {
      const o = objects[i++];
      for (const m of renderer.compile({ traverse: (f) => f(o), traverseVisible() {} }, camera, scene)) pending.add(m);
    }
    [space.group.visible, local.visible] = shown;
    await nextFrame();
  }
  // Linking finishes off the main thread (KHR_parallel_shader_compile); wait for it here rather than
  // stall on first use.
  while (pending.size) {
    for (const m of pending) if (renderer.properties.get(m).currentProgram?.isReady() ?? true) pending.delete(m);
    await nextFrame();
  }
}

// Then every texture the descent uses (including ones its shaders were given in onBeforeCompile),
// a few milliseconds' worth per frame.
async function uploadGradually() {
  const all = new Set(Object.values(textures));
  const add = (v) => { if (v?.isTexture && v.image && !v.isRenderTargetTexture) all.add(v); };
  local.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      for (const v of Object.values(m)) add(v);
      for (const u of Object.values(renderer.properties.get(m).uniforms || m.uniforms || {})) add(u?.value);
    }
  });
  let t0 = performance.now();
  for (const t of all) {
    if (!t?.isTexture || !t.image) continue;
    renderer.initTexture(t);
    if (performance.now() - t0 > 6) { await nextFrame(); t0 = performance.now(); }
  }
}

// A texture whose pixels are still downloading: the object exists now, so the scene can be built and
// its shaders compiled while the big aerial images are still on their way.
const texNow = (key, url, srgb = true) => {
  const t = loadTexture(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  textures[key] = t;
};

async function loadRest() {
  loading.base = loading.loaded;
  // Austin's imagery and masks are only sampled by shaders, so nothing waits for their pixels until the
  // upload below.
  texNow("naipFar", `${BASE}assets/austin/naip-far${isMobile ? "-2k" : ""}.webp`);
  texNow("naipNear", `${BASE}assets/austin/naip-near.webp`);
  texNow("naipPlaza", `${BASE}assets/austin/naip-plaza.webp`);
  texNow("maskNear", `${BASE}assets/austin/mask-near.webp`, false);   // R water, G vegetation
  texNow("maskFar", `${BASE}assets/austin/mask-far.webp`, false);
  texNow("texas", `${BASE}assets/austin/texas.webp`);
  // What the builders read on the CPU: the banner's seal, the sky photo and HDR, the elevation.
  await Promise.all([
    loadTex("seal", `${BASE}assets/au-seal.webp`, true, true),         // upright: also drawn on the banner
    loadTex("backdrop", `${BASE}assets/sky-backdrop.webp`, false, true),   // raw (the sky shader shows it as is), and sampled on a canvas
    new Promise((done) => withSource(`${BASE}assets/sky-1k.hdr`, manager, (src, release) => {
      new RGBELoader(manager).load(src, (t) => { release(); textures.sky = t; done(); }, undefined, release);
    })),
    fetchAs(`${BASE}assets/sky-backdrop.json`, "json").then((j) => { textures.backdropMeta = j; }),
    fetchAs(`${BASE}assets/austin/austin.json`, "json").then((j) => { textures.austinMeta = j; }),
    fetchAs(`${BASE}assets/austin/dem.bin`, "arrayBuffer").then((b) => { textures.dem = b; }),
  ]);
  const [{ buildSurface }, { buildUnderground }, skyMod, { buildTerrain }, { buildPolytopia }] = await worldModules;
  DECK = skyMod.DECK;
  // One piece per frame, so the opening keeps moving while the descent is assembled.
  sky = skyMod.buildSky({ textures, isMobile });
  await nextFrame();
  terrain = buildTerrain({ textures, sky, isMobile, base: BASE });
  await nextFrame();
  island = await buildPolytopia({ base: BASE, fetchAs });
  await nextFrame();
  // Phones pan along the full row. The sign by the walkway carries this visit's motion.
  surface = buildSurface({ textures, renderer, isMobile, base: BASE, motion: UNION_MOTIONS[motionIndex()].title });
  applyEnv(surface.group, surface.envMap, 1);
  await nextFrame();
  under = await buildUnderground({ isMobile, base: BASE, fetchAs, nextFrame, envMap: roomEnv });
  applyEnv(under.group, under.envMap, 0.15);   // underground, image light is only a faint fill for metal
  await nextFrame();
  // Fog stays on the scene for good; only its range changes. Its colour is the sky's own horizon.
  scene.fog.color.set(sky.horizon);
  local = new THREE.Group();
  local.add(sky.group, terrain.group, island.group, surface.group, under.group);
  local.visible = false;
  scene.add(local);
  for (const p of under.pickables) p.under = true;
  addPickables([...island.pickables, ...surface.pickables, ...under.pickables]);
  // Shaders compile while the remaining images download (they need only the texture objects). Material
  // textures load on first use; wait for every one of them, then put it all on the GPU.
  await compileGradually();
  await managerIdle();
  await uploadGradually();
  // Texas on the globe for the dive, now that its map is on the GPU (an empty texture would show black).
  space.setTexas(textures.texas, textures.austinMeta.texas);
}

// Whether a pickable is in play from where the camera is: its band, and for the local world, close
// enough to the ground (plaza objects) or below it (underground objects).
function inPlay(p) {
  if (p.band !== band) return false;
  if (band === "space") return !p.sphere || galaxyTagFade > 0.5;
  if (following) return false;   // riding down into the Loop
  const y = camera.position.y;
  if (p.id === "polytopia") return y > 2000;
  return p.under ? y < -2 : y > -1 && y < 160;
}

// ---------- by altitude: the orbit band until the cut, then the local world ----------
let galaxyTagFade = 1, band = "space", shadowsDrawn = false, following = false;
const veilEl = $("veil"), mistEl = $("mist");
function setClip(near, far) {
  if (Math.abs(camera.near - near) / near < 0.05 && Math.abs(camera.far - far) / far < 0.05) return;
  camera.near = near; camera.far = far;
  camera.updateProjectionMatrix();
}
function atmosphere(pose, t) {
  // Re-entry: the dive into the globe thickens into haze, which hides the cut to the sky over Austin.
  const veil = sstep(CUT_T - 0.018, CUT_T, t) * (1 - sstep(CUT_T + 0.002, CUT_T + 0.034, t));
  veilEl.style.opacity = veil.toFixed(3);
  band = pose.local && local ? "local" : "space";
  space.group.visible = band === "space";
  if (local) local.visible = band === "local";
  mistEl.style.opacity = band === "local" ? sky.mistAt(pose.pos).toFixed(3) : "0";
  if (band === "space") {
    space.setHaze(sstep(CUT_T - 0.036, CUT_T, t) * 0.9);
    galaxyTagFade = 1 - sstep(0.11, 0.145, t);
    space.sun.intensity = 3.4;
    renderer.toneMappingExposure = 1.0;
    scene.fog.near = 1e6; scene.fog.far = 2e6;
    setClip(0.5, 14000);
    return;
  }
  if (!shadowsDrawn) { renderer.shadowMap.needsUpdate = true; shadowsDrawn = true; }   // static: once, when first seen
  const y = pose.pos.y, alt = Math.max(y, 1);
  sky.setClear(sstep(DECK.y0 + 60, DECK.y1 + 40, y));
  const ground = sstep(-4, 0.5, y);
  surface.sun.intensity = 5.5 * ground;
  surface.hemi.intensity = THREE.MathUtils.lerp(0.06, 1.1, ground);
  surface.fill.intensity = 0.9 * ground;
  // Underground, and dimmer still under the closing words.
  renderer.toneMappingExposure = (y < -3 ? 1.0 : 1.0) * (1 - 0.4 * sstep(OUTRO_FROM - 0.01, 0.975, t));
  // Haze thins with altitude: from the plaza it closes in at a few kilometres, from the cloud deck
  // the land stays visible for tens of kilometres.
  scene.fog.near = y < -2 ? 200 : 140 + alt * 1.1;
  scene.fog.far = y < -2 ? 3000 : 2800 + alt * 15;
  setClip(THREE.MathUtils.clamp(alt * 0.012, 0.05, 30), 30000 + alt * 90);
}

// ---------- scrolling ----------
// On touch-only devices Lenis listens to nothing: touch scrolling stays native (it only tracks the
// position), so no touch ever waits on the main thread, which matters in Safari, where a busy page
// otherwise couldn't scroll the panel. The page is locked by its lenis-stopped class instead.
const touchOnly = matchMedia("(hover: none) and (pointer: coarse)").matches;
const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, touchMultiplier: 1.4, eventsTarget: touchOnly ? document.createElement("div") : window });
gsap.ticker.add((time) => lenis.raf(time * 1000));
gsap.ticker.lagSmoothing(0);
// Progress is measured against the full 900vh rail even while the page is shorter (see the gate below).
const probe = $("scroll-probe"), scrollSpace = $("scroll-space");
let railLimit = 1;
const measureRail = () => { railLimit = Math.max(1, probe.offsetHeight - innerHeight); };
const progress = () => clamp01(lenis.scroll / railLimit);
// The orbit band needs only what the opening loaded, so it scrolls as soon as the opening shows. Until
// everything else has loaded and been drawn once offscreen, the page simply ends at GATE_T, before the
// dive, so nothing pops in or stalls on the way down.
let gated = true;
function applyGate() {
  measureRail();
  scrollSpace.style.height = gated ? `${Math.round(GATE_T * railLimit + innerHeight)}px` : "";
  lenis.resize();
}
applyGate();
let scrollLocked = true;   // until the opening is on screen
lenis.stop();
const resumeScroll = () => { if (!scrollLocked) lenis.start(); };

// ---------- camera ----------
const focus = { active: false, pos: new THREE.Vector3(), target: new THREE.Vector3(), mix: 0 };
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
const camPos = new THREE.Vector3(), camTarget = new THREE.Vector3();
const heroEl = $("hero"), outroEl = $("outro"), zoneEl = $("zone");
function applyCamera(t) {
  const pose = rail.pose(t);
  following = t > rail.follow[0] && t < rail.follow[1];
  camPos.copy(pose.pos); camTarget.copy(pose.target);
  // A whisper of parallax from the pointer (translation only, no rotation); none while tracking the
  // car down the Loop, so it stays framed.
  mouse.sx += (mouse.x - mouse.sx) * 0.05; mouse.sy += (mouse.y - mouse.sy) * 0.05;
  const k = following ? 0 : Math.min(Math.abs(pose.pos.z), 120) * 0.012;
  camPos.x += mouse.sx * k; camTarget.x += mouse.sx * k;
  camPos.y -= mouse.sy * k * 0.5; camTarget.y -= mouse.sy * k * 0.5;
  if (focus.mix > 0) { camPos.lerp(focus.pos, focus.mix); camTarget.lerp(focus.target, focus.mix); }
  camera.position.copy(camPos);
  camera.lookAt(camTarget);
  if (zoneEl.textContent !== pose.zone) zoneEl.textContent = pose.zone;
  atmosphere(pose, t);
  const hero = 1 - sstep(0.004, 0.045, t);
  heroEl.style.opacity = hero.toFixed(3);
  heroEl.style.pointerEvents = hero > 0.5 ? "auto" : "none";
  document.body.classList.toggle("in-hero", hero > 0.02);
  const outro = sstep(OUTRO_FROM, 0.985, t);
  outroEl.style.opacity = outro.toFixed(3);
  outroEl.style.pointerEvents = outro > 0.5 ? "auto" : "none";
  document.body.classList.toggle("in-outro", outro > 0.02);
}

// ---------- picking (world boxes cached once: everything pickable is static) ----------
const v3 = new THREE.Vector3(), camDir = new THREE.Vector3();
const earthSphere = new THREE.Sphere(EARTH.center, EARTH.r * 1.01), ray = new THREE.Ray();
const corners = Array.from({ length: 8 }, () => new THREE.Vector3());

function screenRect(p) {
  const W = innerWidth, H = innerHeight;
  if (p.sphere) {
    if (v3.copy(p.sphere.center).sub(camera.position).dot(camDir) <= 0) return null;
    const c = v3.copy(p.sphere.center).project(camera);
    const dist = camera.position.distanceTo(p.sphere.center);
    const px = (p.sphere.radius / (dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * (H / 2);
    const x = (c.x * 0.5 + 0.5) * W, y = (-c.y * 0.5 + 0.5) * H;
    return { x: x - px, y: y - px, w: px * 2, h: px * 2 };
  }
  const box = p.box;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    const c = corners[i].set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    if (v3.copy(c).sub(camera.position).dot(camDir) <= 0) return null;
    c.project(camera);
    const sx = (c.x * 0.5 + 0.5) * W, sy = (-c.y * 0.5 + 0.5) * H;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  x0 = Math.max(x0, -20); x1 = Math.min(x1, W + 20); y0 = Math.max(y0, -20); y1 = Math.min(y1, H + 20);
  if (x1 - x0 < 6 || y1 - y0 < 6) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function hiddenBehindEarth(p) {
  ray.origin.copy(camera.position); ray.direction.copy(p.sphere.center).sub(camera.position).normalize();
  const hit = ray.intersectSphere(earthSphere, v3);
  return hit && hit.distanceTo(camera.position) < p.sphere.center.distanceTo(camera.position);
}

let hovered = null;
function pick(x, y) {
  let best = null, bestArea = Infinity;
  for (const p of pickables) {
    if (!inPlay(p)) continue;
    const r = screenRect(p);
    if (!r || r.w > innerWidth * 1.3) continue;
    const pad = p.sphere ? 5 : 10;
    if (x < r.x - pad || x > r.x + r.w + pad || y < r.y - pad || y > r.y + r.h + pad) continue;
    if (p.sphere && hiddenBehindEarth(p)) continue;
    const area = r.w * r.h;
    if (area < bestArea) { best = p; bestArea = area; }
  }
  return best;
}

const reticle = $("reticle"), tag = $("reticle-tag");
function setHover(p) {
  if (hovered === p) return;
  hovered = p;
  document.body.classList.toggle("hovering", !!p);
  reticle.classList.toggle("on", !!p);
  if (p) tag.textContent = p.label || ITEMS[p.id].label;
}
function trackReticle() {
  if (!hovered) return;
  const r = screenRect(hovered);
  if (!r) { setHover(null); return; }
  const pad = hovered.sphere ? 2 : 6;
  reticle.style.transform = `translate(${r.x - pad}px, ${r.y - pad}px)`;
  reticle.style.width = `${r.w + pad * 2}px`;
  reticle.style.height = `${r.h + pad * 2}px`;
}

// ---------- always-on mini tags ----------
const tagLayer = $("tags");
const tags = [];
function addPickables(list) {
  for (const p of list) {
    p.band ||= "local";
    if (p.object) p.box = new THREE.Box3().setFromObject(p.object);
    if (p.tagAnchor) p.tagBox = new THREE.Box3().setFromObject(p.tagAnchor);
    pickables.push(p);
    if (p.sphere || p.notag) continue;
    const el = document.createElement("span");
    el.className = "mini mono";
    el.textContent = ITEMS[p.id].label;
    // A standing invitation where there is something to do (the Union's vote).
    if (ITEMS[p.id].cta) { el.classList.add("cta"); el.insertAdjacentHTML("beforeend", ` <b>${ITEMS[p.id].cta}</b>`); }
    tagLayer.appendChild(el);
    tags.push({ p, el, w: 0 });
  }
}
for (const p of pickables) if (p.object) p.box = new THREE.Box3().setFromObject(p.object);
addPickables(pickables.splice(0));
const galaxyTag = document.createElement("span");
galaxyTag.className = "mini mono";
galaxyTag.textContent = "Galaxy Zoo 2 · click any galaxy";
tagLayer.appendChild(galaxyTag);
const galaxyAnchor = space.galaxyTagAnchor;

function updateTags() {
  const show = !focus.active && !indexOpen && progress() < OUTRO_FROM && progress() > 0.03;
  for (const t of tags) {
    const r = show && t.p !== hovered && inPlay(t.p) ? screenRect(t.p.tagBox ? { box: t.p.tagBox } : t.p) : null;
    const on = !!r && r.y > 40 && r.y < innerHeight - 40;
    if (on !== t.on) { t.el.style.opacity = on ? 1 : 0; t.on = on; }
    if (!on) continue;
    t.w = t.w || t.el.offsetWidth;
    const x = Math.min(Math.max(r.x, 14), innerWidth - t.w - 14);
    t.el.style.transform = `translate(${x | 0}px, ${Math.max(r.y - 22, 48) | 0}px)`;
  }
  const g = v3.copy(galaxyAnchor).project(camera);
  const gy = (-g.y * 0.5 + 0.5) * innerHeight;
  galaxyTag.style.opacity = show && band === "space" && galaxyTagFade > 0.5 && g.z < 1 && gy > 60 && gy < innerHeight - 60 ? 1 : 0;
  galaxyTag.style.transform = `translate(${((g.x * 0.5 + 0.5) * innerWidth) | 0}px, ${gy | 0}px)`;
}

let pointerDirty = false, pointerX = 0, pointerY = 0;
addEventListener("pointermove", (e) => {
  mouse.x = (e.clientX / innerWidth) * 2 - 1;
  mouse.y = (e.clientY / innerHeight) * 2 - 1;
  if (e.pointerType === "touch") return;
  pointerX = e.clientX; pointerY = e.clientY; pointerDirty = true;   // picked once per frame, not per event
});

let tapped = null;
canvas.addEventListener("click", (e) => {
  if (focus.active || indexOpen || progress() > OUTRO_FROM) return;
  const p = pick(e.clientX, e.clientY);
  if (!p) { setHover(null); tapped = null; return; }
  if (isMobile && tapped !== p) { tapped = p; setHover(p); return; }  // first tap = hover
  tapped = null;
  open(p);
});

// ---------- demo theatre (full-screen, in page) ----------
const theatre = $("theatre"), theatreFrame = $("theatre-frame");
function openDemo(src, title) {
  $("theatre-title").textContent = title;
  $("theatre-newtab").href = src;
  theatreFrame.src = src;
  theatre.classList.add("open");
  theatre.setAttribute("aria-hidden", "false");
}
function closeDemo() {
  if (!theatre.classList.contains("open")) return false;
  theatre.classList.remove("open");
  theatre.setAttribute("aria-hidden", "true");
  setTimeout(() => { theatreFrame.src = "about:blank"; }, 400);
  return true;
}
$("theatre-close").addEventListener("click", closeDemo);
// Same-origin demos that support themes (the DN600 viewer) open in their dark theme to match.
theatreFrame.addEventListener("load", () => {
  try { theatreFrame.contentDocument.documentElement.dataset.theme = "dark"; } catch { /* cross-origin */ }
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-demo]");
  if (b) { e.preventDefault(); openDemo(b.dataset.demo, b.dataset.title || ""); }
});

// ---------- panel ----------
const panel = $("panel"), body = $("panel-body");
let eigenData = null, eigenMod = null;

function linksHTML(item) {
  const parts = [];
  if (item.demo) parts.push(`<button class="btn solid" data-demo="${item.demo}" data-title="${item.demoTitle || item.title}">${item.demoLabel || "Launch demo"}</button>`);
  for (const [label, href] of item.links || []) parts.push(`<a class="btn" href="${href}" target="_blank" rel="noopener">${label} ↗</a>`);
  return parts.length ? `<div class="p-links">${parts.join("")}</div>` : "";
}

async function fillPanel(p) {
  const item = ITEMS[p.id];
  panel.classList.toggle("wide", p.id === "polytopia" || p.id === "galaxy" || p.id === "tunnel");
  panel.classList.toggle("union", p.id === "union");
  let html = "";
  if (p.id === "union") {
    // The Union's own page, in its maroon and gold: motto, mission, the vote, then how it runs.
    const numerals = ["I", "II", "III", "IV", "V", "VI"];
    html += `<header class="u-head"><img class="p-seal" src="${BASE}assets/au-seal.webp" alt="Austin Union Society seal">
      <p class="u-eyebrow mono">${item.title}</p><h2 class="u-motto">${item.motto}</h2>
      <p class="u-role">Samuel Indyk · <em>${item.meta}</em></p></header>
      <p class="u-lead">${item.body}</p>${voteHTML()}
      <ol class="docket">${item.docket.map(([b, s], i) => `<li><span class="mono">${numerals[i]}.</span><div><b>${b}.</b> ${s}</div></li>`).join("")}</ol>
      <h3 class="record-head mono">The Union's past events</h3>
      <ul class="record">${item.record.map(([d, t, who]) => `<li><span class="mono">${d}</span><div><b>${t}</b>${who ? `<i>${who}</i>` : ""}</div></li>`).join("")}</ul>`;
  } else {
    if (item.seal) html += `<img class="p-seal" src="${BASE}assets/au-seal.webp" alt="Austin Union Society seal">`;
    html += `<p class="p-meta mono">${item.meta}</p><h2 class="p-title">${item.title}</h2><p class="p-body">${item.body}</p>`;
  }
  if (item.points) html += `<ul class="p-points">${item.points.map((s) => `<li>${s}</li>`).join("")}</ul>`;
  if (item.figures) html += `<div class="p-figs">${item.figures.map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join("")}</div>`;
  if (p.id === "galaxy") html += `<div class="eg" id="eg"></div>`;
  if (item.replay) html += `<iframe class="p-frame" src="${item.replay}" title="Polytopia-Zero replay" loading="lazy"></iframe>`;
  html += linksHTML(item);
  if (item.replay) html = html.replace('<div class="p-links">', `<div class="p-links"><button class="btn solid" data-demo="${item.replay}" data-title="Polytopia-Zero · trained agent (blue) vs. lookahead bot">Watch full screen</button>`);
  body.innerHTML = html;
  if (p.id === "union") mountVote($("vote"), surface.chamber);
  if (p.id === "galaxy") {
    eigenMod = eigenMod || (await import("./eigen.js"));
    eigenData = eigenData || (await eigenMod.loadEigen(BASE));
    eigenMod.renderEigen($("eg"), eigenData, p.galaxy, textures.galaxies.image, galaxyMeta);
  }
}

// Whether an opaque overlay fills the screen (a demo; the panel on a phone, once the camera has
// arrived): the scene isn't drawn then, which leaves the page free to scroll the overlay smoothly.
let panelCovers = false;
const covered = () => theatre.classList.contains("open") || (panelCovers && focus.mix > 0.999 && panel.classList.contains("open"));

function open(p) {
  setHover(null);
  focus.active = true;
  lenis.stop();
  if (p.focus) { focus.pos.copy(p.focus.pos); focus.target.copy(p.focus.target); }
  else {
    // Galaxies: glide toward it a little, keeping the view level.
    focus.pos.copy(camera.position).lerp(p.sphere.center, 0.12);
    focus.target.copy(p.sphere.center);
  }
  // Shift the framing left so the object isn't hidden under the panel.
  const right = new THREE.Vector3().subVectors(focus.target, focus.pos).cross(camera.up).normalize();
  const dist = focus.pos.distanceTo(focus.target);
  if (innerWidth > 800) focus.target.addScaledVector(right, dist * (p.shift ?? (["polytopia", "galaxy", "tunnel"].includes(p.id) ? 0.36 : 0.22)));
  gsap.to(focus, { mix: 1, duration: 1.6, ease: "power3.inOut" });
  fillPanel(p);
  panelCovers = panel.offsetWidth >= innerWidth - 1;
  document.body.classList.toggle("panel-covers", panelCovers);
  panel.classList.add("open");
  panel.setAttribute("aria-hidden", "false");
}

function close() {
  if (!focus.active) return;
  unmountVote();
  document.body.classList.remove("panel-covers");
  panel.classList.remove("open");
  panel.setAttribute("aria-hidden", "true");
  gsap.to(focus, { mix: 0, duration: 1.3, ease: "power3.inOut", onComplete: () => { focus.active = false; resumeScroll(); body.innerHTML = ""; } });
}
$("panel-close").addEventListener("click", close);

// ---------- index ----------
let indexOpen = false;
const indexEl = $("index");
$("index-list").innerHTML = INDEX.map(([y, t, r, id, href]) => {
  const inner = `<span class="y">${y}</span><span class="t">${t}</span><span class="r">${r}</span>`;
  if (id) return `<li><button data-id="${id}" style="display:contents">${inner}</button></li>`;
  if (href) return `<li><a href="${href}" target="_blank" rel="noopener" style="display:contents">${inner}</a></li>`;
  return `<li>${inner}</li>`;
}).join("");
function toggleIndex(on) {
  indexOpen = on;
  indexEl.classList.toggle("open", on);
  indexEl.setAttribute("aria-hidden", String(!on));
  if (on) { setHover(null); lenis.stop(); } else if (!focus.active) resumeScroll();
}
for (const id of ["open-index", "hero-index"]) $(id).addEventListener("click", () => toggleIndex(true));
$("index-close").addEventListener("click", () => toggleIndex(false));
$("index-list").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  const p = pickables.find((q) => q.id === b.dataset.id && (q.id !== "galaxy" || q.galaxy === 0));
  toggleIndex(false);
  if (!p) return;
  // Before the descent has loaded, the jump waits for it.
  unlocked.then(() => lenis.scrollTo(rail.timeOf(p.id) * railLimit, { duration: 2.2, onComplete: () => setTimeout(() => open(p), 250) }));
});
const toTop = (e) => { e.preventDefault(); close(); lenis.scrollTo(0, { duration: 3 }); };
$("home").addEventListener("click", toTop);
$("outro-top").addEventListener("click", toTop);
$("hero-down").addEventListener("click", (e) => { e.preventDefault(); if (!scrollLocked) lenis.scrollTo(rail.timeOf("iscr") * railLimit, { duration: 2 }); });
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (closeDemo()) return;
  if (indexOpen) toggleIndex(false); else close();
});

// ---------- resize + loop ----------
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  applyGate();
});

// Adaptive resolution: if frames run long, step the pixel ratio down (never below 1).
const frameTimes = [];
let lastT = 0, lastAdapt = 0;
function adapt(t) {
  if (t - lastAdapt < 1500 || frameTimes.length < 60) return;
  lastAdapt = t;
  const a = frameTimes.slice(-60).sort((x, y) => x - y), med = a[30];
  if (med > 21 && dpr > 1) { dpr = Math.max(1, dpr - 0.25); renderer.setPixelRatio(dpr); frameTimes.length = 0; }
}
window.__perf = () => { const a = frameTimes.slice(-120).sort((x, y) => x - y); return { median: a[a.length >> 1], p90: a[Math.floor(a.length * 0.9)], calls: renderer.info.render.calls, tris: renderer.info.render.triangles, programs: renderer.info.programs.length, dpr: renderer.getPixelRatio() }; };

// Warm-up: once loaded, draw the local world from a few points on the rail (one per frame, each
// overdrawn by the real frame before it is shown), so its textures, buffers and shadows are on the
// GPU before anyone scrolls there.
let warm = null, warmDone = null;
const ready = new Promise((r) => { warmDone = r; });
let unlock = null;
const unlocked = new Promise((r) => { unlock = r; });   // the gate lifted: the whole rail scrolls
function warmUp() {
  const t = warm.shift(), pose = rail.pose(t);
  camera.position.copy(pose.pos);
  camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  atmosphere(pose, t);
  renderer.render(scene, camera);
  showProgress(1 - warm.length * 0.006);
  if (!warm.length) { warm = null; warmDone(); }
}

let scrolledOnce = false;
renderer.setAnimationLoop((t) => {
  const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
  if (lastT) { frameTimes.push(t - lastT); if (frameTimes.length > 240) frameTimes.splice(0, 120); }
  lastT = t;
  if (!warm && covered()) return;
  if (warm) warmUp();
  else adapt(t);
  const pr = progress();
  if (!scrolledOnce && pr > 0.004) { scrolledOnce = true; document.body.classList.add("scrolled"); }
  const atGate = gated && pr > GATE_T - 0.006;
  if (atGate !== document.body.classList.contains("at-gate")) document.body.classList.toggle("at-gate", atGate);
  applyCamera(pr);
  camera.updateMatrixWorld();
  camera.getWorldDirection(camDir);
  if (band === "space") space.update(t, isMobile ? null : { x: mouse.sx, y: mouse.sy });
  else {
    sky.update(t); island.update(t, dt); surface.update(t);
    // Heading for the Loop, the lawn in front of the section peels back to the cut face, so the ramp and
    // the car on it are seen in section.
    const peel = sstep(rail.follow[0] - 0.0175, rail.follow[0], pr);
    terrain.setCut(peel > 0 ? THREE.MathUtils.lerp(CUT_Z + 70, CUT_Z, peel) : 1e5);
    // The TBM creeps across as the descent goes deep, slowing as it reaches the centre.
    const run = clamp01((pr - rail.timeOf("tunnel")) / (rail.timeOf("tbm") - rail.timeOf("tunnel")));
    under.update(t, camera, 1 - (1 - run) * (1 - run), rail.loopS(pr));
    if (camera.position.y < 0) for (const p of pickables) if (p.dynamic) p.box.setFromObject(p.object);
  }
  if (pointerDirty && !focus.active && !indexOpen && pr <= OUTRO_FROM) { setHover(pick(pointerX, pointerY)); pointerDirty = false; }
  trackReticle();
  updateTags();
  renderer.render(scene, camera);
});

await renderer.compileAsync(scene, camera);
// The opening's images go up now, behind the loader, rather than stalling its first frames.
for (const t of Object.values(textures)) renderer.initTexture(t);
requestAnimationFrame(() => { document.body.classList.add("ready"); performance.mark("opening-ready"); });
scrollLocked = false;
if (!focus.active && !indexOpen) lenis.start();
const rest = loadRest();

window.__site = { space, get surface() { return surface; }, get under() { return under; }, get sky() { return sky; }, get terrain() { return terrain; }, camera, rail, rest, renderer, scene };
window.__lenis = lenis;
// Debug/screenshot hooks: ?t=0.5 jumps the rail, ?open=<id> opens a panel (?g=3 picks a galaxy), ?demo=<url>.
const qs = new URLSearchParams(location.search);
await rest;
warm = [CUT_T + 0.012, rail.timeOf("polytopia"), 0.36, 0.45, SURFACE_T, (rail.follow[0] + rail.follow[1]) / 2, rail.follow[1] - 0.006,
  rail.timeOf("tunnel"), rail.timeOf("controls"), rail.timeOf("tbm")];
await ready;
gated = false;
applyGate();
unlock();
performance.mark("descent-ready");   // timing: performance.getEntriesByType("mark")
if (!isMobile) loadTex("clouds4k", `${BASE}assets/earth/clouds-4k.webp`).then(() => {
  renderer.initTexture(textures.clouds4k);
  const old = textures.clouds;
  space.setClouds(textures.clouds4k);
  delete textures.clouds;
  old.dispose();
});
document.body.classList.remove("at-gate");
document.body.classList.add("loaded");
for (const h of (qs.get("hide") || "").split(",").filter(Boolean)) ({ space, surface, under, sky, terrain })[h].group.visible = false;
if (qs.has("t")) lenis.scrollTo(parseFloat(qs.get("t")) * railLimit, { immediate: true });
if (qs.has("open")) {
  const id = qs.get("open");
  const p = pickables.find((q) => q.id === id && (q.id !== "galaxy" || q.galaxy === parseInt(qs.get("g") || "0", 10)));
  if (p) setTimeout(() => open(p), 300);
}
if (qs.has("demo")) openDemo(qs.get("demo"), "");
