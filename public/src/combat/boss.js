// 乙：熔渣魔。程序化卡通岩甲、熔爐核心與動作表現；戰鬥數值維持原設定。
import * as THREE from 'three';
import { takeBlind } from './status.js';
import { guardDamage } from './effects.js';
import { STYLE_LABEL } from '../core/rules.js';
import { burst, ring, shake } from './fx.js';
import { showTip, showBossAnnouncement } from './hud.js';

export const BOSS_DEF = {
  type: 'boss', name: '熔渣魔', hp: 260, weak: 'smash', resist: '', hover: 0,
  radius: 2.8, targetHeight: 4.5, speed: 0, cooldown: 1.8,
  hint: '外殼每失去四分之一血量就改變；只有當前弱點有效，其他方式都被擋住',
};

const WEAKNESSES = ['smash', 'slash', 'shoot', 'magic'];
const CRACK_COLORS = { smash: 0xff521a, slash: 0x71ff91, shoot: 0x59caff, magic: 0xce72ff };
const ATTACKS = ['slap', 'bombs', 'shockwave'];
const WINDUPS = { slap: 1.1, bombs: 1.1, shockwave: 1.35 };
const SLAP_RADIUS = 7;
const SLAP_ANGLE = Math.PI / 3;
const BOMB_RADIUS = 1.7;
const BOMB_FLIGHT = 1.15;
const WAVE_SPEED = 7;
const WAVE_HEIGHT = 0.65;
const WAVE_HALF_WIDTH = 0.42;
const WEAKNESS_TRANSITION = 1;

