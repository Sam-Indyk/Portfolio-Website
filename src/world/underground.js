// Below the plaza, as a cross-section seen side-on throughout. The Loop (The Boring Company): a
// straight tunnel cut open along the face, with traffic, under colour-changing LED rings. Below it, a
// clearing (reception pit) that the UATXcavators' machine breaks into as the scroll drives it across, with
// the team's control station running the operator GUI. Units are metres; the plaza is y = 0, the cut
// face is z = CUT_Z.
import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { glowMap } from "../textures.js";
import { pbr, pbrRepeat, triplanar, neutral } from "../pbr.js";
import { SLAB_W } from "./surface.js";
import { CUT_Z, TUNNEL, ROAD_Y } from "./loop.js";

export const BORE = { y: -34.2, r: 0.27, x0: -60, end: -1.0 };   // the machine's cutterhead stops at x = end
export const CHAMBER = { x0: -2, x1: 14, y0: -35, y1: -28.4, back: 7, front: 1.2 };
const ARCH = 1.6;                                                // radius of the clearing's top corners
const DEPTH = 80;                                                // height of the strata face

const NOISE_GLSL = /* glsl */ `
  float sh2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float sn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(sh2(i), sh2(i + vec2(1.0, 0.0)), f.x), mix(sh2(i + vec2(0.0, 1.0)), sh2(i + vec2(1.0, 1.0)), f.x), f.y);
  }`;

function ledPanel() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#15171b"; g.fillRect(0, 0, 128, 64);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) {
    g.fillStyle = "#0c0d10"; g.fillRect(8 + x * 14, 10 + y * 22, 10, 8);
    g.fillStyle = Math.random() < 0.8 ? "#3dff8a" : "#ffb347";
    g.fillRect(9 + x * 14, 20 + y * 22, 3, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The UATXcavators' machine from its CAD (tools/tbm_model.py): x along it, the cutting face at 0.
async function loadTBM(base, fetchAs) {
  const [meta, buf] = await Promise.all([fetchAs(`${base}assets/tbmq.json`, "json"), fetchAs(`${base}assets/tbmq.bin`, "arrayBuffer")]);
  const root = new THREE.Group(), cutter = new THREE.Group();
  const finish = {
    Shell: { color: 0xb8952e, metalness: 0.0, roughness: 0.62 },
    Cutterhead: { color: 0x6d7176, metalness: 0.9, roughness: 0.36 },
    Steel: { color: 0xa8adb3, metalness: 0.92, roughness: 0.3 },
  };
  for (const mm of meta.meshes) {
    // Positions are uint16 within each mesh's bounding box.
    const q = new Uint16Array(buf, mm.v[0], mm.v[1] * 3), pos = new Float32Array(q.length);
    const lo = mm.lo, span = [0, 1, 2].map((k) => (mm.hi[k] - mm.lo[k]) / 65535);
    for (let i = 0; i < q.length; i++) pos[i] = lo[i % 3] + q[i] * span[i % 3];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, mm.i[0], mm.i[1]), 1));
    const mesh = new THREE.Mesh(toCreasedNormals(g, 0.6), new THREE.MeshStandardMaterial(finish[mm.group]));
    mesh.castShadow = mesh.receiveShadow = true;
    (mm.group === "Cutterhead" ? cutter : root).add(mesh);
  }
  root.add(cutter);
  root.scale.setScalar(0.001); // mm -> m
  return { root, cutter };
}

// Back half of a cylinder (the half behind the cut plane), axis along x or y.
function halfTube(r, len, axis, mat) {
  const g = new THREE.CylinderGeometry(r, r, len, 64, 1, true, Math.PI / 2, Math.PI);
  if (axis === "x") g.rotateZ(-Math.PI / 2);
  return new THREE.Mesh(g, mat);
}

