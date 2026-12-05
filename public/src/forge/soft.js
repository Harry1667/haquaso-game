// 丙：軟的武器（鞭子、鎖鏈、流星錘）會甩動。
// AI 轉出來的模型是一整塊沒有骨頭的網格，所以在這裡自己幫它長骨頭：
//   1. 沿著武器的長軸排一串骨頭，每個頂點依高度綁到最近的兩根（握柄那一段不動、流星錘的錘頭整顆一起動）；
//   2. 每一格用簡單的物理算每個關節的位置：根部跟著手，後面的關節有慣性、被重力往下拉、又被拉回原本的直線，
//      所以揮的時候尾巴會慢半拍甩過去，停下來會微微下垂。
// 平面圖（還沒有立體模型時）也用同一套，只是網格換成切成很多段的平面。
import * as THREE from 'three';

// 種類名稱裡有這些字就算軟的武器
const SOFT_KIND = /鞭|鏈|鍊|流星[錘鎚槌]|連枷|雙節棍|繩|索|緞帶|絲帶/;
const FLAIL_KIND = /流星[錘鎚槌]|連枷/;
const CHAIN_KIND = /鏈|鍊|雙節棍/;
export const SOFT_LENGTH = 1.9; // 軟的武器比一般武器長（公尺）
export const SOFT_REACH = 1.2; // 近戰多打得到多遠（公尺），乙會加在近戰距離上

const SEGMENTS = 10; // 會彎的那一段切成幾節
const SLICES = 28; // 量粗細用的切片數
const MAX_STEP = 1 / 30; // 物理一步最長多久，畫面卡頓時不會整條飛出去
const SNAP_DISTANCE = 2.5; // 根部一格內移動超過這麼遠（換武器、重生）就整條歸位

// 每一類的手感。base：握柄佔全長幾成（不會彎）；stiffBase／stiffTip：根部和尾端被拉回直線的力道（越小越軟）；
// gravity：往下垂的力道；drag：每一格保留多少速度（越大甩得越久）
const PROFILES = {
  whip: { base: 0.2, stiffBase: 20, stiffTip: 2.2, gravity: 9, drag: 0.95 },
  chain: { base: 0.16, stiffBase: 20, stiffTip: 2, gravity: 13, drag: 0.955 },
  flail: { base: 0.3, stiffBase: 26, stiffTip: 2.4, gravity: 15, drag: 0.96 },
};

// 這把武器是不是軟的；是的話回傳它的類型（whip｜chain｜flail），不是就回傳 ''
export function softType(data) {
  if ((data.use || 'weapon') !== 'weapon' || data.effect) return '';
  if (data.mode && data.mode !== 'grip') return '';
  const text = `${data.kind || ''}`;
  if (!SOFT_KIND.test(text)) return '';
  return FLAIL_KIND.test(text) ? 'flail' : CHAIN_KIND.test(text) ? 'chain' : 'whip';
}

// 還沒有立體模型時用的平面：沿著長邊切很多段才彎得起來
export function softPlaneGeometry(size) {
  return new THREE.PlaneGeometry(size, size, 1, SEGMENTS * 2);
}

const matrix = new THREE.Matrix4();
const inverse = new THREE.Matrix4();
const point = new THREE.Vector3();

// 幫 container 底下的網格長骨頭。
// 約定：container 自己的 +Y 是武器的長軸，握的位置在原點附近。原本的網格會被藏起來，換成綁了骨頭的版本。
// 回傳甩動用的資料；網格是空的或太短就回傳 null（維持原本硬的樣子）。
export function softify(container, type) {
  const profile = PROFILES[type] || PROFILES.whip;
  container.updateWorldMatrix(true, true);
  inverse.copy(container.matrixWorld).invert();
  const sources = [];
  container.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh && o.geometry?.attributes.position) sources.push(o);
  });
  if (!sources.length) return null;

  // 把每個網格的頂點換算到 container 的座標裡，之後骨頭也排在這個座標裡
  const parts = sources.map((mesh) => {
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(matrix.multiplyMatrices(inverse, mesh.matrixWorld));
    return { geometry, material: mesh.material };
  });
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const { geometry } of parts) {
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
  }
  const length = yMax - yMin;
  if (!(length > 0.0001)) return null;

  // 每一段有多粗：用來找流星錘頂端那顆又大又重的頭
  const radius = new Float32Array(SLICES);
  for (const { geometry } of parts) {
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const slice = Math.min(SLICES - 1, Math.floor(((pos.getY(i) - yMin) / length) * SLICES));
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > radius[slice]) radius[slice] = r;
    }
  }
  // 握柄結束的地方：至少要在手的上面一點
  const yBase = Math.max(yMin + length * profile.base, length * 0.06);
  let yHead = yMax; // 頭從哪裡開始；沒有頭就是頂端
  if (type === 'flail') {
    const firstSlice = Math.ceil(((yBase - yMin) / length) * SLICES);
    const middle = [...radius.slice(firstSlice)].sort((a, b) => a - b);
    const typical = middle[Math.floor(middle.length * 0.35)] || 0; // 鍊子那一段的粗細
    let slice = SLICES - 1;
    while (slice > firstSlice + 3 && radius[slice] > typical * 1.6) slice -= 1;
    // 頭最多佔全長四成半，免得整把都被當成頭
    yHead = Math.max(yMin + ((slice + 1) / SLICES) * length, yMax - length * 0.45);
  }
  // 會彎的範圍：握柄結束到頭的開始（往頭裡面伸一點點，接縫才不會被拉開）
  const yEnd = yHead < yMax ? yHead + (yMax - yHead) * 0.15 : yMax;
  const segment = (yEnd - yBase) / SEGMENTS;
  if (!(segment > 0.0001)) return null;

  // 骨頭：第 0 根是握柄（不動），第 1 到 SEGMENTS 根各管一節，全部直接掛在 container 底下
  const bones = [];
  for (let i = 0; i <= SEGMENTS; i += 1) {
    const bone = new THREE.Bone();
    bone.position.set(0, i === 0 ? 0 : yBase + (i - 1) * segment, 0);
    container.add(bone);
    bones.push(bone);
  }
  container.updateWorldMatrix(true, true);
  const skeleton = new THREE.Skeleton(bones);

  const meshes = [];
  for (const { geometry, material } of parts) {
    const pos = geometry.attributes.position;
    const index = new Uint16Array(pos.count * 4);
    const weight = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      // u：這個頂點在第幾節的中間（0 是第一節的正中間）
      const u = (y - yBase) / segment - 0.5;
      let a;
      let b;
      let mix; // a 佔 1 - mix，b 佔 mix
      if (y >= yHead || u >= SEGMENTS - 1) {
        a = b = SEGMENTS; // 頭整顆跟著最後一節
        mix = 0;
      } else if (u < 0) {
        a = 0; // 握柄和第一節之間平滑過渡
        b = 1;
        mix = Math.max(0, 1 + u * 2);
      } else {
        a = Math.floor(u) + 1;
        b = a + 1;
        mix = u - Math.floor(u);
      }
      index[i * 4] = a;
      index[i * 4 + 1] = b;
      weight[i * 4] = 1 - mix;
      weight[i * 4 + 1] = mix;
    }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.castShadow = true;
    mesh.frustumCulled = false; // 甩出去會超過原本的範圍，不要被當成畫面外而不畫
    container.add(mesh);
    mesh.updateWorldMatrix(true, false);
    mesh.bind(skeleton, mesh.matrixWorld);
    meshes.push(mesh);
  }
  for (const mesh of sources) mesh.visible = false;

  const joints = Array.from({ length: SEGMENTS + 1 }, () => new THREE.Vector3());
  const previous = joints.map(() => new THREE.Vector3());
  return { container, bones, meshes, joints, previous, yBase, segment, profile, ready: false };
}

