const { readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { Box3, Matrix4, Quaternion, Vector3 } = require('three');

const sceneDir = resolve(__dirname, '../../assets/models/scene');

function readAsset(file) {
  const data = readFileSync(resolve(sceneDir, file));
  if (!file.endsWith('.glb')) return { gltf: JSON.parse(data), binary: null };

  // GLB 的 JSON 區塊在前，內嵌的 BIN 區塊緊接在後。
  if (data.length < 28 || data.toString('ascii', 0, 4) !== 'glTF' || data.readUInt32LE(4) !== 2) {
    throw new Error(`${file} 不是有效的 GLB 2.0 檔案`);
  }
  const jsonEnd = 20 + data.readUInt32LE(12);
  if (jsonEnd + 8 > data.length || data.toString('ascii', 16, 20) !== 'JSON' ||
      data.toString('ascii', jsonEnd + 4, jsonEnd + 8) !== 'BIN\0') {
    throw new Error(`${file} 缺少 JSON 或 BIN 區塊`);
  }
  const binEnd = jsonEnd + 8 + data.readUInt32LE(jsonEnd);
  if (binEnd > data.length) throw new Error(`${file} 的 BIN 區塊不完整`);
  return { gltf: JSON.parse(data.toString('utf8', 20, jsonEnd)), binary: data.subarray(jsonEnd + 8, binEnd) };
}

function measureAsset(file) {
  const { gltf, binary } = readAsset(file);
  const buffers = gltf.buffers.map(({ uri, byteLength }) => {
    const bytes = uri ? readFileSync(resolve(sceneDir, uri)) : binary;
    if (!bytes || bytes.length < byteLength) throw new Error(`${file} 的緩衝區不完整：${uri ?? 'BIN'}`);
    return bytes;
  });
  const images = gltf.images?.flatMap(({ uri }) => {
    if (!uri) return [];
    readFileSync(resolve(sceneDir, uri));
    return [uri];
  }) ?? [];
  const bounds = new Box3();
  const vertex = new Vector3();

  function visit(index, parent) {
    const node = gltf.nodes[index];
    const local = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
      new Vector3(...(node.translation ?? [0, 0, 0])),
      new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
      new Vector3(...(node.scale ?? [1, 1, 1])),
    );
    const world = local.premultiply(parent);
    for (const { attributes } of gltf.meshes[node.mesh]?.primitives ?? []) {
      const accessor = gltf.accessors[attributes.POSITION];
      if (accessor.type !== 'VEC3' || accessor.componentType !== 5126 || accessor.sparse || accessor.bufferView === undefined) {
        throw new Error(`${file} 的頂點不是連續或交錯排列的三分量浮點數`);
      }
      const view = gltf.bufferViews[accessor.bufferView];
      const bytes = buffers[view.buffer];
      const stride = view.byteStride ?? 12;
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      for (let i = 0; i < accessor.count; i += 1) {
        const offset = start + i * stride;
        vertex.set(bytes.readFloatLE(offset), bytes.readFloatLE(offset + 4), bytes.readFloatLE(offset + 8));
        bounds.expandByPoint(vertex.applyMatrix4(world));
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  }

  const identity = new Matrix4();
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, identity);
  if (bounds.isEmpty()) throw new Error(`${file} 的場景沒有可量測的頂點`);
  const format = (vector) => vector.toArray().map((value) => value.toFixed(4)).join(', ');
  return {
    file,
    '最小 X, Y, Z': format(bounds.min),
    '最大 X, Y, Z': format(bounds.max),
    '寬 × 高 × 深': format(bounds.getSize(vertex)),
    '外部貼圖': images.join(', '),
  };
}

console.table(readdirSync(sceneDir).filter((file) => /\.(gltf|glb)$/.test(file)).map(measureAsset));
