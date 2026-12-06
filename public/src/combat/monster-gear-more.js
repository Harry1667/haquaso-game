// 乙（由甲代做外觀）：怪物配件的第二層細節。
// 第一層（monster-gear.js）決定每種怪物的主要輪廓；這裡再補更細的東西：
// 護甲片、鉚釘、鎖鏈、爪子、昆蟲的腿、翅膀骨架、晶簇、滴落的黏液等。
// 座標和第一層一樣，都是模型原始大小（rawHeight 那一組單位）在站姿下的位置。
import * as THREE from 'three';

const TAPER = new THREE.CylinderGeometry(0.7, 1, 1, 8); // 上細下粗，一段接一段會變成連續的彎角
const HORN_TIP = new THREE.ConeGeometry(1, 1, 8);
const THIN_RING = new THREE.TorusGeometry(1, 0.04, 6, 40);
const unit = (x, y, z) => new THREE.Vector3(x, y, z);
const up = unit(0, 1, 0);
const face = (dir) => new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());

// 一整根逐段變細的彎角。segments: [[方向, 長度], …]；每段半徑縮成 0.7 倍，最後接一個尖。
export function horn(part, bone, color, start, segments, radius, tip) {
  const at = start.clone();
  let r = radius;
  let last = segments[0][0];
  for (const [dir, length] of segments) {
    const d = dir.clone().normalize();
    part(bone, TAPER, color, at.clone().addScaledVector(d, length / 2), face(d), [r, length, r]);
    at.addScaledVector(d, length);
    r *= 0.7;
    last = d;
  }
  part(bone, HORN_TIP, color, at.clone().addScaledVector(last, tip / 2), face(last), [r, tip, r]);
}

export function addMoreDetails(type, { part, star, S }) {
  const { CONE, BOX, CYL, SPHERE, DOME, TORUS, GEM, v, quatOf, none } = S;
  // 兩點之間的一根細棒（骨架、鎖鏈、腿）
  const rod = (bone, a, b, color, radius, glow = false, shape = CYL) => {
    const from = v(...a);
    const to = v(...b);
    const mid = from.clone().add(to).multiplyScalar(0.5);
    part(bone, shape, color, mid, quatOf(to.clone().sub(from)), [radius, from.distanceTo(to), radius], glow);
  };
  MORE[type]?.({ part, star, rod, v, quatOf, none, CONE, BOX, CYL, SPHERE, DOME, TORUS, GEM });
}