// 岩甲、裂縫與兵器殘骸都由幾何生成。大塊輪廓共用幾何，不需要貼圖或外部模型。
export function createBossAppearance() {
  const root = new THREE.Group();
  root.name = '熔渣魔外觀';
  const gradient = new THREE.DataTexture(Uint8Array.from([88, 170, 255]), 3, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...extra });
  const iron = toon(0x424755);
  const crust = toon(0x232633);
  const glow = toon(0xff6223, { emissive: 0xff521a, emissiveIntensity: 1.25 });
  const lava = toon(0xff7630, { emissive: 0xff3c12, emissiveIntensity: 0.8 });
  const ash = toon(0x777887);
  const steel = toon(0xb3bbc3);
  const handle = toon(0x684b3e);
  const black = toon(0x100e1a);
  const outline = toon(0x100e1a, { side: THREE.BackSide });
  // 第三個材質仍是弱點發光材質，保留既有驗證與受擊閃光所用的介面。
  const materials = [iron, crust, glow, lava, ash, steel, handle, black, outline];
  const rock = new THREE.IcosahedronGeometry(1, 0);
  rock.computeVertexNormals();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const shard = new THREE.ConeGeometry(1, 1, 4);
  const pieces = [];

  function mesh(geometry, material, parent, position = [0, 0, 0], scale = [1, 1, 1]) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(...position);
    part.scale.set(...scale);
    part.castShadow = material !== outline;
    part.receiveShadow = material !== outline;
    parent.add(part);
    return part;
  }

  function group(name, parent, position) {
    const part = new THREE.Group();
    part.name = name;
    part.position.set(...position);
    parent.add(part);
    return part;
  }

  // 每塊岩甲包含自己的黑邊和裝飾；死亡時整塊分離，不會留下懸空武器。
  function chunk(name, parent, position, scale, material = iron) {
    const part = group(name, parent, position);
    mesh(rock, material, part, [0, 0, 0], scale);
    mesh(rock, outline, part, [0, 0, 0], scale.map((value) => value * 1.035));
    pieces.push({ part });
    return part;
  }

  function seam(parent, points, radius = 0.04, material = lava) {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    return mesh(new THREE.TubeGeometry(curve, Math.max(8, points.length * 3), radius, 4, false), material, parent);
  }

  const torso = group('上半身重心', root, [0, 1.9, 0]);
  const chest = chunk('熔爐胸甲', torso, [0, 0.56, 0], [1.45, 1.1, 1.0]);
  const waist = chunk('腰部爐渣', torso, [0, -0.44, -0.08], [1.15, 0.66, 0.85], crust);
  chunk('左胸岩板', torso, [-0.94, 0.6, 0.46], [0.66, 0.8, 0.54], ash).rotation.z = -0.22;
  chunk('右胸岩板', torso, [0.95, 0.7, 0.34], [0.67, 0.72, 0.58], crust).rotation.z = 0.35;
  for (const side of [-1, 1]) {
    chunk(side < 0 ? '左腿' : '右腿', root, [side * 0.8, 0.94, 0], [0.68, 0.91, 0.66], crust);
    const foot = chunk(side < 0 ? '左岩足' : '右岩足', root, [side * 0.92, 0.4, 0.45], [0.84, 0.44, 1.03]);
    seam(foot, [[-0.4, 0.15, 0.67], [-0.1, 0.23, 0.8], [0.18, 0.08, 0.86]], 0.045);
  }

  // 兩隻長臂與寬大的岩拳形成清楚的人形；右拳稍大，拍擊方向更容易辨認。
  const leftArm = group('左臂關節', torso, [-1.48, 0.88, 0]);
  const rightArm = group('右臂關節', torso, [1.48, 0.88, 0]);
  for (const [index, arm] of [leftArm, rightArm].entries()) {
    const side = index === 0 ? -1 : 1;
    const shoulder = chunk(`${side < 0 ? '左' : '右'}肩甲`, arm, [side * 0.12, 0, 0], [0.77, 0.66, 0.75], crust);
    chunk(`${side < 0 ? '左' : '右'}前臂`, arm, [side * 0.22, -0.55, 0], [0.53, 0.7, 0.53]);
    const fist = chunk(`${side < 0 ? '左' : '右'}熔岩拳`, arm, [side * 0.33, -1.12, 0.2], [0.67 + index * 0.12, 0.7, 0.72]);
    seam(shoulder, [[-0.35, 0.3, 0.5], [-0.14, 0.06, 0.66], [0.12, -0.1, 0.64], [0.3, -0.35, 0.48]]);
    seam(fist, [[-0.4, 0.32, 0.48], [-0.18, 0.1, 0.64], [0.16, 0.2, 0.64], [0.36, -0.2, 0.5]], 0.055);
    for (let finger = 0; finger < 3; finger += 1) {
      mesh(box, crust, fist, [-0.32 + finger * 0.32, -0.24, 0.54], [0.25, 0.46, 0.24]);
    }
  }
  seam(chest, [[-0.8, 0.65, 0.58], [-0.54, 0.38, 0.83], [-0.7, 0.05, 0.82], [-0.45, -0.36, 0.87]], 0.055);
  seam(chest, [[0.64, 0.7, 0.64], [0.79, 0.43, 0.75], [0.56, 0.15, 0.95], [0.8, -0.25, 0.7]], 0.055);
  seam(chest, [[-0.75, 0.55, -0.62], [-0.44, 0.25, -0.92], [-0.6, -0.35, -0.75]], 0.055);
  seam(waist, [[-0.6, 0.15, 0.59], [-0.15, 0.28, 0.75], [0.2, 0.04, 0.8], [0.6, 0.1, 0.58]], 0.05);

  // 矮厚頭部、倒八眉和爐柵嘴；頭頂三根不等高的冷卻爐渣形成獨特剪影。
  const head = chunk('爐冠頭部', torso, [0, 1.73, 0.03], [0.88, 0.66, 0.72], crust);
  mesh(box, black, head, [0, 0.02, 0.61], [1.22, 0.28, 0.13]);
  for (const side of [-1, 1]) {
    const eye = mesh(box, lava, head, [side * 0.31, 0.02, 0.69], [0.43, 0.09, 0.035]);
    eye.rotation.z = side * 0.17;
    mesh(box, iron, head, [side * 0.34, 0.2, 0.63], [0.66, 0.18, 0.24]).rotation.z = side * 0.2;
  }
  mesh(box, lava, head, [0, -0.3, 0.56], [0.74, 0.24, 0.12]);
  for (let i = 0; i < 4; i += 1) mesh(box, crust, head, [-0.3 + i * 0.2, -0.3, 0.65], [0.09, 0.32, 0.1]);
  for (const [x, y, lean] of [[-0.48, 0.47, 0.25], [0.08, 0.58, -0.1], [0.5, 0.4, -0.28]]) {
    const horn = mesh(shard, iron, head, [x, y, -0.1], [0.23, 0.52, 0.26]);
    horn.rotation.z = lean;
  }

  // 胸口是一圈厚岩框包住的熔爐。四色加四個幾何圖示，辨識不只依賴顏色。
  const furnace = group('弱點熔爐', chest, [0, -0.02, 0.92]);
  mesh(new THREE.TorusGeometry(0.65, 0.15, 5, 12), black, furnace);
  const core = mesh(new THREE.CylinderGeometry(0.57, 0.57, 0.12, 12), glow, furnace, [0, 0, 0.03]);
  core.rotation.x = Math.PI / 2;
  const pulseRing = mesh(new THREE.TorusGeometry(0.73, 0.045, 4, 24), glow, furnace, [0, 0, 0.05]);
  for (let i = 0; i < 6; i += 1) {
    const angle = i / 6 * Math.PI * 2;
    mesh(rock, ash, furnace, [Math.sin(angle) * 0.68, Math.cos(angle) * 0.68, 0.14], [0.08, 0.08, 0.06]);
  }
  const icons = Object.fromEntries(WEAKNESSES.map((style) => [style, group(`弱點圖示-${style}`, furnace, [0, 0, 0.15])]));
  mesh(box, black, icons.smash, [0, -0.1, 0], [0.12, 0.58, 0.06]);
  mesh(box, black, icons.smash, [0, 0.2, 0], [0.58, 0.22, 0.08]);
  mesh(box, black, icons.slash, [0, 0.05, 0], [0.13, 0.55, 0.06]);
  mesh(shard, black, icons.slash, [0, 0.37, 0], [0.12, 0.18, 0.05]);
  mesh(box, black, icons.slash, [0, -0.22, 0], [0.4, 0.08, 0.06]);
  mesh(box, black, icons.slash, [0, -0.32, 0], [0.09, 0.2, 0.06]);
  const bowIcon = mesh(new THREE.TorusGeometry(0.31, 0.04, 4, 16, Math.PI), black, icons.shoot, [-0.1, 0, 0]);
  bowIcon.rotation.z = -Math.PI / 2;
  mesh(box, black, icons.shoot, [-0.1, 0, 0], [0.04, 0.62, 0.06]);
  mesh(box, black, icons.shoot, [0.08, 0, 0.02], [0.6, 0.045, 0.06]);
  mesh(shard, black, icons.shoot, [0.39, 0, 0.02], [0.1, 0.18, 0.05]).rotation.z = -Math.PI / 2;
  const star = new THREE.Shape();
  for (let i = 0; i < 8; i += 1) {
    const a = i * Math.PI / 4;
    const radius = i % 2 === 0 ? 0.4 : 0.12;
    if (i === 0) star.moveTo(Math.sin(a) * radius, Math.cos(a) * radius);
    else star.lineTo(Math.sin(a) * radius, Math.cos(a) * radius);
  }
  star.closePath();
  mesh(new THREE.ShapeGeometry(star), black, icons.magic);
  for (const [style, icon] of Object.entries(icons)) icon.visible = style === 'smash';

  // 吞下的兵器露在不同輪廓上：劍柄、缺口斧刃、斷弦弓、嵌晶法杖頭。
  const sword = group('半熔劍柄', chest, [-1.05, 0.8, -0.32]);
  sword.rotation.set(-0.18, 0.22, 0.38);
  mesh(box, steel, sword, [0, 0.18, 0], [0.21, 0.66, 0.09]);
  mesh(box, lava, sword, [0, 0.03, 0], [0.3, 0.14, 0.15]);
  mesh(box, steel, sword, [0, 0.53, 0], [0.7, 0.12, 0.15]);
  mesh(box, handle, sword, [0, 0.83, 0], [0.17, 0.5, 0.17]);
  mesh(rock, steel, sword, [0, 1.12, 0], [0.18, 0.15, 0.14]);
  const axe = group('熔斷斧刃', chest, [1.17, 0.24, -0.26]);
  axe.rotation.z = -0.65;
  mesh(box, handle, axe, [0, 0.45, 0], [0.15, 1.25, 0.15]);
  const blade = new THREE.Shape();
  blade.moveTo(0.04, 0.46); blade.lineTo(0.52, 0.37); blade.lineTo(0.8, 0.54);
  blade.lineTo(0.64, 0.7); blade.lineTo(0.78, 0.87); blade.lineTo(0.5, 1.04); blade.lineTo(0.04, 0.91); blade.closePath();
  mesh(new THREE.ExtrudeGeometry(blade, { depth: 0.13, bevelEnabled: false }), steel, axe);
  const bow = group('斷弦弓殘骸', waist, [-1.02, 0.28, -0.15]);
  bow.rotation.set(0.12, -0.3, -0.45);
  seam(bow, [[0, -0.55, 0], [-0.4, -0.3, 0], [-0.55, 0.16, 0], [-0.32, 0.7, 0], [0, 0.95, 0]], 0.065, handle);
  seam(bow, [[0, 0.95, 0], [-0.07, 0.54, 0], [0.05, 0.36, 0]], 0.018, steel);
  const staff = group('法杖結晶殘骸', chest, [0.8, 1.0, -0.5]);
  staff.rotation.set(-0.25, 0, -0.24);
  mesh(box, handle, staff, [0, 0.3, 0], [0.12, 0.9, 0.12]);
  mesh(new THREE.TorusGeometry(0.22, 0.045, 4, 8), steel, staff, [0, 0.77, 0]);
  mesh(new THREE.OctahedronGeometry(0.17), lava, staff, [0, 0.77, 0]);

  for (const material of materials) {
    material.userData.baseEmissive = { color: material.emissive.clone(), intensity: material.emissiveIntensity };
  }
  let timeNow = 0;
  let pose = { attack: '', phase: 'idle', progress: 0, since: 0 };
  let weakChangedAt = -Infinity;
  let shattered = false;
  let disposed = false;

  function setPose(attack, phase, progress = 0) {
    if (pose.attack !== attack || pose.phase !== phase) pose.since = timeNow;
    pose.attack = attack;
    pose.phase = phase;
    pose.progress = THREE.MathUtils.clamp(progress, 0, 1);
  }

  function shatter(progress) {
    if (!shattered) {
      root.updateMatrixWorld(true);
      // 保留最後攻擊姿勢的世界轉換，再以根節點為基準各自崩落。
      for (let index = 0; index < pieces.length; index += 1) {
        const piece = pieces[index];
        root.attach(piece.part);
        piece.from = piece.part.position.clone();
        piece.rotation = piece.part.rotation.clone();
        piece.scale = piece.part.scale.clone();
        const angle = index * 2.399963;
        piece.dx = Math.sin(angle) * (0.65 + index % 3 * 0.25);
        piece.dz = Math.cos(angle) * (0.65 + index % 4 * 0.2);
      }
      shattered = true;
    }
    for (let index = 0; index < pieces.length; index += 1) {
      const piece = pieces[index];
      const p = Math.min(1, Math.max(0, progress * 1.25 - index % 4 * 0.06));
      piece.part.position.set(piece.from.x + piece.dx * p, Math.max(0.18, piece.from.y * (1 - p * p) + Math.sin(p * Math.PI) * 0.22), piece.from.z + piece.dz * p);
      piece.part.rotation.set(piece.rotation.x + p * (index % 2 ? 1.2 : -1.0), piece.rotation.y + p * piece.dx, piece.rotation.z + p * piece.dz);
      piece.part.scale.copy(piece.scale).multiplyScalar(1 - p * 0.28);
    }
  }

  return {
    root, materials, setPose,
    animate(time, deathProgress) {
      if (disposed) return;
      timeNow = time;
      if (deathProgress > 0) { shatter(deathProgress); return; }
      const breath = Math.sin(time * 1.6) * 0.035;
      torso.position.y = 1.9 + breath;
      torso.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, Math.sin(time * 0.9) * 0.025);
      leftArm.rotation.set(0.06, 0, -0.1);
      rightArm.rotation.set(-0.06, 0, 0.1);
      // 僅縮放核心和光環，不覆寫材質，保留受擊閃白與擊殺消散的控制權。
      const pulse = Math.max(0, 1 - (time - weakChangedAt) / WEAKNESS_TRANSITION);
      furnace.scale.setScalar(1 + Math.sin(time * 2.5) * 0.025 + pulse * 0.18);
      pulseRing.scale.setScalar(1 + pulse * 0.38);
      const t = pose.phase === 'windup' ? pose.progress : 1;
      const wind = t * t * (3 - 2 * t);
      const release = Math.min(1, Math.max(0, (time - pose.since) / 0.22));
      if (pose.phase === 'transition') {
        // 換殼整整一秒：挺胸、張臂、仰頭吼叫，同時放大新弱點核心。
        const roar = Math.sin(pose.progress * Math.PI);
        torso.position.y += roar * 0.3;
        torso.rotation.x = -roar * 0.18;
        head.rotation.x = -roar * 0.45;
        leftArm.rotation.z = -0.1 - roar * 0.8;
        rightArm.rotation.z = 0.1 + roar * 0.8;
        leftArm.rotation.x = rightArm.rotation.x = -roar * 0.7;
        furnace.scale.setScalar(1 + roar * 0.3);
        pulseRing.scale.setScalar(1 + roar * 0.55);
      } else if (pose.attack === 'slap') {
        // 拍擊：巨拳明顯舉至身後，鎖定扇形後才朝前掃下。
        torso.rotation.y = pose.phase === 'windup' ? -0.45 * wind : -0.45 + release * 0.9;
        rightArm.rotation.x = pose.phase === 'windup' ? 2.65 * wind : 2.65 - release * 4;
        rightArm.rotation.z = pose.phase === 'windup' ? -0.6 * wind : -0.6 + release * 0.85;
        leftArm.rotation.x = -0.35 * wind;
      } else if (pose.attack === 'bombs') {
        // 熔渣彈：雙臂向外張、昂頭蓄力，出彈時胸口前挺。
        const charge = pose.phase === 'windup' ? wind : 1 - release * 0.8;
        leftArm.rotation.z = -1.05 * charge;
        rightArm.rotation.z = 1.05 * charge;
        leftArm.rotation.x = rightArm.rotation.x = -1.6 * charge;
        head.rotation.x = -0.45 * charge;
        torso.rotation.x = -0.17 * charge;
      } else if (pose.attack === 'shockwave') {
        // 震波：下蹲、雙拳高舉；落招時同時砸地，與單手拍擊清楚區別。
        const charge = pose.phase === 'windup' ? wind : 1 - release;
        torso.position.y -= pose.phase === 'windup' ? 0.45 * wind : 0.45 + release * 0.15;
        torso.rotation.x = 0.14 * wind;
        leftArm.rotation.x = rightArm.rotation.x = -2.8 * charge;
        leftArm.rotation.z = -0.25 * charge;
        rightArm.rotation.z = 0.25 * charge;
      }
    },
    setWeakness(style) {
      const color = CRACK_COLORS[style] ?? CRACK_COLORS.smash;
      glow.color.setHex(color);
      glow.emissive.setHex(color);
      glow.userData.baseEmissive.color.setHex(color);
      for (const [key, icon] of Object.entries(icons)) icon.visible = key === style;
      weakChangedAt = timeNow;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      // 岩塊共用幾何與材質，必須去重後釋放，避免重複處理同一個 GPU 資源。
      const geometries = new Set();
      const allMaterials = new Set(materials);
      const nodes = [];
      root.traverse((part) => {
        nodes.push(part);
        if (part.geometry) geometries.add(part.geometry);
        if (part.material) {
          if (Array.isArray(part.material)) for (const material of part.material) allMaterials.add(material);
          else allMaterials.add(part.material);
        }
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of allMaterials) material.dispose();
      gradient.dispose();
      for (let i = nodes.length - 1; i >= 0; i -= 1) nodes[i].clear();
      pieces.length = 0;
      materials.length = 0;
      root.removeFromParent();
    },
  };
}