// Turbine-style aero wheel cover, drawn once: a dark disc, five swept lighter blades, the hub.
function rimTexture() {
  const S = 256, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  g.translate(S / 2, S / 2);
  g.fillStyle = "#2b2d31"; g.beginPath(); g.arc(0, 0, S / 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#8d939a";
  for (let k = 0; k < 5; k++) {
    g.save(); g.rotate((k / 5) * Math.PI * 2);
    g.beginPath(); g.moveTo(18, -10);
    g.bezierCurveTo(60, -30, 95, -20, 118, 14); g.lineTo(112, 36);
    g.bezierCurveTo(90, 8, 58, 4, 22, 12); g.closePath(); g.fill();
    g.restore();
  }
  g.strokeStyle = "#5d6168"; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, S / 2 - 5, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#1c1d20"; g.beginPath(); g.arc(0, 0, 24, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#a9aeb4"; g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// A Tesla Model 3-like saloon, made for the side-on view: its side profile (wheel arches cut in)
// extruded across the car's width with rounded edges, a narrower dark glasshouse on top, black wheel
// wells and door seams, and aero wheels (separate, so they can roll). Nose toward +x, wheels on y = 0;
// 4.69 m long, 1.85 m wide, 1.44 m tall, 2.875 m wheelbase.
function carGeometries() {
  const R = 0.335, XF = 1.505, XR = -1.37, W = 1.25, T = 0.3, Z = W / 2 + T;   // tyre radius, axles; the sides are at z = ±Z
  const arch = (cx, pts) => {
    for (let i = 0; i <= 16; i++) { const a = -0.22 + ((Math.PI + 0.44) * i) / 16; pts.push([cx + 0.42 * Math.cos(a), 0.33 + 0.42 * Math.sin(a)]); }
  };
  // Clockwise from under the nose: sill and arches, up the tail, forward along the beltline and hood.
  const side = [[2.2, 0.17], [XF + 0.46, 0.19]];
  arch(XF, side);
  side.push([XF - 0.46, 0.19], [XR + 0.46, 0.19]);
  arch(XR, side);
  side.push([XR - 0.46, 0.2], [-2.1, 0.22], [-2.22, 0.28], [-2.3, 0.42], [-2.335, 0.6], [-2.345, 0.85], [-2.34, 0.98], [-2.3, 1.05], [-2.15, 1.045],
    [-1.55, 1.02], [-0.5, 0.985], [0.85, 0.94], [1.05, 0.91], [1.4, 0.85], [1.8, 0.75], [2.1, 0.66], [2.24, 0.6], [2.32, 0.52], [2.345, 0.42], [2.33, 0.3]);
  // Extruded across the width, the edges rounded over `bevel` without growing the silhouette, then
  // narrowed by height (width(y): 1 = full) so the sides curve rather than stand flat; smooth shading
  // over the curves, crisp at the profile's corners.
  const extrude = (pts, depth, bevel, size, width) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))),
      { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: size, bevelOffset: -size, bevelSegments: 6, curveSegments: 1 }).translate(0, 0, -depth / 2);
    const a = g.getAttribute("position");
    for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) * width(a.getY(i)));
    return toCreasedNormals(g, 0.7);
  };
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
  // Body, with its mirrors on short arms at the base of the A-pillars.
  // Fullest at the door handles, drawing in toward the sill and the shoulder.
  const bodyWidth = (y) => 1 - 0.075 * Math.min(1, ((y - 0.62) / 0.5) ** 2);
  const shell = mergeGeometries([extrude(side, W, T, 0.08, bodyWidth),
    ...[-1, 1].flatMap((sg) => [new THREE.SphereGeometry(1, 12, 8).scale(0.09, 0.055, 0.075).translate(0.74, 1.0, sg * 0.98).toNonIndexed(), box(0.07, 0.03, 0.1, 0.79, 0.965, sg * 0.88)])]);
  // The glasshouse leans in toward the roof.
  const glass = extrude([[0.95, 0.9], [0.86, 0.95], [0.55, 1.1], [0.25, 1.26], [0.05, 1.36], [-0.15, 1.42], [-0.45, 1.443], [-0.85, 1.43],
    [-1.15, 1.36], [-1.4, 1.2], [-1.55, 1.07], [-1.62, 1.0], [-1.62, 0.95]], 1.2, 0.2, 0.1, (y) => 1 - 0.5 * Math.max(0, y - 0.95));
  // Black: tyres, the wheel wells seen past them, door seams and flush handles.
  const tyre = new THREE.CylinderGeometry(R, R, 0.235, 32).rotateX(Math.PI / 2).toNonIndexed();
  const well = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 24).rotateX(Math.PI / 2).toNonIndexed();
  const black = mergeGeometries([[XF, XR].flatMap((x) => [-1, 1].flatMap((sg) => [tyre.clone().translate(x, R, sg * 0.79), well.clone().translate(x, 0.33, sg * 0.58)])),
    // Door seams, following the side's curve.
    [[0.93, 0.565, 0.5], [-0.2, 0.565, 0.56], [-1.12, 0.78, 0.14]].flatMap(([x, y, h]) => [-1, 1].map((sg) => {
      const g = new THREE.BoxGeometry(0.012, h, 0.006, 1, 8, 1).translate(x, y, sg * (Z + 0.002)).toNonIndexed(), a = g.getAttribute("position");
      for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) * bodyWidth(a.getY(i)));
      return g;
    })),
    [0.42, -0.68].flatMap((x) => [-1, 1].map((sg) => box(0.16, 0.025, 0.006, x, 0.62, sg * (Z + 0.002))))].flat());
  // Lamps, in vertex colour: headlights swept round the front corners, a light bar across the tail.
  const lamp = (geo, rgb) => { geo.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: geo.getAttribute("position").count }, () => rgb).flat(), 3)); return geo; };
  const lights = mergeGeometries([...[-1, 1].map((sg) => lamp(new THREE.BoxGeometry(0.24, 0.035, 0.24).rotateY(sg * 0.35).translate(2.1, 0.64, sg * 0.66).toNonIndexed(), [1, 1, 1])),
    lamp(box(0.08, 0.06, 1.62, -2.3, 0.97, 0), [1, 0.08, 0.04])]);
  const rim = new THREE.CircleGeometry(0.235, 32);
  return { R, shell, glass, black, lights, rim, rimBack: rim.clone().rotateY(Math.PI), wheels: [[XF, 1], [XF, -1], [XR, 1], [XR, -1]].map(([x, sg]) => [x, sg * 0.91]) };
}

