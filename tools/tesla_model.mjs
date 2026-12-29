// The Loop's cars: "Tesla M3 model" by wintrez, CC BY 4.0 (credited in the Index and the README),
// https://sketchfab.com/3d-models/tesla-m3-model-3a602469d7874d1397efa67182198705
// Turns its GLB (8 MB, 247k triangles) into public/assets/tesla.bin + tesla.json for underground.js: parts
// grouped by finish, number plates dropped, simplified, quantised and meshopt-compressed.
//   npm i --no-save meshoptimizer && node tools/tesla_model.mjs <model.glb>
import { readFile, writeFile } from "node:fs/promises";
import { MeshoptSimplifier, MeshoptEncoder } from "meshoptimizer";

const LENGTH = 4.69;   // metres
// Finish: [the model's materials, triangles to aim for, largest error allowed as a share of the car's size].
const GROUPS = {
  paint: [["carpaint"], 15000, 0.0006],
  trim: [["BlackWash"], 2600, 0.002],
  tyre: [["TireRubber"], 3600, 0.012],
  interior: [["GlossyInterior", "BlackSuade", "interiorGray", "LightGrayInterior"], 4500, 0.04],
  glass: [["glass", "glassDark"], 2200, 0.001],
  chrome: [["Silver", "Mirror", "carBrand", "innerLightMetals"], 4200, 0.002],
  lamp: [["innerLights"], 1400, 0.008],
  tail: [["RedLight"], 900, 0.012],
  rim: [["Tire_Rims"], 1500, 0.002],      // one wheel's; underground.js places it four times
};

const glb = await readFile(process.argv[2]);
const jsonLength = glb.readUInt32LE(12), gltf = JSON.parse(glb.subarray(20, 20 + jsonLength)), bin = glb.subarray(28 + jsonLength);
const read = (i) => {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], size = { SCALAR: 1, VEC3: 3 }[a.type];
  const at = (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || 0;
  const [bytes, get] = { 5126: [4, "readFloatLE"], 5125: [4, "readUInt32LE"], 5123: [2, "readUInt16LE"] }[a.componentType];
  return Array.from({ length: a.count * size }, (_, k) => bin[get](at + Math.floor(k / size) * (stride || size * bytes) + (k % size) * bytes));
};
const parts = gltf.meshes.flatMap((m) => m.primitives).map((p) => ({
  material: gltf.materials[p.material].name, pos: read(p.attributes.POSITION), nor: read(p.attributes.NORMAL), idx: read(p.indices),
}));

// The model faces +z; ours faces +x, wheels on y = 0, in metres.
let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (const { pos } of parts) pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
const k = LENGTH / (hi[2] - lo[2]), cz = (hi[2] + lo[2]) / 2;
for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) {
  const [x, y, z] = p.pos.slice(i, i + 3), [nx, ny, nz] = p.nor.slice(i, i + 3);
  p.pos.splice(i, 3, (z - cz) * k, (y - lo[1]) * k, -x * k);
  p.nor.splice(i, 3, nz, ny, -nx);
}

// Axles, from the tyres: the model has all four in one mesh.
const tyres = parts.find((p) => p.material === "TireRubber").pos;
const span = (axis, test) => {
  let a = 1e9, b = -1e9;
  for (let i = 0; i < tyres.length; i += 3) if (test(tyres[i])) { a = Math.min(a, tyres[i + axis]); b = Math.max(b, tyres[i + axis]); }
  return [(a + b) / 2, (b - a) / 2];
};
const [front, radius] = span(0, (x) => x > 0), [rear] = span(0, (x) => x < 0);

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
const chunks = [], meta = { wheel: { front, rear, y: radius, z: 0 }, meshes: {} };
let offset = 0;
const push = (bytes) => { const at = offset; chunks.push(Buffer.from(bytes)); offset += bytes.length; return [at, bytes.length]; };
for (const [name, [materials, target, error]] of Object.entries(GROUPS)) {
  let pos = [], nor = [], idx = [];
  for (const p of parts.filter((q) => materials.includes(q.material))) {
    const base = pos.length / 3;
    pos = pos.concat(p.pos); nor = nor.concat(p.nor); idx = idx.concat(p.idx.map((i) => i + base));
  }
  if (name === "rim") {   // the front wheel on the +z side, centred on its axle
    idx = idx.filter((_, i) => { const v = idx[i - (i % 3)] * 3; return pos[v] > 0 && pos[v + 2] > 0; });
    let z = 0;
    for (const i of idx) z = Math.max(z, pos[i * 3 + 2]);
    meta.wheel.z = z;
    pos = pos.map((v, i) => v - [front, radius, z][i % 3]);
  }
  const P = new Float32Array(pos), N = new Float32Array(nor);
  const [simple, err] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(idx), P, 3, N, 3, [0.4, 0.4, 0.4], null, Math.min(target * 3, idx.length), error * 4.69 / MeshoptSimplifier.getScale(P, 3) , ["interior", "tyre"].includes(name) ? ["Prune"] : []);
  const [remap, count] = MeshoptEncoder.reorderMesh(simple, true, true);   // also renumbers simple
  const min = [0, 1, 2].map((a) => { let m = 1e9; for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) m = Math.min(m, P[i * 3 + a]); return m; });
  let size = 0;
  for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let a = 0; a < 3; a++) size = Math.max(size, P[i * 3 + a] - min[a]);
  // 12 bytes a vertex: uint16 position (within the part's cube) + pad, int8 normal + pad.
  const v = Buffer.alloc(count * 12);
  for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let a = 0; a < 3; a++) {
    v.writeUInt16LE(Math.round((P[i * 3 + a] - min[a]) / size * 65535), remap[i] * 12 + a * 2);
    v.writeInt8(Math.round(Math.max(-1, Math.min(1, N[i * 3 + a])) * 127), remap[i] * 12 + 8 + a);
  }
  const i16 = new Uint16Array(simple);
  if (count > 65535) throw new Error(`${name}: too many vertices`);
  // Vertex format 0: the one three.js's bundled decoder reads.
  meta.meshes[name] = {
    count, indices: i16.length, min, size,
    v: push(MeshoptEncoder.encodeVertexBufferLevel(new Uint8Array(v), count, 12, 2, 0)),
    i: push(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(i16.buffer), i16.length, 2)),
  };
  console.log(name, idx.length / 3, "->", i16.length / 3, "triangles,", count, "vertices, error", err.toFixed(5));
}
await writeFile("public/assets/tesla.bin", Buffer.concat(chunks));
await writeFile("public/assets/tesla.json", JSON.stringify(meta, (_, x) => (typeof x === "number" ? +x.toFixed(5) : x)));
console.log(`tesla.bin ${(offset / 1024).toFixed(0)} KB`);