// 與一般怪物的動畫控制介面一致，擊殺慢動作不需要知道外觀有沒有骨架。
export function createBossModel() {
  const appearance = createBossAppearance();
  let time = 0;
  let action = 'idle';
  let actionTime = 0;
  let speed = 1;
  const duration = (key) => key === 'die' ? 0.6 : 1;
  function update(dt) {
    time += dt;
    actionTime += dt * speed;
    appearance.animate(time, action === 'die' ? Math.min(1, actionTime / duration('die')) : 0);
  }
  return {
    ...appearance,
    mixer: { update }, update,
    play(key, { restart = false, timeScale = 1 } = {}) {
      if (key !== action || restart) actionTime = 0;
      action = key;
      speed = timeScale;
      return duration(key) / timeScale;
    },
    duration,
    progress: () => Math.min(1, actionTime / duration(action)),
    setSpeed(value) { speed = value; },
    get currentKey() { return action; },
  };
}

// 直接從血量推導階段，大傷害跨越多個門檻時也會得到正確弱點。
export function syncBossWeakness(m) {
  if (!m.alive || m.hp <= 0) return false;
  const phase = Math.min(3, Math.floor((1 - m.hp / m.maxHp) * 4 + 1e-8));
  const weak = WEAKNESSES[phase];
  if (m.weak === weak) return false;
  m.weak = weak;
  m.resist = '';
  m.hint = `外殼已變成第 ${phase + 1} 階段：現在怕${STYLE_LABEL[weak]}，其他攻擊方式都被擋住`;
  const state = bossState(m);
  // 換殼會取消尚未落下的攻擊；吼叫結束後另留完整空檔讓玩家換武器。
  clearBossAttack(m);
  state.phase = 'transition';
  state.timer = WEAKNESS_TRANSITION;
  m.state = 'transition';
  m.model.play('roar', { restart: true });
  m.model.setPose('', 'transition', 0);
  m.model.setWeakness(weak);
  showBossAnnouncement(`熔渣魔的外殼變了！現在怕：${STYLE_LABEL[weak]}`);
  return true;
}

