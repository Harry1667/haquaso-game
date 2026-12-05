const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const path = resolve(__dirname, '../../assets/models/hero/Knight.glb');
const glb = readFileSync(path);

if (glb.length < 20 || glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2) {
  throw new Error(`${path} 不是有效的 GLB 2.0 檔案`);
}

// GLB 標頭佔 12 位元組，第一個區塊的長度與類型各佔 4 位元組。
const jsonEnd = 20 + glb.readUInt32LE(12);
if (glb.toString('ascii', 16, 20) !== 'JSON' || jsonEnd > glb.length) {
  throw new Error(`${path} 缺少完整的 JSON 區塊`);
}

const model = JSON.parse(glb.toString('utf8', 20, jsonEnd));
for (const section of ['animations', 'nodes']) {
  console.log(section);
  model[section].forEach(({ name }, i) => console.log(`  ${i} ${name ?? '（無名稱）'}`));
}