const cPosition = new THREE.Vector3();
const cQuaternion = new THREE.Quaternion();
const cScale = new THREE.Vector3();
const up = new THREE.Vector3();
const rest = new THREE.Vector3();
const delta = new THREE.Vector3();
const swing = new THREE.Quaternion();
const world = new THREE.Matrix4();

// 每一格：算關節的位置，再把骨頭擺過去
export function updateSoft(rig, dt) {
  const { container, bones, joints, previous, yBase, segment, profile } = rig;
  if (!container.parent) return;
  container.updateWorldMatrix(true, false);
  container.matrixWorld.decompose(cPosition, cQuaternion, cScale);
  const scale = cScale.y;
  if (!(scale > 0)) return;
  up.set(0, 1, 0).applyQuaternion(cQuaternion);
  const restAt = (i) => rest.set(0, yBase + i * segment, 0).applyMatrix4(container.matrixWorld);
  const step = Math.min(Math.max(dt, 0), MAX_STEP);

  // 第一次、或根部突然跑很遠（換武器、主角重生）：整條擺回直線，不要從舊位置甩過來
  if (!rig.ready || joints[0].distanceTo(restAt(0)) > SNAP_DISTANCE) {
    for (let i = 0; i <= SEGMENTS; i += 1) previous[i].copy(joints[i].copy(restAt(i)));
    rig.ready = true;
  }
  if (step > 0) {
    joints[0].copy(restAt(0));
    for (let i = 1; i <= SEGMENTS; i += 1) {
      const t = i / SEGMENTS;
      // 慣性
      delta.subVectors(joints[i], previous[i]).multiplyScalar(profile.drag);
      previous[i].copy(joints[i]);
      joints[i].add(delta);
      // 重力
      joints[i].y -= profile.gravity * step * step;
      // 拉回原本的直線：根部硬、尾端軟
      const stiff = profile.stiffBase + (profile.stiffTip - profile.stiffBase) * t;
      joints[i].lerp(restAt(i), 1 - Math.exp(-stiff * step));
    }
    // 每一節的長度不能變
    const want = segment * scale;
    for (let pass = 0; pass < 3; pass += 1) {
      for (let i = 1; i <= SEGMENTS; i += 1) {
        delta.subVectors(joints[i], joints[i - 1]);
        const d = delta.length();
        if (d < 0.000001) joints[i].copy(joints[i - 1]).addScaledVector(up, want);
        else joints[i].copy(joints[i - 1]).addScaledVector(delta, want / d);
      }
    }
  }

  // 骨頭：第 k 節的骨頭放在第 k 個關節上，朝著下一個關節
  inverse.copy(container.matrixWorld).invert();
  for (let k = 0; k < SEGMENTS; k += 1) {
    delta.subVectors(joints[k + 1], joints[k]).normalize();
    swing.setFromUnitVectors(up, delta).multiply(cQuaternion);
    world.compose(joints[k], swing, cScale).premultiply(inverse);
    const bone = bones[k + 1];
    world.decompose(bone.position, bone.quaternion, bone.scale);
  }
}

// 給檢查用：尾端離「完全打直」的位置多遠（公尺）
export function softBend(rig) {
  rig.container.updateWorldMatrix(true, false);
  point.set(0, rig.yBase + SEGMENTS * rig.segment, 0).applyMatrix4(rig.container.matrixWorld);
  return rig.joints[SEGMENTS].distanceTo(point);
}