function bossState(m) {
  if (!m.boss) {
    m.boss = { phase: 'idle', attack: '', timer: 1.5, nextAttack: 0, telegraphs: [], bombs: [], wave: null, history: [] };
  }
  return m.boss;
}

function disposeMesh(mesh) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
}

export function clearBossAttack(m) {
  const state = m.boss;
  if (!state) return;
  for (const mesh of state.telegraphs) disposeMesh(mesh);
  for (const bomb of state.bombs) disposeMesh(bomb.mesh);
  if (state.wave) {
    disposeMesh(state.wave.mesh);
    if (state.wave.quake) disposeQuake(state.wave.quake);
  }
  state.telegraphs = [];
  state.bombs = [];
  state.wave = null;
  state.attack = '';
  state.phase = 'idle';
  state.timer = 1.5;
  m.state = 'idle';
  m.model.setPose('', 'idle');
}

function marker(game, geometry, at, color = 0xff341d, opacity = 0.5) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  mesh.position.copy(at);
  mesh.renderOrder = 4;
  game.scene.add(mesh);
  return mesh;
}

function circleMarker(game, at, radius) {
  const mesh = marker(game, new THREE.CircleGeometry(radius, 48), at);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function sectorGeometry(radius, halfAngle) {
  const vertices = [];
  const steps = 40;
  for (let i = 0; i < steps; i += 1) {
    const a = -halfAngle + i / steps * halfAngle * 2;
    const b = -halfAngle + (i + 1) / steps * halfAngle * 2;
    vertices.push(0, 0, 0, Math.sin(a) * radius, 0, Math.cos(a) * radius, Math.sin(b) * radius, 0, Math.cos(b) * radius);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

function clampLanding(at, zone) {
  const dx = at.x - zone.center.x, dz = at.z - zone.center.z;
  const length = Math.hypot(dx, dz);
  const limit = Math.max(0.5, zone.radius - BOMB_RADIUS);
  if (length > limit) {
    at.x = zone.center.x + dx / length * limit;
    at.z = zone.center.z + dz / length * limit;
  }
  at.y = zone.center.y + 0.065;
  return at;
}

function startAttack(m, game) {
  const state = m.boss;
  state.attack = ATTACKS[state.nextAttack];
  state.nextAttack = (state.nextAttack + 1) % ATTACKS.length;
  state.phase = 'windup';
  state.timer = WINDUPS[state.attack];
  state.history.push(state.attack);
  if (state.history.length > 24) state.history.shift();
  state.yaw = m.object3D.rotation.y;
  m.state = 'windup';
  m.model.play('attack', { restart: true });
  m.model.setPose(state.attack, 'windup', 0);
  const ground = m.position.clone();
  ground.y = m.zone.center.y + 0.065;
  if (state.attack === 'slap') {
    const sector = marker(game, sectorGeometry(SLAP_RADIUS, SLAP_ANGLE), ground);
    sector.rotation.y = state.yaw;
    state.telegraphs.push(sector);
    showTip('熔岩拍擊！離開<b>紅色扇形</b>，或按 Shift 翻滾躲開', WINDUPS.slap);
  } else if (state.attack === 'bombs') {
    const p = game.player.position;
    const direction = new THREE.Vector3(p.x - m.position.x, 0, p.z - m.position.z).normalize();
    if (direction.lengthSq() === 0) direction.set(0, 0, 1);
    const side = new THREE.Vector3(direction.z, 0, -direction.x);
    state.landings = [-1, 0, 1].map((offset) => clampLanding(p.clone().addScaledVector(side, offset * 2.6), m.zone));
    for (const at of state.landings) state.telegraphs.push(circleMarker(game, at, BOMB_RADIUS));
    showTip('熔渣彈！即將落在<b>三個紅圈</b>，離開落點或按 Shift 翻滾', WINDUPS.bombs + BOMB_FLIGHT);
  } else {
    const warning = marker(game, new THREE.RingGeometry(m.radius - WAVE_HALF_WIDTH, m.radius + WAVE_HALF_WIDTH, 96), ground, 0xffbd48, 0.8);
    warning.rotation.x = -Math.PI / 2;
    state.telegraphs.push(warning);
    showTip('全場震波！光環靠近時<b>迎著光環按 Shift 翻滾</b>，或按 Space 跳過去', WINDUPS.shockwave + 3);
  }
}

// 固定環帶寬度，視覺和碰撞都維持同一個厚度，不會隨半徑越變越粗。
// ---------- 震波的地裂表現 ----------
// 光環掃過的地方：地面裂開發紅光、石塊被頂起來再落下、前緣有一道火牆。只是畫面，判定仍然用光環的半徑。
const QUAKE_ROCKS = 220;
const QUAKE_CRACKS = 18;
const ROCK_TIME = 0.6; // 一塊石頭從頂起到落回去的秒數
const quakeDummy = new THREE.Object3D();
function createQuake(game, m, max) {
  const group = new THREE.Group();
  group.position.copy(m.position);
  group.position.y += 0.06;
  group.renderOrder = 4;
  // 放射狀的裂縫：鋸齒狀的發光條，長度跟著震波往外長
  const cracks = [];
  for (let i = 0; i < QUAKE_CRACKS; i += 1) {
    const angle = (i / QUAKE_CRACKS) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    const points = [];
    const steps = 14;
    for (let k = 0; k <= steps; k += 1) {
      const r = m.radius * 0.8 + (max - m.radius * 0.8) * (k / steps);
      const side = k === 0 ? 0 : (Math.random() - 0.5) * 0.9;
      const width = 0.2 * (1 - k / steps) + 0.05;
      const cx = Math.cos(angle) * r - Math.sin(angle) * side;
      const cz = Math.sin(angle) * r + Math.cos(angle) * side;
      points.push(cx - Math.sin(angle) * width, 0, cz + Math.cos(angle) * width, cx + Math.sin(angle) * width, 0, cz - Math.cos(angle) * width);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const index = [];
    for (let k = 0; k < steps; k += 1) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xff5a1c, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    mesh.frustumCulled = false;
    geometry.setDrawRange(0, 0);
    group.add(mesh);
    cracks.push({ mesh, steps, from: m.radius * 0.8, span: max - m.radius * 0.8 });
  }
  // 被頂起來的石塊：每一塊有固定的位置，震波到了才跳起來
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x4a362e, emissive: 0xff4a12, emissiveIntensity: 0.16, roughness: 1, flatShading: true }), QUAKE_ROCKS);
  rocks.frustumCulled = false;
  const seeds = [];
  for (let i = 0; i < QUAKE_ROCKS; i += 1) {
    const r = m.radius + Math.random() ** 0.7 * (max - m.radius);
    seeds.push({ angle: Math.random() * Math.PI * 2, r, size: 0.12 + Math.random() * 0.3, height: 0.6 + Math.random() * 1.6, spin: (Math.random() - 0.5) * 9, start: -1 });
    quakeDummy.scale.setScalar(0);
    quakeDummy.updateMatrix();
    rocks.setMatrixAt(i, quakeDummy.matrix);
  }
  group.add(rocks);
  // 前緣的火牆
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 72, 1, true), new THREE.MeshBasicMaterial({ color: 0xff8a2c, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  wall.frustumCulled = false;
  group.add(wall);
  game.scene.add(group);
  return { group, cracks, rocks, seeds, wall, age: 0, dust: 0, rumble: 0 };
}

function updateQuake(quake, radius, dt, m) {
  quake.age += dt;
  for (const crack of quake.cracks) {
    const done = THREE.MathUtils.clamp((radius - crack.from) / crack.span, 0, 1);
    crack.mesh.geometry.setDrawRange(0, Math.floor(done * crack.steps) * 6);
    crack.mesh.material.opacity = 0.7 + Math.sin(quake.age * 22) * 0.25;
  }
  for (let i = 0; i < quake.seeds.length; i += 1) {
    const seed = quake.seeds[i];
    if (seed.start < 0 && radius >= seed.r) seed.start = quake.age;
    if (seed.start < 0) continue;
    const t = (quake.age - seed.start) / ROCK_TIME;
    if (t >= 1.15) continue;
    const up = t < 1 ? Math.sin(Math.PI * t) : 0;
    quakeDummy.position.set(Math.cos(seed.angle) * seed.r, up * seed.height, Math.sin(seed.angle) * seed.r);
    quakeDummy.rotation.set(t * seed.spin, seed.angle, t * seed.spin * 0.7);
    quakeDummy.scale.setScalar(t < 1 ? seed.size * (0.5 + up * 0.7) : 0);
    quakeDummy.updateMatrix();
    quake.rocks.setMatrixAt(i, quakeDummy.matrix);
  }
  quake.rocks.instanceMatrix.needsUpdate = true;
  const pulse = 1.5 + Math.sin(quake.age * 26) * 0.35;
  quake.wall.scale.set(radius, pulse, radius);
  quake.wall.position.y = pulse / 2;
  // 前緣的塵土和持續的晃動
  quake.dust -= dt;
  if (quake.dust <= 0) {
    quake.dust = 0.05;
    for (let k = 0; k < 3; k += 1) {
      const a = Math.random() * Math.PI * 2;
      burst(new THREE.Vector3(m.position.x + Math.cos(a) * radius, m.position.y + 0.2, m.position.z + Math.sin(a) * radius), k ? 0x8a6a55 : 0xffa040, { count: 5, speed: 3, up: 4, lifeTime: 0.5 });
    }
  }
  quake.rumble -= dt;
  if (quake.rumble <= 0) {
    quake.rumble = 0.12;
    shake(0.09);
  }
}

function disposeQuake(quake) {
  quake.group.removeFromParent();
  quake.group.traverse((node) => {
    node.geometry?.dispose();
    node.material?.dispose();
  });
}

function setWaveRadius(mesh, radius) {
  const positions = mesh.geometry.attributes.position;
  const split = positions.count / 2;
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i), y = positions.getY(i);
    const length = Math.hypot(x, y) || 1;
    const target = radius + (i < split ? -WAVE_HALF_WIDTH : WAVE_HALF_WIDTH);
    positions.setXYZ(i, x / length * target, y / length * target, 0);
  }
  positions.needsUpdate = true;
  // 包圍球在出招時一次設足，不隨每格擴張重算或建立臨時物件。
}