// The operator interface on the control station's screen, after the team's PyQt GUI: cream panels,
// navy type, gold rules; FAULT button, state, stacklight, subsystem health, the three control groups,
// and a live strip of sensor traces.
function controlScreen() {
  const W = 1024, H = 640;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const navy = "#1a2744", gold = "#b8a060", cream = "#f5f0e5", sans = "Arial, Helvetica, sans-serif";
  const round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const group = (x, y, w, h, title) => {
    g.strokeStyle = gold; g.lineWidth = 1.5; round(x, y, w, h, 4); g.stroke();
    g.font = `bold 13px ${sans}`;
    g.fillStyle = cream; g.fillRect(x + 8, y - 8, g.measureText(title).width + 10, 14);
    g.fillStyle = navy; g.fillText(title, x + 13, y + 3);
  };
  const button = (x, y, w, label, on) => {
    g.fillStyle = on ? navy : "#fffdf8"; round(x, y, w, 30, 4); g.fill();
    g.strokeStyle = on ? navy : gold; g.lineWidth = 1; g.stroke();
    g.fillStyle = on ? cream : navy; g.font = `12px ${sans}`; g.textAlign = "center"; g.fillText(label, x + w / 2, y + 19); g.textAlign = "left";
  };
  const traces = [[], [], []];
  function draw(t) {
    g.fillStyle = cream; g.fillRect(0, 0, W, H);
    g.fillStyle = navy; g.fillRect(0, 0, W, 32);
    g.fillStyle = cream; g.font = `14px ${sans}`; g.fillText("UATXcavators GUI – NABC Operator Interface", 14, 21);
    // Header: FAULT, state, power, comms.
    g.fillStyle = "#c62828"; round(16, 44, 150, 54, 6); g.fill();
    g.fillStyle = "#fff"; g.font = `bold 20px ${sans}`; g.fillText("⚠  FAULT", 38, 78);
    g.fillStyle = "#1a8040"; g.font = `bold 11px ${sans}`; g.fillText("READY", 70, 112);
    g.fillStyle = "#f0d870"; round(186, 56, 132, 30, 4); g.fill();
    g.fillStyle = "#4a3000"; g.font = `bold 15px ${sans}`; g.fillText("●  RUNNING", 200, 77);
    g.fillStyle = "#1a8040"; round(334, 56, 120, 30, 4); g.fill();
    g.fillStyle = "#fff"; g.font = `13px ${sans}`; g.fillText("⚡ Power On", 352, 76);
    g.font = `12px ${sans}`;
    [["PLC", 640], ["IO-Link", 730], ["MQTT", 840]].forEach(([n, x]) => {
      g.fillStyle = (Math.floor(t * 2 + x) % 7) ? "#1a8040" : "#7fd59a"; g.fillText("●", x, 76);
      g.fillStyle = navy; g.fillText(n, x + 16, 76);
    });
    // Tabs.
    ["Overview", "Sensors", "Controls", "Telemetry", "Config"].forEach((n, i) => {
      g.fillStyle = i ? "#5a7090" : navy; g.font = `${i ? "" : "bold "}14px ${sans}`; g.fillText(n, 22 + i * 110, 140);
    });
    g.fillStyle = gold; g.fillRect(18, 148, 76, 3); g.fillRect(0, 154, W, 1);
    // Safety indicator: the stacklight, running green.
    group(20, 176, 300, 176, "Safety Indicator");
    [["#1a1a1a", "ALARM"], ["#1a1a1a", "WARN"], ["#00cc44", "RUN"]].forEach(([colr, n], i) => {
      g.fillStyle = colr; g.beginPath(); g.arc(80 + i * 90, 252, 26, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#5a7090"; g.font = `11px ${sans}`; g.textAlign = "center"; g.fillText(n, 80 + i * 90, 306); g.textAlign = "left";
    });
    // Subsystem health.
    group(340, 176, 320, 176, "Subsystem Health");
    ["Sensors", "Vibration", "Actuator", "Digital Inputs"].forEach((n, i) => {
      const x = 358 + (i % 2) * 150, y = 206 + Math.floor(i / 2) * 64;
      g.fillStyle = "#e0f8ec"; round(x, y, 138, 34, 4); g.fill();
      g.fillStyle = "#1a8040"; g.font = `13px ${sans}`; g.fillText(`●  ${n}`, x + 10, y + 22);
    });
    // Controls.
    group(680, 176, 324, 440, "Controls");
    [["Conditioning", ["Cond Stop", "Water Flow", "Conditioner"]], ["Cutterhead", ["CH Stop", "CW", "CCW"]], ["Thrust", ["Stop", "Extend", "Retract"]]].forEach(([n, bs], i) => {
      const y = 210 + i * 130;
      g.fillStyle = navy; g.font = `bold 13px ${sans}`; g.fillText(n, 698, y);
      bs.forEach((b, k) => button(698 + k * 100, y + 14, 92, b, k === 1));
    });
    // Sensors and a live trace strip.
    group(20, 372, 640, 244, "Sensors · Telemetry");
    const vals = [["Ambient Temp", 22.4 + Math.sin(t * 0.3) * 0.2, "°C"], ["Contact Temp", 41.8 + Math.sin(t * 0.7) * 1.4, "°C"],
      ["Pressure", 2.6 + Math.sin(t * 1.3) * 0.25, "bar"], ["Extrusion Distance", 118 + ((t * 0.4) % 40), "mm"]];
    vals.forEach(([n, v, u], i) => {
      g.fillStyle = navy; g.font = `12px ${sans}`; g.fillText(n, 38, 410 + i * 26);
      g.font = `bold 12px ${sans}`; g.fillText(`${v.toFixed(1)} ${u}`, 190, 410 + i * 26);
      g.fillStyle = "#1a8040"; g.fillText("OK", 270, 410 + i * 26);
    });
    const ch = [310, 392, 336, 200];
    g.strokeStyle = "#e3d9c2"; g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(ch[0], ch[1] + k * 50); g.lineTo(ch[0] + ch[2], ch[1] + k * 50); g.stroke(); }
    traces[0].push(0.5 + Math.sin(t * 1.3) * 0.18 + Math.sin(t * 4.1) * 0.05);
    traces[1].push(0.35 + Math.sin(t * 0.7 + 1) * 0.12 + Math.sin(t * 5.3) * 0.04);
    traces[2].push(0.7 + Math.sin(t * 2.2 + 2) * 0.08 + Math.sin(t * 7.0) * 0.06);
    [["#1a2744", "Pressure"], ["#b8a060", "Contact Temp"], ["#1a8040", "Friction (A-RMS)"]].forEach(([colr, n], k) => {
      const tr = traces[k];
      if (tr.length > 120) tr.shift();
      g.strokeStyle = colr; g.lineWidth = 2; g.beginPath();
      tr.forEach((v, i) => { const x = ch[0] + (i / 119) * ch[2], y = ch[1] + ch[3] - v * ch[3]; i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
      g.fillStyle = colr; g.font = `11px ${sans}`; g.fillText(`— ${n}`, ch[0] + k * 112, ch[1] + ch[3] + 18);
    });
    tex.needsUpdate = true;
  }
  draw(0);
  return { tex, draw };
}

// envMap: a room-light environment (main.js makes it from RoomEnvironment before the opening shows).
export async function buildUnderground({ isMobile, base = "/", fetchAs, nextFrame = async () => {}, envMap }) {
  const group = new THREE.Group();
  const pickables = [];
  const blink = [];
  const m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), q0 = new THREE.Quaternion();

  // ---------- strata: the cut face, in bands that change with depth; open where the clearing is ----------
  const SW = SLAB_W, SH = DEPTH;
  const cliff = pbrRepeat("cliff_side", SW / 9, SH / 9, base);
  const strata = new THREE.MeshStandardMaterial({ ...cliff, normalScale: new THREE.Vector2(0.4, 0.4), color: 0xffffff, roughness: 1, envMapIntensity: 0.1 });
  strata.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvSW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vSW; ${NOISE_GLSL}`)
      .replace("#include <map_fragment>", `

        // Distance outside the clearing's opening (square at the floor, rounded at the crown).
        vec2 rq = abs(vSW.xy - vec2(${((CHAMBER.x0 + CHAMBER.x1) / 2).toFixed(2)}, ${CHAMBER.y0.toFixed(2)})) - vec2(${((CHAMBER.x1 - CHAMBER.x0) / 2).toFixed(2)}, ${(CHAMBER.y1 - CHAMBER.y0).toFixed(2)}) + ${ARCH.toFixed(2)};
        if (vSW.y < ${CHAMBER.y0.toFixed(2)}) rq.y = ${ARCH.toFixed(2)} + ${CHAMBER.y0.toFixed(2)} - vSW.y;
        float dRoom = length(max(rq, 0.0)) + min(max(rq.x, rq.y), 0.0) - ${ARCH.toFixed(2)};
        if (dRoom < 0.0) discard;
        vec2 p = vSW.xy;
        float und = sin(p.x * 0.05) * 0.9 + sin(p.x * 0.017 + 1.7) * 1.6 + (sn(p * vec2(0.35, 0.2)) - 0.5) * 1.1;
        float y = p.y + und;
        // Rock grain at two scales, low contrast.
        vec3 a = texture2D(map, p * 0.16).rgb, b = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * p * 0.06 + 0.37).rgb;
        float rock = dot(a * 0.5 + b * 0.5, vec3(0.3, 0.55, 0.15)) / 0.118;
        // Fine laminations that follow the undulation, thinner and stronger in the shale.
        float lam = sn(vec2(p.x * 0.10, y * 2.6)) * 0.6 + sn(vec2(p.x * 0.25 + 9.0, y * 7.0)) * 0.4;
        vec3 col = vec3(0.085, 0.052, 0.032); float gr = 0.35, lm = 0.25;
        #define LAYER(Y, C, G, L) { float s = smoothstep(0.10, -0.10, y - (Y)); col = mix(col, C, s); gr = mix(gr, G, s); lm = mix(lm, L, s); edge = min(edge, abs(y - (Y))); }
        float edge = 10.0;
        LAYER(-1.6, vec3(0.205, 0.078, 0.040), 0.35, 0.45)
        LAYER(-6.2, vec3(0.285, 0.135, 0.066), 0.35, 0.55)
        LAYER(-9.6, vec3(0.370, 0.300, 0.205), 0.45, 0.40)
        LAYER(-19.0, vec3(0.250, 0.205, 0.150), 0.45, 0.60)
        LAYER(-24.5, vec3(0.075, 0.088, 0.105), 0.40, 0.75)
        LAYER(-31.0, vec3(0.105, 0.112, 0.120), 0.40, 0.70)
        LAYER(-39.0, vec3(0.200, 0.130, 0.080), 0.45, 0.50)
        col *= mix(1.0, clamp(rock, 0.25, 1.9), gr) * mix(1.0, 0.45 + lam * 1.1, lm);
        col *= 1.0 - 0.4 * exp(-edge * edge * 260.0);                    // a dark parting at each contact
        // Pebble bed under the topsoil and a chert band in the limestone.
        float band = smoothstep(0.55, 0.2, abs(y + 2.3)) + smoothstep(0.35, 0.1, abs(y + 12.2)) * 0.8;
        if (band > 0.0) { vec2 g = p * vec2(2.2, 3.0), ig = floor(g); vec2 fg = fract(g) - 0.5; float r1 = sh2(ig);
          float peb = smoothstep(0.38 * r1 + 0.06, 0.38 * r1, length((fg - (vec2(sh2(ig + 3.1), sh2(ig + 7.7)) - 0.5) * 0.35) * vec2(0.75 + 0.5 * r1, 1.2)));
          col = mix(col, vec3(0.23, 0.165, 0.115) * (0.45 + 0.8 * sh2(ig + 1.3)), peb * step(0.35, sh2(ig + 5.9)) * min(band, 1.0) * 0.75); }
        // Light comes from the openings: rock is bright beside them and falls off into the dark.
        float dT = max(abs(p.y - (${TUNNEL.y.toFixed(1)})) - ${(TUNNEL.r).toFixed(1)}, 0.0);
        float lightK = 0.42 + 0.85 * exp(-dT * 0.33) + 1.0 * exp(-max(dRoom, 0.0) * 0.55) + 0.75 * smoothstep(-7.0, 0.0, p.y);
        diffuseColor.rgb = col * lightK * 1.25;
        float side = smoothstep(${(SW / 2).toFixed(1)}, ${(SW / 2 - 40).toFixed(1)}, abs(vSW.x));
        float bottom = smoothstep(${(-SH).toFixed(1)}, ${(-SH + 25).toFixed(1)}, vSW.y);
        diffuseColor.rgb *= side * bottom;`);
  };
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH, 1, 1), strata);
  wall.position.set(0, -SH / 2, CUT_Z);
  wall.receiveShadow = true;
  group.add(wall);

  const lining = new THREE.MeshStandardMaterial({ color: 0x6c7177, roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.25 });
  const cutFace = new THREE.MeshStandardMaterial({ color: 0x9c968c, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8e9298, metalness: 0.8, roughness: 0.4 });

  // ---------- the Loop: the straight tunnel, cut open lengthwise ----------
  const L = TUNNEL.x1 - TUNNEL.x0, tz = TUNNEL.z, tx = (TUNNEL.x0 + TUNNEL.x1) / 2, TR = TUNNEL.r;
  // Where the lining is, dy above the tunnel's axis (its back half, behind the cut).
  const wallZ = (dy) => tz - Math.sqrt(Math.max(0, TR * TR - dy * dy));
  // Colour-changing LED rings every 4 m, as in the Loop, washing the lining in their light: brightest
  // at each ring, a soft glow between; the rainbow runs twice along the tunnel and drifts (update()
  // turns it). Cars passing through pick up the colours too.
  const NR = Math.floor(L / 4), RING0 = TUNNEL.x1 - 2;
  const ledTime = { value: 0 };
  const ledWash = (mat, strength) => {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.ledT = ledTime;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLW;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvLW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
          uniform float ledT; varying vec3 vLW;`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          float ringU = (${RING0.toFixed(1)} - vLW.x) / 4.0;
          float dr = abs(fract(ringU + 0.5) - 0.5) * 4.0;                     // metres to the nearest ring
          vec3 hue = clamp(abs(mod(fract(ringU * ${(2 / NR).toFixed(5)} + ledT) * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
          vec3 led = pow(0.28 + 0.64 * hue, vec3(2.2));                         // the rings' own colour (HSL 0.8, 0.6), linear
          float onTube = step(${(TUNNEL.x0 + 0.5).toFixed(1)}, vLW.x) * step(vLW.x, ${(TUNNEL.x1 + 0.3).toFixed(1)});
          totalEmissiveRadiance += led * (0.06 + 0.75 * exp(-dr * dr * 1.4)) * ${strength.toFixed(2)} * onTube;`);
    };
    mat.customProgramCacheKey = () => `led-${strength}`;
    return mat;
  };
  const tube = halfTube(TR, L, "x", ledWash(lining.clone(), 1));
  tube.position.set(tx, TUNNEL.y, tz);
  tube.receiveShadow = true;
  group.add(tube);
  for (const sg of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.BoxGeometry(L, 0.3, 0.06), cutFace);
    rim.position.set(tx, TUNNEL.y + sg * (TUNNEL.r + 0.15), tz);
    group.add(rim);
  }
  // Segment joints every 1.5 m (half rings).
  const jg = new THREE.TorusGeometry(TR - 0.01, 0.014, 6, 64, Math.PI);
  jg.rotateY(Math.PI / 2); jg.rotateX(-Math.PI / 2);
  const joints = new THREE.InstancedMesh(jg, new THREE.MeshStandardMaterial({ color: 0x55534f, roughness: 1 }), Math.floor(L / 1.5));
  for (let i = 0; i < joints.count; i++) joints.setMatrixAt(i, m.makeTranslation(TUNNEL.x0 + 0.75 + i * 1.5, TUNNEL.y, tz));
  group.add(joints);
  // A full-width roadway: in the cutaway it shows as a slab across the tunnel.
  const road = new THREE.Mesh(new THREE.BoxGeometry(L, 0.3, 2 * (tz - wallZ(ROAD_Y - TUNNEL.y)) - 0.1),
    ledWash(new THREE.MeshStandardMaterial({ ...pbrRepeat("asphalt_02", L / 3.5, 1, base), color: 0x8a8a8e, roughness: 1 }), 0.45));
  road.position.set(tx, ROAD_Y - 0.15, tz);
  road.receiveShadow = true;
  group.add(road);
  // Cool-white LED strips along the crown and a slow chase of colour along the wall, as in the Loop.
  const strip = new THREE.Mesh(new THREE.BoxGeometry(L, 0.05, 0.1), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f0ff, emissiveIntensity: 2.2 }));
  strip.position.set(tx, TUNNEL.y + 0.85 * TR, wallZ(0.85 * TR) + 0.08);
  group.add(strip);
  const chaseMat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }",
    fragmentShader: `uniform float t; varying vec3 vP;
      void main() {
        float h = fract(vP.x * 0.012 - t * 0.05);
        vec3 c = 0.55 + 0.45 * cos(6.2832 * (h + vec3(0.0, 0.33, 0.67)));
        gl_FragColor = vec4(c * 0.55, 1.0);
      }`,
  });
  const chase = new THREE.Mesh(new THREE.BoxGeometry(L, 0.04, 0.04), chaseMat);
  chase.position.set(tx, TUNNEL.y - 0.3 * TR, wallZ(-0.3 * TR) + 0.04);
  group.add(chase);

  // Cameras and network switch cabinets along the wall: what the integration testing covered.
  const housing = new THREE.MeshStandardMaterial({ color: 0xe8e8e6, roughness: 0.5, metalness: 0.2 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x050608, metalness: 0.9, roughness: 0.08 });
  const ledOn = new THREE.MeshStandardMaterial({ color: 0x113322, emissive: 0x3dff8a, emissiveIntensity: 3 });
  for (let x = TUNNEL.x0 + 4; x < TUNNEL.x1 - 2; x += 8) {
    const cam = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.13), housing);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 16), lensMat);
    lens.rotation.z = Math.PI / 2; lens.position.x = 0.14;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 6), ledOn.clone());
    led.position.set(0.13, 0.035, 0.045);
    blink.push(led.material);
    cam.add(body, lens, led);
    cam.position.set(x, TUNNEL.y + 0.45 * TR, wallZ(0.45 * TR) + 0.15);
    cam.rotation.set(0, -0.35, -0.12);
    group.add(cam);
  }
  const panelTex = ledPanel();
  let focusCab = null;
  for (let x = TUNNEL.x0 + 9; x < TUNNEL.x1 - 4; x += 18) {
    const cab = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.3), new THREE.MeshStandardMaterial({ color: 0x9a9da2, metalness: 0.7, roughness: 0.38 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), new THREE.MeshStandardMaterial({ map: panelTex, emissive: 0xffffff, emissiveMap: panelTex, emissiveIntensity: 1.6 }));
    face.position.set(0, 0.18, 0.151);
    cab.add(box, face);
    cab.position.set(x, ROAD_Y + 0.75, wallZ(ROAD_Y + 0.75 - TUNNEL.y) + 0.22);
    group.add(cab);
    if (!focusCab || Math.abs(x + 8) < Math.abs(focusCab.position.x + 8)) focusCab = cab;
  }
  pickables.push({ id: "tunnel", object: tube, tagAnchor: focusCab, focus: { pos: new THREE.Vector3(focusCab.position.x + 2.5, TUNNEL.y + 0.4, tz + 8), target: focusCab.position.clone().setY(TUNNEL.y) } });
  for (const x of [-20, 20]) {
    const l = new THREE.PointLight(0xe6eeff, 40, 40, 1.4);
    l.position.set(x, TUNNEL.y + 1.0, tz + 1.2);
    group.add(l);
  }
  // Pools of light: additive decals on the rock face stand in for lamps (no per-pixel lighting cost).
  const poolTex = glowMap("rgba(255,178,90,1)");
  const pool = (x, y, w, h, o, color = 0xffb25a) => {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: poolTex, color, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    d.position.set(x, y, CUT_Z + 0.04);
    group.add(d);
    return d;
  };
  for (let x = TUNNEL.x0 + 3; x < TUNNEL.x1; x += 7) { pool(x, TUNNEL.y + TR + 0.9, 9, 3.4, 0.12, 0xdfe8ff); pool(x, TUNNEL.y - TR - 0.7, 9, 3.0, 0.08, 0xdfe8ff); }
  await nextFrame();

  // ---------- survey marks: depth every 10 m on the left, formation names on the right ----------
  // Painted on the face like an engineering section.
  const label = (text, w, h, px, font, color, align) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.font = `${px}px ${font}`; g.fillStyle = color; g.textBaseline = "middle"; g.textAlign = align;
    g.fillText(text, align === "left" ? 4 : w - 4, h / 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  };
  const mono = '"JetBrains Mono", ui-monospace, monospace', serif = '"Instrument Serif", Georgia, serif';
  const tick = new THREE.MeshBasicMaterial({ color: 0xf2efe8, transparent: true, opacity: 0.55, toneMapped: false, fog: false });
  for (const d of [10, 20, 30, 40]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(d % 20 ? 1.2 : 2.4, 0.05), tick);
    line.position.set(-15, -d, CUT_Z + 0.06);
    const txt = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), label(`−${d} m`, 256, 64, 40, mono, "rgba(242,239,232,0.8)", "left"));
    txt.position.set(-13, -d, CUT_Z + 0.06);
    group.add(line, txt);
  }
  for (const [name, y] of [["Red clay", -3.8], ["Limestone", -11.8], ["Shale", -26.7], ["Sandstone", -41.2]]) {
    const txt = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 1.0), label(name, 384, 80, 56, serif, "rgba(246,236,217,0.85)", "right"));
    txt.position.set(22, y - 0.9, CUT_Z + 0.06);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.03), tick);
    line.position.set(21.8, y, CUT_Z + 0.06);
    group.add(txt, line);
  }

  // The LED rings themselves (half rings, cut open with the tunnel).
  const rg = new THREE.TorusGeometry(TR - 0.07, 0.05, 8, 64, Math.PI);
  rg.rotateY(Math.PI / 2); rg.rotateX(-Math.PI / 2);
  const rings = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), NR);
  const ringCol = new THREE.Color();
  for (let i = 0; i < NR; i++) {
    rings.setMatrixAt(i, m.makeTranslation(RING0 - i * 4, TUNNEL.y, tz));
    rings.setColorAt(i, ringCol.setHSL(i / NR, 0.8, 0.6));
  }
  group.add(rings);

  // ---------- traffic: a steady stream through the tunnel ----------
  const car = carGeometries();
  const paints = [0xdcdcd8, 0x1f3a6e, 0x9e1b1f, 0x111214, 0x8c9096];   // pearl white, deep blue, red, black, silver
  // The cars carry their own reflections at full strength (main.js only adds a faint fill below ground).
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x07090c, metalness: 0.6, roughness: 0.05, envMap, envMapIntensity: 1.6 });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.75, envMap, envMapIntensity: 0.3 });
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const rimMat = new THREE.MeshStandardMaterial({ map: rimTexture(), metalness: 0.5, roughness: 0.4, envMap, envMapIntensity: 1 });
  const cars = paints.map((paint) => {
    const c = new THREE.Group();
    c.add(new THREE.Mesh(car.shell, ledWash(new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.3, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMap, envMapIntensity: 1 }), 0.2)),
      new THREE.Mesh(car.glass, glassMat), new THREE.Mesh(car.black, blackMat), new THREE.Mesh(car.lights, lightMat));
    c.userData.rims = car.wheels.map(([x, z]) => {
      const r = new THREE.Mesh(z > 0 ? car.rim : car.rimBack, rimMat);
      r.position.set(x, car.R, z);
      c.add(r);
      return r;
    });
    c.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    c.rotation.y = Math.PI;   // facing down the road (-x)
    group.add(c);
    return c;
  });
  // One car's headlights light the tunnel ahead of it.
  const beam = new THREE.SpotLight(0xf4f6ff, 70, 40, 0.5, 0.6, 1.3);
  beam.position.set(2.3, 0.64, 0);
  beam.target.position.set(14, 0.2, 0);
  cars[0].add(beam, beam.target);
  // Traffic streams through at 9 m/s (toward -x), evenly spaced and closer than the view is wide, so a
  // car is always in or near the frame as the camera sinks to the tunnel.
  const LANE = TUNNEL.x1 - TUNNEL.x0, SPACING = LANE / cars.length, SPEED = 9;

  // ---------- the clearing: a reception pit the machine breaks into ----------
  const C = CHAMBER, CW = C.x1 - C.x0, CH = C.y1 - C.y0;
  const bz = CUT_Z + BORE.r + 0.06;
  const conc = pbr("brushed_concrete_2", 1, base);
  const shotcrete = triplanar(new THREE.MeshStandardMaterial({ map: conc.map, roughnessMap: conc.roughnessMap, color: 0x787d81, roughness: 0.95, envMapIntensity: 0.2 }), 0.25);
  neutral(shotcrete, 0.149, 0.45, `
    vec3 q = vTriPos; bool fl = abs(vTriN.y) > 0.5;
    vec2 pn = fl ? q.xz / vec2(2.4, 2.4) : vec2((abs(vTriN.x) > 0.5 ? q.z : q.x) / 2.4, (q.y + 35.0) / 1.65);
    vec2 jd = abs(fract(pn) - 0.5) * (fl ? vec2(2.4) : vec2(2.4, 1.65)); vec2 je = (fl ? vec2(1.2) : vec2(1.2, 0.825)) - jd;
    diffuseColor.rgb *= 1.0 - 0.6 * (1.0 - smoothstep(0.012, 0.03, min(je.x, je.y)));
    vec2 tie = abs(jd - (fl ? vec2(9.0) : vec2(0.7, 0.45)));
    diffuseColor.rgb *= 1.0 - 0.6 * (1.0 - smoothstep(0.03, 0.045, length(tie)));
    if (!fl) wash = vec3(1.0, 0.80, 0.58) * 0.55 * exp(-max(-28.8 - q.y, 0.0) * 0.55);`);
  // An open-fronted room cut back into the rock: back wall, floor, ceiling and the far wall, facing in,
  // flush with the face. Back wall, floor and ceiling run on past its near edge, behind the face, so
  // looking in at an angle finds more room there, never a side wall seen edge-on.
  const CL = C.x0 - 8, zb = CUT_Z - C.back, zf = CUT_Z + C.front, zc = (zb + CUT_Z) / 2;
  const room = new THREE.Mesh(mergeGeometries([
    new THREE.PlaneGeometry(C.x1 - CL, CH).translate((CL + C.x1) / 2, (C.y0 + C.y1) / 2, zb),
    new THREE.PlaneGeometry(CW, zf - zb).rotateX(-Math.PI / 2).translate((C.x0 + C.x1) / 2, C.y0, (zb + zf) / 2),
    new THREE.PlaneGeometry(C.x0 - CL, CUT_Z - zb).rotateX(-Math.PI / 2).translate((CL + C.x0) / 2, C.y0, zc),
    new THREE.PlaneGeometry(C.x1 - CL, CUT_Z - zb).rotateX(Math.PI / 2).translate((CL + C.x1) / 2, C.y1, zc),
    new THREE.PlaneGeometry(CUT_Z - zb, CH).rotateY(-Math.PI / 2).translate(C.x1, (C.y0 + C.y1) / 2, zc),
  ]), shotcrete);
  room.receiveShadow = true;
  group.add(room);
  // Only the floor comes forward of the face (it carries the cradle); a lamp under the roof lights the room.
  const roomLight = new THREE.PointLight(0xffe6c8, 15, 22, 1.3);
  roomLight.position.set((C.x0 + C.x1) / 2, C.y1 - 0.7, CUT_Z - 3);
  group.add(roomLight);
  // Cast concrete lining round the opening, arched at the crown.
  const arch = (path, e) => {   // the opening's outline, grown by e
    const r = ARCH + e, x0 = C.x0 - e, x1 = C.x1 + e, y1 = C.y1 + e;
    path.moveTo(x0, C.y0); path.lineTo(x0, y1 - r); path.absarc(x0 + r, y1 - r, r, Math.PI, Math.PI / 2, true);
    path.lineTo(x1 - r, y1); path.absarc(x1 - r, y1 - r, r, Math.PI / 2, 0, true); path.lineTo(x1, C.y0); path.closePath();
    return path;
  };
  const surround = arch(new THREE.Shape(), 0.4);
  surround.holes.push(arch(new THREE.Path(), 0));
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(surround, { depth: 0.12, bevelEnabled: false, curveSegments: 24 }), new THREE.MeshStandardMaterial({ color: 0x66696c, roughness: 0.9 }));
  frame.position.z = CUT_Z;
  group.add(frame);
  // Gantry crane: an I-beam across the room, its hoist and hook (not on phones, where it would run behind the closing words).
  if (!isMobile) {
    const by = C.y1 - 0.95, gz = CUT_Z - 1.5, hx = 2.6, mid = (C.x0 + C.x1) / 2;
    group.add(new THREE.Mesh(mergeGeometries([
      new THREE.BoxGeometry(CW, 0.05, 0.3).translate(mid, by, gz), new THREE.BoxGeometry(CW, 0.36, 0.04).translate(mid, by - 0.2, gz),
      new THREE.BoxGeometry(CW, 0.05, 0.3).translate(mid, by - 0.4, gz), new THREE.BoxGeometry(0.55, 0.4, 0.4).translate(hx, by - 0.63, gz),
    ]), new THREE.MeshStandardMaterial({ color: 0xc9971f, roughness: 0.55 })));
    group.add(new THREE.Mesh(mergeGeometries([
      ...[-0.1, 0.1].map((dx) => new THREE.CylinderGeometry(0.014, 0.014, 1.5, 6).translate(hx + dx, by - 1.58, gz)),
      new THREE.TorusGeometry(0.13, 0.035, 8, 24, 4.4).rotateZ(2.4).translate(hx, by - 2.43, gz),
    ]), steel));
  }
  // Spare steel jacking pipes, stacked end-on, like the ones pushed in behind the machine.
  const pipeEnd = mergeGeometries([new THREE.CylinderGeometry(0.254, 0.254, 0.45, 32, 1, true).rotateX(Math.PI / 2), new THREE.CylinderGeometry(0.235, 0.235, 0.45, 32, 1, true).rotateX(Math.PI / 2),
    new THREE.RingGeometry(0.235, 0.254, 32).translate(0, 0, 0.225)]);
  const spares = [];
  for (let row = 0; row < 4; row++) for (let k = 0; k < 4 - row; k++) spares.push([4.4 + (k + row / 2) * 0.52, 0.255 + row * 0.45]);
  const stack = new THREE.InstancedMesh(pipeEnd, new THREE.MeshStandardMaterial({ color: 0x8a817a, metalness: 0.4, roughness: 0.6, side: THREE.DoubleSide }), spares.length * 2);
  spares.forEach(([x, y], i) => [0, 1].forEach((k) => stack.setMatrixAt(i * 2 + k, m.makeTranslation(x, C.y0 + y, CUT_Z - 4 - k * 0.5))));
  stack.castShadow = stack.receiveShadow = true;
  group.add(stack);
  // A string of lamps along the front of the ceiling.
  const lampGlow = new THREE.SpriteMaterial({ map: glowMap("rgba(255,214,160,1)"), color: 0xffd6a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const cord = Array.from({ length: 11 }, (_, i) => new THREE.Vector3(C.x0 + 0.4 + i * (CW - 0.8) / 10, C.y1 - 0.3 - (i % 2) * 0.28, CUT_Z - 0.7));
  const lampAt = cord.filter((_, i) => i % 2);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cord), 80, 0.012, 5), new THREE.MeshBasicMaterial({ color: 0x0a0a0a })),
    new THREE.Mesh(mergeGeometries(lampAt.map((v) => new THREE.SphereGeometry(0.075, 12, 8).translate(v.x, v.y - 0.1, v.z))), new THREE.MeshBasicMaterial({ color: 0xfff0d6, toneMapped: false })));
  for (const v of lampAt) {
    const s = new THREE.Sprite(lampGlow);
    s.position.set(v.x, v.y - 0.1, v.z + 0.1); s.scale.setScalar(1.5);
    group.add(s);
  }
  // Reception cradle the machine drives out onto.
  const cradleTop = BORE.y - 0.29;   // its rails just touch the shell
  group.add(new THREE.Mesh(mergeGeometries([
    ...[-0.16, 0.16].map((dz) => new THREE.BoxGeometry(3, 0.12, 0.1).translate(C.x0 + 1.5, cradleTop, bz + dz)),
    ...[0, 1.45, 2.9].map((dx) => new THREE.BoxGeometry(0.1, cradleTop - C.y0, 0.5).translate(C.x0 + 0.05 + dx, (cradleTop + C.y0) / 2, bz)),
  ]), steel));
  // Broken rock on the floor below where it comes through.
  const rubbleG = [];
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 30; i++) rubbleG.push(new THREE.DodecahedronGeometry(0.02 + rnd() * 0.06, 0).translate(C.x0 + 0.2 + rnd() * 1.4, C.y0 + 0.03, bz + (rnd() - 0.5) * 1.4));
  group.add(new THREE.Mesh(mergeGeometries(rubbleG), new THREE.MeshStandardMaterial({ color: 0x6f6658, roughness: 1, flatShading: true })));
  // Work lights on tripods.
  for (const [x, z, aim] of [[3.5, CUT_Z - 4.5, -1], [12.5, CUT_Z - 5.5, 7]]) {
    const mast = new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(0.03, 0.03, 2.6, 6).translate(0, 1.3, 0), new THREE.BoxGeometry(0.5, 0.3, 0.12).translate(0, 2.6, 0.04)]), steel);
    mast.position.set(x, C.y0, z);
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.22), new THREE.MeshBasicMaterial({ color: 0xfff4dc, toneMapped: false }));
    lamp.position.set(x, C.y0 + 2.6, z + 0.11);
    const spot = new THREE.SpotLight(0xffe7c4, 60, 22, 0.8, 0.7, 1.4);
    spot.position.set(x, C.y0 + 2.7, z + 0.3);
    spot.target.position.set(aim, BORE.y, bz);
    group.add(mast, lamp, spot, spot.target);
  }
  // A shaft from the clearing up to the Loop's service level, with a ladder: how the team gets down.
  const SR = 1.5, sx = C.x1 - 2.6, sTop = ROAD_Y - 0.35, sBot = C.y1;
  const shaft = halfTube(SR, sTop - sBot, "y", lining);
  shaft.position.set(sx, (sTop + sBot) / 2, CUT_Z + SR + 0.15);
  group.add(shaft);
  for (const sg of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.BoxGeometry(0.3, sTop - sBot, 0.06), cutFace);
    rim.position.set(sx + sg * (SR + 0.15), (sTop + sBot) / 2, CUT_Z + SR + 0.15);
    group.add(rim);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, sTop - C.y0, 0.05), steel);
    rail.position.set(sx + sg * 0.25, (sTop + C.y0) / 2, CUT_Z + 0.55);
    group.add(rail);
  }
  const rungs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6).rotateZ(Math.PI / 2), steel, Math.floor((sTop - C.y0) / 0.3));
  for (let i = 0; i < rungs.count; i++) rungs.setMatrixAt(i, m.makeTranslation(sx, C.y0 + 0.3 + i * 0.3, CUT_Z + 0.55));
  group.add(rungs);

  // The control station: a table, the screen running the GUI, a laptop, a stacklight.
  const station = new THREE.Group();
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x3c3f44, roughness: 0.6, metalness: 0.4 });
  station.add(new THREE.Mesh(mergeGeometries([
    new THREE.BoxGeometry(1.7, 0.05, 0.8).translate(0, 0.76, 0),
    ...[[-0.8, -0.35], [0.8, -0.35], [-0.8, 0.35], [0.8, 0.35]].map(([x, z]) => new THREE.BoxGeometry(0.04, 0.76, 0.04).translate(x, 0.38, z)),
  ]), deskMat));
  const screen = controlScreen();
  await nextFrame();
  const monitor = new THREE.Group();
  monitor.add(new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(0.98, 0.64, 0.04), new THREE.BoxGeometry(0.06, 0.3, 0.06).translate(0, -0.42, -0.03), new THREE.BoxGeometry(0.3, 0.02, 0.2).translate(0, -0.57, -0.03)]), new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.5 })));
  const display = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.575), new THREE.MeshBasicMaterial({ map: screen.tex, toneMapped: false }));
  display.position.z = 0.021;
  monitor.add(display);
  monitor.position.set(0.1, 0.78 + 0.58, -0.15);
  station.add(monitor);
  const laptop = new THREE.Group();
  laptop.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.015, 0.24), deskMat));
  const lid = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.22), new THREE.MeshBasicMaterial({ map: screen.tex, toneMapped: false, color: 0xcccccc }));
  lid.position.set(0, 0.11, -0.12); lid.rotation.x = -0.25;
  laptop.add(lid);
  laptop.position.set(-0.55, 0.79, 0.12); laptop.rotation.y = 0.4;
  station.add(laptop);
  const lights = [0xff2a1a, 0xffc020, 0x2bd65a].map((hex, i) => {
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: hex, emissiveIntensity: i === 2 ? 3 : 0.05 });
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.13, 16), mat);
    lens.position.set(1.1, 1.92 - i * 0.14, -0.2);
    station.add(lens);
    return mat;
  });
  station.add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 8).translate(1.1, 0.8, -0.2), steel));
  station.position.set(8.3, C.y0, CUT_Z - 1.6);
  station.rotation.y = -0.32;
  station.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  group.add(station);
  group.updateMatrixWorld(true);
  const screenAt = display.getWorldPosition(new THREE.Vector3());
  pickables.push({ id: "controls", object: station, focus: { pos: screenAt.clone().add(new THREE.Vector3(-0.55, 0.05, 1.6)), target: screenAt.clone() } });

  // ---------- the machine, boring toward the clearing ----------
  const bore = halfTube(BORE.r + 0.02, 1, "x", new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 1, side: THREE.DoubleSide }));
  group.add(bore);   // stretched each frame from the launch side to the machine
  // The machine: model x spans -0.14 m (cutter tips) to +1.0 m (tail); turned to drive along +x, in
  // line with its bore and pipe string.
  const { root: model, cutter } = await loadTBM(base, fetchAs);
  model.rotation.y = Math.PI;
  const tbm = new THREE.Group();
  tbm.add(model);
  group.add(tbm);
  const TIP = 0.14, TAIL = 1.0 + TIP;
  // Short steel jacking pipes pushed in behind it, ending at the machine's tail.
  const PIPE = 0.46, NP = Math.ceil((BORE.end - BORE.x0) / PIPE) + 2;
  const pipes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.254, 0.254, 0.45, 40).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5d5752, metalness: 0.55, roughness: 0.6 }), NP);
  pipes.castShadow = pipes.receiveShadow = true;
  pipes.frustumCulled = false;
  group.add(pipes);
  // Lamps along the bore, each throwing a pool of sodium light on the rock.
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffb25a, emissiveIntensity: 4 });
  const cage = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.7, roughness: 0.5 });
  for (let x = BORE.x0 + 6; x < C.x0 - 2; x += 11) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), lampMat);
    bulb.position.set(x, BORE.y + 1.6, CUT_Z + 0.25);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.25), cage);
    bracket.position.set(x, BORE.y + 1.68, CUT_Z + 0.13);
    group.add(bulb, bracket);
    pool(x, BORE.y + 1.0, 5.5, 4.6, 0.3);
  }
  const work = new THREE.SpotLight(0xffc27a, 45, 20, 0.5, 0.7, 1.5);
  work.target = tbm;
  group.add(work);
  // Spoil thrown off the face while the machine moves.
  const NS = 60;
  const spoil = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.03, 0), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 1 }), NS);
  spoil.frustumCulled = false;
  group.add(spoil);
  const bits = Array.from({ length: NS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
  pickables.push({ id: "tbm", object: tbm, dynamic: true, focus: { pos: new THREE.Vector3(-0.35, BORE.y + 0.3, CUT_Z + 2.9), target: new THREE.Vector3(BORE.end - 0.35, BORE.y, bz) } });

  // A lamp that travels with the camera below ground, so whatever part of the face is in view is lit.
  const headlamp = new THREE.PointLight(0xffe2c0, 0, 70, 1.3);
  group.add(headlamp);

  let lastX = BORE.x0, spin = 0, lastScreen = 0;
  return {
    group, pickables, envMap,
    // drive: 0..1, how far the machine has come; main.js maps the scroll to it.
    update(t, camera, drive = 1) {
      const dt = 1 / 60;
      chaseMat.uniforms.t.value = t * 0.001;
      blink.forEach((mat, i) => { mat.emissiveIntensity = Math.sin(t * 0.004 + i * 1.7) > 0.6 ? 0.4 : 3; });
      ledTime.value = (t * 0.00008) % 1;
      for (let i = 0; i < NR; i++) rings.setColorAt(i, ringCol.setHSL(((2 * i) / NR + ledTime.value) % 1, 0.8, 0.6));
      rings.instanceColor.needsUpdate = true;
      const d = t * 0.001 * SPEED;
      cars.forEach((c, i) => {
        c.position.set(TUNNEL.x1 - ((d + i * SPACING) % LANE), ROAD_Y, tz);
        for (const r of c.userData.rims) r.rotation.z = -d / car.R;   // rolling: forward is +x in the car's frame
      });
      // The machine: head at x, the bore and pipe string behind it back to the launch side.
      const x = THREE.MathUtils.lerp(BORE.x0 + 20, BORE.end, drive);
      const speed = Math.abs(x - lastX) / dt;
      lastX = x;
      tbm.position.set(x - TIP, BORE.y, bz);
      const boreEnd = Math.min(x, C.x0);
      bore.position.set((BORE.x0 + boreEnd) / 2, BORE.y, bz);
      bore.scale.set(1, boreEnd - BORE.x0, 1);
      let n = 0;
      for (let px = x - TAIL; px > BORE.x0 && n < NP; px -= PIPE) pipes.setMatrixAt(n++, m.compose(new THREE.Vector3(px - PIPE / 2, BORE.y, bz), q0, one));
      pipes.count = n;
      pipes.instanceMatrix.needsUpdate = true;
      spin += dt * (0.6 + Math.min(speed, 6) * 2.5);
      cutter.rotation.x = spin;
      work.position.set(x + 1.2, BORE.y + 2.4, CUT_Z + 7);   // from out front, so it doesn't rake across the rock
      // Spoil: a few chips per frame while it's moving, falling under gravity onto the floor.
      bits.forEach((b, i) => {
        if (b.life <= 0 && speed > 0.05 && Math.random() < 0.25) {
          b.p.set(x + 0.05, BORE.y + (Math.random() - 0.5) * 0.4, bz + 0.2 + Math.random() * 0.3);
          b.v.set(0.4 + Math.random() * 0.8, Math.random() * 0.9, 0.3 + Math.random() * 0.6);
          b.life = 0.6 + Math.random() * 0.5;
        }
        if (b.life > 0) {
          b.life -= dt; b.v.y -= 9.8 * dt; b.p.addScaledVector(b.v, dt);
          if (b.p.y < C.y0 + 0.03) { b.p.y = C.y0 + 0.03; b.v.set(0, 0, 0); }
        }
        spoil.setMatrixAt(i, m.compose(b.p, q0, b.life > 0 ? one : zero));
      });
      spoil.instanceMatrix.needsUpdate = true;
      // The GUI's screen redraws a few times a second when it can be seen; the stacklight shows RUN.
      if (t - lastScreen > 200 && camera.position.y < TUNNEL.y - 4) { screen.draw(t * 0.001); lastScreen = t; }
      lights[2].emissiveIntensity = 2.4 + Math.sin(t * 0.003) * 0.4;
      // The headlamp sits a little above and ahead of the camera, toward the face.
      headlamp.position.set(camera.position.x, camera.position.y + 3, THREE.MathUtils.clamp(camera.position.z - 6, CUT_Z + 3, CUT_Z + 22));
      headlamp.intensity = camera.position.y < -1 ? 95 * THREE.MathUtils.clamp((camera.position.z - CUT_Z) / 16, 0.45, 1) : 0;
    },
  };
}