const MORE = {
  // ── 骷髏戰士：腰甲裙片、背脊椎骨與旗幟、鼻護與頰甲、盔緣鉚釘、肩上符文、前臂刃、脛甲 ──
  skeleton({ part, star, rod, v, quatOf, none, CONE, BOX, SPHERE, TORUS, DOME }) {
    const IRON = 0x3b3944;
    const IRON_LIGHT = 0x5a5866;
    const RUST = 0x7c4c36;
    const BONE = 0xded6bc;
    const BRASS = 0xa07c38;
    const GLOW = 0x7dffb0;
    // 腰甲裙片：前面和兩側一圈疊起來的鐵片，每片有黃銅鉚釘
    for (let i = 0; i < 7; i += 1) {
      const a = (i - 3) * 0.42;
      const x = Math.sin(a) * 0.36;
      const z = Math.cos(a) * 0.34;
      const tilt = quatOf(v(Math.sin(a) * 0.5, -1, Math.cos(a) * 0.5)).multiply(new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), a));
      part('hips', BOX, i % 2 ? IRON : IRON_LIGHT, v(x, 0.34, z), tilt, [0.15, 0.24, 0.03]);
      part('hips', BOX, BRASS, v(x * 1.02, 0.43, z * 1.02), tilt, [0.15, 0.03, 0.04]);
      part('hips', SPHERE, BRASS, v(x * 1.05, 0.28, z * 1.05), none, [0.02, 0.02, 0.02]);
    }
    // 背脊：一節一節的椎骨尖刺，往下漸小
    for (let i = 0; i < 6; i += 1) {
      part('spine', CONE, BONE, v(0, 0.58 + i * 0.1, -0.4 - (i % 2) * 0.02), quatOf(v(0, 0.35, -1)), [0.055 - i * 0.004, 0.2 - i * 0.012, 0.055 - i * 0.004]);
    }
    // 背後破旗：一塊布掛在胸後，中間一顆發光魔星
    part('chest', BOX, 0x5b1d28, v(0, 0.72, -0.42), none, [0.34, 0.62, 0.02]);
    part('chest', BOX, BRASS, v(0, 1.04, -0.42), none, [0.36, 0.03, 0.04]);
    for (let i = 0; i < 4; i += 1) part('chest', CONE, 0x5b1d28, v(-0.12 + i * 0.08, 0.38, -0.42), quatOf(v(0, -1, 0)), [0.045, 0.14, 0.02]);
    star('chest', v(0, 0.74, -0.44), 0.1, GLOW, Math.PI);
    // 旗子掛在兩肩上的肩帶，旗子才不會懸在空中
    for (const sx of [-1, 1]) rod('chest', [sx * 0.17, 1.04, -0.42], [sx * 0.2, 1.22, -0.3], BRASS, 0.025);
    // 頭盔：鼻護、兩側頰甲、盔緣一圈鉚釘、額頭發光紋
    part('head', BOX, IRON_LIGHT, v(0, 1.62, 0.33), none, [0.07, 0.32, 0.05]);
    for (const sx of [-1, 1]) {
      part('head', BOX, IRON, v(sx * 0.34, 1.52, 0.18), quatOf(v(0, 1, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), sx * 0.5)), [0.1, 0.34, 0.04]);
      part('head', BOX, GLOW, v(sx * 0.14, 1.78, 0.37), none, [0.1, 0.025, 0.02], true);
      part('head', CONE, RUST, v(sx * 0.22, 1.82, 0.4), quatOf(v(sx * 0.4, 0.6, 1)), [0.03, 0.13, 0.03]);
    }
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      part('head', SPHERE, BRASS, v(Math.cos(a) * 0.5, 1.98, Math.sin(a) * 0.46), none, [0.028, 0.028, 0.028]);
    }
    // 肩甲上的發光符文、肩帶、鎖鏈
    for (const sx of [-1, 1]) {
      const bone = sx > 0 ? 'upperarml' : 'upperarmr';
      part(bone, BOX, GLOW, v(sx * 0.36, 1.4, 0.07), quatOf(v(sx * 0.6, 1, 0.1)), [0.03, 0.12, 0.02], true);
      part(bone, BOX, GLOW, v(sx * 0.36, 1.4, -0.07), quatOf(v(sx * 0.6, 1, -0.1)), [0.03, 0.12, 0.02], true);
      for (let i = 0; i < 4; i += 1) {
        part('chest', TORUS, BRASS, v(sx * (0.22 + i * 0.04), 1.14 - i * 0.07, 0.28 + (i % 2) * 0.01), i % 2 ? quatOf(v(1, 0, 0)) : none, [0.035, 0.035, 0.035]);
      }
      // 前臂刃：從護腕往前長出的一根骨刃
      const arm = sx > 0 ? 'lowerarml' : 'lowerarmr';
      part(arm, CONE, BONE, v(sx * 0.58, 1.1, 0.14), quatOf(v(0, 0, 1)), [0.05, 0.4, 0.04]);
      part(arm, BOX, RUST, v(sx * 0.58, 1.1, 0.1), none, [0.14, 0.14, 0.03]);
      // 脛甲：長條護板、黃銅腳環、鞋尖爪
      const leg = sx > 0 ? 'lowerlegl' : 'lowerlegr';
      part(leg, BOX, IRON, v(sx * 0.17, 0.22, 0.13), none, [0.12, 0.3, 0.03]);
      part(leg, BOX, BRASS, v(sx * 0.17, 0.1, 0.12), none, [0.14, 0.03, 0.05]);
      part(leg, DOME, RUST, v(sx * 0.17, 0.4, 0.01), none, [0.13, 0.06, 0.13]);
      const toe = sx > 0 ? 'toesl' : 'toesr';
      for (let i = 0; i < 3; i += 1) part(toe, CONE, BONE, v(sx * 0.17 + (i - 1) * 0.06, 0.05, 0.2), quatOf(v(0, -0.15, 1)), [0.022, 0.1, 0.022]);
    }
  },

  // ── 飛蟲：翅膀骨架、背脊刺、腹部側刺、護目環、昆蟲的腿、交叉的大顎刃、腹部發光紋 ──
  flyer({ part, star, rod, v, quatOf, none, CONE, BOX, CYL, SPHERE, TORUS }) {
    const GOLD = 0xc99a2e;
    const DARK = 0x2a2230;
    const GLOW = 0xffb347;
    const BONE = 0xf2ead2;
    // 翅膀：沿著每一節翅骨拉一根金屬骨架，再往後長出細長的翅脈
    const joints = {
      L: [[0.38, 2.02, -0.31], [1.03, 1.87, -0.54], [1.38, 1.64, -0.42], [1.64, 1.33, -0.28]],
      R: [[-0.38, 2.02, -0.31], [-1.03, 1.87, -0.54], [-1.38, 1.64, -0.42], [-1.64, 1.33, -0.28]],
    };
    for (const s of ['L', 'R']) {
      const j = joints[s];
      for (let i = 0; i < 3; i += 1) {
        rod(`Wing${i + 1}${s}`, j[i], j[i + 1], i % 2 ? DARK : GOLD, 0.035);
        part(`Wing${i + 2}${s}`, SPHERE, GOLD, v(...j[i + 1]), none, [0.06, 0.06, 0.06]);
      }
      for (let i = 0; i < 3; i += 1) {
        const sx = s === 'L' ? 1 : -1;
        rod(`Wing${i + 2}${s}`, [j[i + 1][0], j[i + 1][1], j[i + 1][2]], [j[i + 1][0] + sx * 0.12, j[i + 1][1] - 0.6, j[i + 1][2] - 0.02], DARK, 0.02);
      }
    }
    // 背脊刺：沿著背後一路排下來
    for (let i = 0; i < 6; i += 1) {
      part('Body1', CONE, i % 2 ? DARK : GOLD, v(0, 2.12 - i * 0.14, -0.64 - Math.sin(i * 0.55) * 0.02), quatOf(v(0, 0.2, -1)), [0.055, 0.22 - i * 0.015, 0.055]);
    }
    // 腹部兩側的尖刺與護環之間的發光細線
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        part('Body1', CONE, i % 2 ? GOLD : DARK, v(sx * (0.62 + i * 0.04), 1.6 + i * 0.22, -0.03), quatOf(v(sx * 1, -0.35, 0)), [0.06, 0.26, 0.06]);
      }
    }
    for (let i = 0; i < 2; i += 1) part('Body1', CYL, GLOW, v(0, 1.69 + i * 0.22, -0.03), none, [0.6 + i * 0.05, 0.015, 0.64 + i * 0.05], true);
    // 護目環：兩隻複眼外面各一圈金屬環，和眼睛上方的眉刺
    for (const sx of [-1, 1]) {
      part('Head', TORUS, GOLD, v(sx * 0.3, 2.3, 0.46), none, [0.2, 0.2, 0.2]);
      part('Head', CONE, DARK, v(sx * 0.32, 2.58, 0.4), quatOf(v(sx * 0.4, 1, 0.5)), [0.05, 0.22, 0.05]);
      // 大顎刃：從嘴邊交叉向內彎
      part('Head', CONE, BONE, v(sx * 0.12, 1.95, 0.42), quatOf(v(-sx * 0.8, -0.5, 0.5)), [0.05, 0.32, 0.05]);
    }
    // 昆蟲的腿：三對，每對兩節加腳尖和關節球
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const y = 1.95 - i * 0.2;
        const z = 0.34 - i * 0.28;
        const knee = [sx * 0.8, y - 0.1, z + 0.12];
        const foot = [sx * 0.95, y - 0.65, z + 0.15];
        rod('Body1', [sx * 0.52, y, z], knee, DARK, 0.04);
        rod('Body1', knee, foot, GOLD, 0.03);
        part('Body1', SPHERE, GOLD, v(...knee), none, [0.06, 0.06, 0.06]);
        part('Body1', CONE, BONE, v(foot[0], foot[1] - 0.06, foot[2]), quatOf(v(0, -1, 0)), [0.03, 0.14, 0.03]);
      }
    }
    // 腹部下方的發光斑紋
    for (let i = 0; i < 3; i += 1) star('Body1', v((i - 1) * 0.3, 1.38 - Math.abs(i - 1) * 0.04, 0.48), 0.07, GLOW);
  },

  // ── 幽靈（亡魂神官）：細光環加慢轉的符文、彎角、發光瞳孔、骨白肩甲、尾端鬼火、手腕鎖鏈（左骷髏墜、右提燈）、指尖利爪、胸前魂晶 ──
  ghost({ part, star, rod, v, quatOf, none, CONE, BOX, SPHERE, TORUS, GEM, DOME, CYL }) {
    const SPIRIT = 0x9a6cff;
    const CYAN = 0x6ff0ff;
    const BONE = 0xe6def5;
    const IRON = 0x4a4560;
    const BRASS = 0xd19a3c;
    // 頭上的光環：一圈細環，上面一圈慢慢轉的符文刻度（繞頭頂中心轉）
    const tilt = quatOf(v(0, 1, 0.22)).multiply(new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI / 2));
    part('Head', THIN_RING, CYAN, v(0, 3.18, 0.1), tilt, [0.52, 0.52, 0.52], true);
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      const r = 0.52;
      part('@spin:0.7:0.1', BOX, i % 2 ? SPIRIT : CYAN, v(Math.cos(a) * r, 3.18 + Math.sin(a) * r * 0.22, 0.1 + Math.sin(a) * r), quatOf(v(Math.cos(a), 0.1, Math.sin(a))), [0.045, 0.14, 0.03], true);
    }
    // 兩根彎角：一整根逐段變細，比原來的錐子細緻
    for (const sx of [-1, 1]) {
      horn(part, 'Head', BONE, v(sx * 0.3, 2.65, 0.0), [[v(sx * 0.45, 1, -0.1), 0.26], [v(sx * 0.7, 0.95, -0.15), 0.22], [v(sx * 0.6, 1, -0.1), 0.2]], 0.1, 0.26);
      part('Head', CYL, BRASS, v(sx * 0.33, 2.7, -0.01), quatOf(v(sx * 0.5, 1, -0.1)), [0.12, 0.04, 0.12]);
      // 眉骨上的小刺
      part('Head', CONE, BONE, v(sx * 0.36, 2.5, 0.52), quatOf(v(sx * 0.5, 1, 0.8)), [0.04, 0.2, 0.04]);
    }
    // 發光瞳孔：嵌在兩隻大眼睛前面，像在盯著人
    for (const sx of [-1, 1]) {
      part('Head', SPHERE, CYAN, v(sx * 0.33, 2.2, 0.62), none, [0.1, 0.13, 0.04], true);
      part('Head', SPHERE, 0x15121a, v(sx * 0.33, 2.2, 0.655), none, [0.035, 0.07, 0.02]);
    }
    // 額頭符文
    star('Head', v(0, 2.6, 0.52), 0.09, CYAN);
    // 頭後鬼火鬃：一排往後上方飄的火舌
    for (let i = 0; i < 5; i += 1) {
      const a = (i - 2) * 0.36;
      part('Head', CONE, i % 2 ? CYAN : SPIRIT, v(Math.sin(a) * 0.42, 2.4 + Math.cos(a) * 0.28, -0.45), quatOf(v(Math.sin(a) * 0.9, 0.7, -1)), [0.08, 0.5 - Math.abs(a) * 0.2, 0.08], true);
    }
    // 骨白肩甲：圓頂加一圈青色細邊，肩上三根小火舌
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1;
      part(`UpperArm${s}`, DOME, BONE, v(sx * 0.46, 1.74, -0.12), quatOf(v(sx * 0.6, 1, 0)), [0.26, 0.17, 0.26]);
      part(`UpperArm${s}`, THIN_RING, CYAN, v(sx * 0.46, 1.74, -0.12), quatOf(v(sx * 0.6, 1, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI / 2)), [0.27, 0.27, 0.27], true);
      for (let i = -1; i <= 1; i += 1) {
        part(`UpperArm${s}`, CONE, i ? SPIRIT : CYAN, v(sx * (0.5 + i * 0.07), 1.98 - Math.abs(i) * 0.05, -0.12 + i * 0.09), none, [0.05, 0.26 - Math.abs(i) * 0.06, 0.05], true);
      }
    }
    // 胸前魂晶：骨環扣著一顆發光的魂晶
    part('Torso', TORUS, BONE, v(0, 1.22, 0.33), none, [0.12, 0.12, 0.12]);
    part('Torso', GEM, CYAN, v(0, 1.22, 0.34), none, [0.07, 0.11, 0.055], true);
    // 繞身體的晶片：八片發光的細長晶片，高低交錯，加一圈細環，一起慢慢轉（繞身體中心轉）
    part('@spin:-0.45:-0.25', THIN_RING, SPIRIT, v(0, 1.1, -0.25), quatOf(v(0, 1, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI / 2)), [1.08, 1.08, 1.08], true);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const r = 1.08;
      const y = 1.1 + (i % 2 ? 0.18 : -0.12);
      const pos = v(Math.cos(a) * r, y, -0.25 + Math.sin(a) * r);
      part('@spin:-0.45:-0.25', GEM, i % 2 ? SPIRIT : CYAN, pos, none, [0.085, i % 2 ? 0.32 : 0.24, 0.085], true);
      part('@spin:-0.45:-0.25', SPHERE, 0xffffff, pos, none, [0.03, 0.03, 0.03], true);
    }
    // 尾端：一串越來越小的鬼火加幾顆飄著的光點
    for (const [bone, x, y, z, r] of [['Body2', 0, 1.0, -0.1, 0.16], ['Body3', -0.2, 0.74, -0.18, 0.13], ['Body4', 0.07, 0.46, -0.2, 0.1], ['Body4', 0.1, 0.25, -0.22, 0.07]]) {
      part(bone, SPHERE, CYAN, v(x, y, z), none, [r, r, r], true);
      part(bone, CONE, SPIRIT, v(x, y + r * 1.8, z), none, [r * 0.55, r * 2.4, r * 0.55], true);
    }
    for (const [x, y, z, r] of [[0.5, 0.95, -0.15, 0.06], [-0.52, 0.78, -0.2, 0.05], [0.38, 0.4, -0.35, 0.045], [-0.34, 0.3, -0.3, 0.045]]) {
      part('Body3', SPHERE, CYAN, v(x, y, z), none, [r, r, r], true);
    }
    // 手腕：骨環加一條鎖鏈。左手垂著小骷髏墜，右手提著一盞鬼火燈籠
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1;
      part(`LowerArm${s}`, TORUS, BONE, v(sx * 1.1, 0.98, -0.07), quatOf(v(sx, -0.5, 0)), [0.17, 0.17, 0.17]);
      for (let i = 0; i < 5; i += 1) {
        part(`LowerArm${s}`, TORUS, i % 2 ? IRON : BONE, v(sx * 1.12, 0.86 - i * 0.1, -0.07), i % 2 ? quatOf(v(1, 0, 0)) : none, [0.045, 0.07, 0.045]);
      }
    }
    part('LowerArmL', SPHERE, BONE, v(1.12, 0.31, -0.07), none, [0.09, 0.09, 0.09]);
    part('LowerArmL', BOX, 0x241f33, v(1.09, 0.33, 0.0), none, [0.028, 0.028, 0.02]);
    part('LowerArmL', BOX, 0x241f33, v(1.15, 0.33, 0.0), none, [0.028, 0.028, 0.02]);
    // 右手的燈籠：頂蓋、四根黃銅柱、發光的鬼火、底座
    const lx = -1.12;
    part('LowerArmR', CONE, BRASS, v(lx, 0.46, -0.07), none, [0.11, 0.1, 0.11]);
    part('LowerArmR', CYL, BRASS, v(lx, 0.38, -0.07), none, [0.1, 0.025, 0.1]);
    part('LowerArmR', CYL, BRASS, v(lx, 0.18, -0.07), none, [0.1, 0.025, 0.1]);
    part('LowerArmR', SPHERE, CYAN, v(lx, 0.28, -0.07), none, [0.075, 0.1, 0.075], true);
    part('LowerArmR', CONE, SPIRIT, v(lx, 0.36, -0.07), none, [0.04, 0.12, 0.04], true);
    for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      part('LowerArmR', BOX, BRASS, v(lx + dx * 0.085, 0.28, -0.07 + dz * 0.085), none, [0.016, 0.2, 0.016]);
    }
    // 指尖利爪：每根手指接一根亮白的尖爪
    for (const [name, x, y, z, dx, dy, dz] of [['Middle3', 1.16, 0.73, 1.09, 0, -0.45, 1], ['Index3', 1.03, 0.96, 1.03, -0.3, -0.2, 1], ['Pinky3', 1.3, 0.61, 0.88, 0.3, -0.6, 1], ['Thumb3', 0.86, 1.18, 0.65, -0.7, 0.2, 0.6]]) {
      for (const s of ['L', 'R']) {
        const sx = s === 'L' ? 1 : -1;
        part(`${name}${s}`, CONE, 0xfff6ff, v(sx * x + sx * dx * 0.07, y + dy * 0.07, z + dz * 0.1), quatOf(v(sx * dx, dy, dz)), [0.035, 0.26, 0.035]);
      }
    }
  },

  // ── 綠團子：兩側晶簇、眉脊、背脊尖刺、底部一圈刺裙、滴落的黏液、身上長出的小眼球 ──
  blob({ part, star, rod, v, quatOf, none, CONE, BOX, SPHERE, TORUS, GEM, DOME }) {
    const TOX = 0x74ff7c;
    const DEEP = 0x1f5a2c;
    const SLIME = 0x62c85a;
    const TEETH = 0xf4f0d8;
    // 兩側的晶簇：每邊一叢高低不同的晶柱
    for (const sx of [-1, 1]) {
      for (const [dx, dy, dz, h, lean] of [[0, 0.5, 0.0, 0.6, 0.9], [0.05, 0.62, 0.25, 0.42, 0.6], [0.02, 0.4, -0.28, 0.5, 1.2], [0.1, 0.8, -0.05, 0.38, 0.4]]) {
        part('Head', CONE, dy > 0.55 ? TOX : DEEP, v(sx * (0.88 + dx), dy + 0.15, dz), quatOf(v(sx * lean, 1, 0)), [0.09, h, 0.09], dy > 0.55);
        part('Head', GEM, TOX, v(sx * (0.95 + dx + lean * h * 0.35), dy + 0.15 + h * 0.4, dz), none, [0.05, 0.07, 0.05], true);
      }
    }
    // 眉脊：眼睛上方兩塊壓低的硬殼，上面各兩根小刺
    for (const sx of [-1, 1]) {
      part('Head2', BOX, DEEP, v(sx * 0.27, 1.26, 0.98), quatOf(v(sx * 0.4, 1, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(v(0, 0, 1), -sx * 0.45)), [0.3, 0.07, 0.14]);
      for (let i = 0; i < 2; i += 1) part('Head2', CONE, TEETH, v(sx * (0.15 + i * 0.2), 1.36 - i * 0.03, 0.98), quatOf(v(0, 1, 0.4)), [0.03, 0.14, 0.03]);
    }
    // 背脊尖刺：從頭頂往後一路排到底，由大到小
    for (let i = 0; i < 6; i += 1) {
      const t = i / 5;
      part('Head3', CONE, i % 2 ? DEEP : SLIME, v(0, 1.72 - t * 0.9, -0.5 - t * 0.5), quatOf(v(0, 0.6 - t * 0.4, -1)), [0.08 - t * 0.02, 0.42 - t * 0.12, 0.08 - t * 0.02]);
    }
    // 底部一圈刺裙，像一圈往外撐的小尖牙
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      part('Body', CONE, i % 2 ? DEEP : SLIME, v(Math.cos(a) * 0.95, 0.12, Math.sin(a) * 0.95), quatOf(v(Math.cos(a), -0.35, Math.sin(a))), [0.07, 0.3, 0.07]);
    }
    // 滴落的黏液：嘴邊和身側各掛幾滴，下面一顆水滴
    for (const [x, y, z] of [[-0.45, 0.62, 1.02], [0.2, 0.6, 1.05], [0.55, 0.64, 0.95], [-0.9, 0.85, 0.5], [0.95, 0.7, 0.4]]) {
      part('Head', CONE, SLIME, v(x, y - 0.15, z), quatOf(v(0, -1, 0)), [0.055, 0.32, 0.055]);
      part('Head', SPHERE, SLIME, v(x, y - 0.36, z), none, [0.07, 0.085, 0.07]);
    }
    // 身上長出的小眼球：兩顆，帶眼白、瞳孔和一圈綠肉
    for (const [x, y, z, r] of [[-0.72, 1.0, 0.72, 0.15], [0.7, 1.28, 0.6, 0.12]]) {
      part('Head2', SPHERE, DEEP, v(x, y, z), none, [r * 1.35, r * 1.35, r * 1.2]);
      part('Head2', SPHERE, 0xf4f0d8, v(x, y, z + r * 0.35), none, [r, r, r]);
      part('Head2', SPHERE, 0x15121a, v(x, y, z + r * 1.1), none, [r * 0.45, r * 0.55, r * 0.3]);
    }
    // 背上發光的毒囊：三顆串在一起
    for (let i = 0; i < 3; i += 1) part('Head3', SPHERE, TOX, v((i - 1) * 0.3, 1.45 - Math.abs(i - 1) * 0.1, -0.78), none, [0.09, 0.09, 0.09], true);
  },
};