function releaseAttack(m, game) {
  const state = m.boss;
  state.phase = 'active';
  m.state = 'recover';
  m.model.setPose(state.attack, 'active', 1);
  const p = game.player;
  if (state.attack === 'slap') {
    const dx = p.position.x - m.position.x, dz = p.position.z - m.position.z;
    const distance = Math.hypot(dx, dz);
    const angle = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - state.yaw), Math.cos(Math.atan2(dx, dz) - state.yaw)));
    // 地面紅色表示玩家腳底中心的危險區，不再偷偷加上身體半徑。
    const hit = distance <= SLAP_RADIUS
      && angle <= SLAP_ANGLE
      && p.position.y < m.position.y + 2.2;
    const impact = m.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 4, 0.15, Math.cos(state.yaw) * 4));
    burst(impact, 0xff5c1b, { count: 42, speed: 5.5, up: 1.4 });
    shake(0.45);
    state.timer = 0.35;
    // 扣血可能同步觸發敗北與清理；本次攻擊的狀態必須先寫完。
    if (hit && !takeBlind(m)) p.takeDamage(guardDamage(m, 20));
  } else if (state.attack === 'bombs') {
    const start = m.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * 1.7, 2.15, Math.cos(state.yaw) * 1.7));
    for (let i = 0; i < state.landings.length; i += 1) {
      const mesh = marker(game, new THREE.IcosahedronGeometry(0.42, 1), start, 0xff641c, 1);
      state.bombs.push({ mesh, from: start.clone(), to: state.landings[i], time: 0, duration: BOMB_FLIGHT + i * 0.1 });
    }
  } else {
    for (const mesh of state.telegraphs) disposeMesh(mesh);
    state.telegraphs = [];
    const at = m.position.clone();
    at.y += 0.2;
    const mesh = marker(game, new THREE.RingGeometry(m.radius - WAVE_HALF_WIDTH, m.radius + WAVE_HALF_WIDTH, 96), at, 0xffb443, 0.95);
    mesh.rotation.x = -Math.PI / 2;
    const offset = Math.hypot(m.position.x - m.zone.center.x, m.position.z - m.zone.center.z);
    state.wave = { mesh, radius: m.radius, hit: false, max: m.zone.radius + offset + 1 };
    state.wave.quake = createQuake(game, m, state.wave.max);
    mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), state.wave.max + WAVE_SPEED * 0.05 + WAVE_HALF_WIDTH);
    setWaveRadius(mesh, state.wave.radius);
    shake(0.6);
    burst(at, 0xff7a2a, { count: 60, speed: 9, up: 6, lifeTime: 0.8 });
  }
}

function updateActiveAttack(m, dt, game) {
  const state = m.boss;
  const p = game.player;
  if (state.attack === 'slap') {
    state.timer -= dt;
    return state.timer <= 0;
  }
  if (state.attack === 'bombs') {
    for (let i = state.bombs.length - 1; i >= 0; i -= 1) {
      const bomb = state.bombs[i];
      bomb.time += dt;
      const t = Math.min(1, bomb.time / bomb.duration);
      bomb.mesh.position.lerpVectors(bomb.from, bomb.to, t);
      bomb.mesh.position.y += Math.sin(Math.PI * t) * 5;
      bomb.mesh.rotation.x += dt * 3;
      bomb.mesh.rotation.z += dt * 4;
      if (t < 1) continue;
      const distance = Math.hypot(p.position.x - bomb.to.x, p.position.z - bomb.to.z);
      const hit = distance <= BOMB_RADIUS && p.position.y < m.position.y + 1.8;
      burst(bomb.to, 0xff711e, { count: 26, speed: 4, up: 2 });
      ring(bomb.to, 0xff7130, { from: 0.2, to: BOMB_RADIUS, lifeTime: 0.4 });
      disposeMesh(bomb.mesh);
      state.bombs.splice(i, 1);
      // 先移除落地彈，再扣血；死亡監聽者會同步清空其餘彈體。
      if (hit && !takeBlind(m)) p.takeDamage(guardDamage(m, 13));
      if (!p.alive || state.phase !== 'active') return true;
    }
    return state.bombs.length === 0;
  }
  const wave = state.wave;
  const previous = wave.radius;
  wave.radius += dt * WAVE_SPEED;
  setWaveRadius(wave.mesh, wave.radius);
  if (wave.quake) updateQuake(wave.quake, wave.radius, dt, m);
  // 使用前後半徑掃過的區間，避免低幀率時震波穿過玩家卻沒有判定。
  const distance = Math.hypot(p.position.x - m.position.x, p.position.z - m.position.z);
  if (!wave.hit && distance >= previous - WAVE_HALF_WIDTH && distance <= wave.radius + WAVE_HALF_WIDTH) {
    wave.hit = true;
    if (p.position.y - m.zone.center.y < WAVE_HEIGHT && !takeBlind(m)) p.takeDamage(guardDamage(m, 18));
    if (!p.alive || state.phase !== 'active') return true;
  }
  return wave.radius > wave.max;
}

export function updateBoss(m, dt, game) {
  m.position.y = m.zone.center.y;
  const state = bossState(m);
  if (!m.alive || !game.player.alive || game.player.zone !== m.zone) {
    if (state.phase !== 'idle') clearBossAttack(m);
    if (m.alive) m.model.play('idle');
    return;
  }
  syncBossWeakness(m);
  if (state.phase === 'transition') {
    state.timer -= dt;
    m.model.setPose('', 'transition', 1 - state.timer / WEAKNESS_TRANSITION);
    if (state.timer <= 0) {
      clearBossAttack(m);
      state.timer = Math.max(1.2, m.def.cooldown);
    }
    return;
  }
  if (state.phase === 'idle') {
    const target = Math.atan2(game.player.position.x - m.position.x, game.player.position.z - m.position.z);
    const diff = Math.atan2(Math.sin(target - m.object3D.rotation.y), Math.cos(target - m.object3D.rotation.y));
    m.object3D.rotation.y += THREE.MathUtils.clamp(diff, -dt * 0.85, dt * 0.85);
    state.timer -= dt;
    m.model.play('idle');
    if (state.timer <= 0) startAttack(m, game);
    return;
  }
  for (const telegraph of state.telegraphs) telegraph.material.opacity = 0.42 + Math.sin(game.time * 11) * 0.16;
  if (state.phase === 'windup') {
    state.timer -= dt;
    m.model.setPose(state.attack, 'windup', 1 - state.timer / WINDUPS[state.attack]);
    if (state.timer <= 0) releaseAttack(m, game);
    return;
  }
  if (updateActiveAttack(m, dt, game)) {
    clearBossAttack(m);
    state.timer = Math.max(1.2, m.def.cooldown);
  }
}
