// 甲：世界與操作。game.player、game.world 和事件的介面定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MOVE_SPEED = 5; // 每秒幾公尺
const ARENA_RADIUS = 28; // 場地半徑，超出會被擋回來
const PLAYER_RADIUS = 0.5;
const KNIGHT_MODEL_URL = '/assets/models/hero/Knight.glb';
const KNIGHT_SCALE = 1.7 / 2.47;
const ACTION_FADE = 0.12;
// 以內建劍的 +Y 方向為基準，以下角度使用弧度和掛點的局部座標。
const HAND_SLOT_ROTATION = {
  x: 0, // 正值把武器尖端從 +Y 轉向 +Z
  y: 0, // 繞武器的 +Y 長軸轉動，調整握柄或刀刃的朝向
  z: 0, // 正值把武器尖端從 +Y 轉向 -X
};
const KNIGHT_CLIPS = {
  idle: 'Idle',
  run: 'Running_A',
  attack_smash: '2H_Melee_Attack_Chop',
  attack_slash: '1H_Melee_Attack_Slice_Horizontal',
  attack_shoot: 'Throw',
  attack_magic: 'Spellcast_Shoot',
  hit: 'Hit_A',
  die: 'Death_A',
};
// 依右手掛點與武器尖端的軌跡估算，數字是動畫播到命中時的進度（0～1）。
const ATTACK_HIT_FRACTIONS = {
  attack_smash: 0.52,
  attack_slash: 0.24,
  attack_shoot: 0.54,
  attack_magic: 0.30,
};

let game;
let player;
let hpFill;
const cam = { yaw: 0, pitch: 0.42, dist: 8 };
const obstacles = []; // { x, z, r }：樹和石頭，主角和怪物都不能穿過

export async function init(g) {
  game = g;
  player = await createPlayer();
  buildScene();
  game.player = player;
  game.world = { obstacles, radius: ARENA_RADIUS };
  game.scene.add(player.object3D);
  buildHud();
  updateCamera(1);
}

export function update(dt) {
  player.update(dt);
  updateCamera(dt);
  hpFill.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
}

// ---------- 場景 ----------
function buildScene() {
  const { scene } = game;
  scene.background = new THREE.Color(0x9fd3ff);
  scene.fog = new THREE.Fog(0x9fd3ff, 40, 90);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b8f5a, 1.1));
  const sun = new THREE.DirectionalLight(0xfff2d6, 1.6);
  sun.position.set(12, 20, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 60 });
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 2, 48), new THREE.MeshLambertMaterial({ color: 0x7ec46a }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 用固定的種子擺幾棵「樹」和「石頭」，每次重新整理位置都一樣
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 16; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = 9 + rand() * 17;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const isTree = i % 2 === 0;
    const mesh = isTree
      ? new THREE.Mesh(new THREE.ConeGeometry(1.3, 4, 8), new THREE.MeshLambertMaterial({ color: 0x3f8f4a }))
      : new THREE.Mesh(new THREE.DodecahedronGeometry(0.9), new THREE.MeshLambertMaterial({ color: 0x9a9a9a }));
    mesh.position.set(x, isTree ? 2 : 0.5, z);
    mesh.castShadow = true;
    scene.add(mesh);
    obstacles.push({ x, z, r: isTree ? 0.9 : 1.0 });
  }
}

// ---------- 主角 ----------
async function createPlayer() {
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(KNIGHT_MODEL_URL);
  } catch (cause) {
    throw new Error(`載入主角模型失敗（${KNIGHT_MODEL_URL}）：${cause.message || cause}`, { cause });
  }

  const { scene: model, animations } = gltf;
  model.scale.setScalar(KNIGHT_SCALE);
  // GLTFLoader 會把 GLB 的 handslot.r 命名為 handslotr，這個骨頭原點就是握持位置。
  const rightHand = model.getObjectByName('handslotr');
  if (!rightHand?.isBone) throw new Error(`主角模型缺少右手掛點骨頭：${KNIGHT_MODEL_URL} 的 handslotr`);
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.castShadow = true;
    // 兩個手部掛點底下的內建劍和盾牌由遊戲武器欄取代。
    if (part.parent === rightHand || part.parent.name === 'handslotl') part.visible = false;
  });
  const object3D = new THREE.Group();
  object3D.add(model);
  object3D.rotation.y = Math.PI;

  // 武器放在骨頭原點，反向縮放讓武器的一單位仍是世界座標的一公尺。
  const handSlot = new THREE.Group();
  handSlot.rotation.set(HAND_SLOT_ROTATION.x, HAND_SLOT_ROTATION.y, HAND_SLOT_ROTATION.z);
  handSlot.scale.setScalar(1 / KNIGHT_SCALE);
  rightHand.add(handSlot);

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map();
  for (const [name, clipName] of Object.entries(KNIGHT_CLIPS)) {
    const clip = THREE.AnimationClip.findByName(animations, clipName);
    if (!clip || clip.duration <= 0) throw new Error(`主角模型缺少可播放的動作：${clipName}`);
    const action = mixer.clipAction(clip);
    if (name !== 'idle' && name !== 'run') {
      action.setLoop(THREE.LoopOnce, 1);
      // 收招時從最後一格淡出。死亡動作沒有下一個動作，因此會留在最後一格。
      action.clampWhenFinished = true;
    }
    actions.set(name, action);
  }
  const facing = new THREE.Vector3(0, 0, -1);
  let attack = null;
  let currentAction = null;

  const p = {
    object3D,
    handSlot,
    position: object3D.position, // 腳底的位置
    facing, // XZ 平面上的單位向量
    radius: PLAYER_RADIUS,
    hp: 100,
    maxHp: 100,
    alive: true,
    lockTarget: null, // 鎖定的怪物，沒有就是 null（起始版本還沒做鎖定）
    get isAttacking() {
      return attack !== null;
    },
    get currentAction() {
      return currentAction;
    },
    playAction(name) {
      const next = actions.get(name);
      if (!next) throw new Error(`未知的主角動作：${name}`);
      const duration = next.getClip().duration;
      // 受傷仍會扣血；揮擊只會被死亡打斷。死亡姿勢會一直保留。
      if (currentAction === 'die' || (attack && name !== 'die')) return duration;
      const previous = actions.get(currentAction);
      if (previous === next && (name === 'idle' || name === 'run')) return duration;

      const hitFraction = ATTACK_HIT_FRACTIONS[name];
      attack = hitFraction === undefined ? null : {
        weapon: game.inventory?.current,
        hitAt: duration * hitFraction,
        emitted: false,
      };
      currentAction = name;
      next.reset().play();
      if (previous && previous !== next) previous.crossFadeTo(next, ACTION_FADE);
      return duration;
    },
    takeDamage(amount) {
      if (!p.alive) return;
      p.hp = Math.max(0, p.hp - amount);
      game.events.emit('player:hurt', { amount, hp: p.hp });
      if (p.hp <= 0) {
        p.alive = false;
        p.playAction('die');
        game.events.emit('player:died', {});
      } else {
        p.playAction('hit');
      }
    },
    update(dt) {
      if (currentAction === 'die') {
        mixer.update(dt);
        return;
      }
      const { input } = game;

      // 移動：WASD 或方向鍵上下，方向以鏡頭為準
      const fwd = (input.held('KeyW') || input.held('ArrowUp') ? 1 : 0) - (input.held('KeyS') || input.held('ArrowDown') ? 1 : 0);
      const side = (input.held('KeyD') ? 1 : 0) - (input.held('KeyA') ? 1 : 0);
      const moving = fwd !== 0 || side !== 0;
      if (moving) {
        const fx = -Math.sin(cam.yaw);
        const fz = -Math.cos(cam.yaw);
        const dir = new THREE.Vector3(fx * fwd + -fz * side, 0, fz * fwd + fx * side).normalize();
        // 攻擊中走慢一點
        const speed = MOVE_SPEED * (p.isAttacking ? 0.35 : 1);
        p.position.addScaledVector(dir, speed * dt);
        facing.copy(dir);
        object3D.rotation.y = Math.atan2(dir.x, dir.z);
      }
      collide(p.position, PLAYER_RADIUS);

      // 攻擊：J 或在畫布上按滑鼠左鍵
      if ((input.pressed('KeyJ') || input.mouse.clicked) && !p.isAttacking && game.inventory) {
        p.playAction(`attack_${game.inventory.current.attackStyle}`);
      }
      const locomotion = moving ? 'run' : 'idle';
      if (!p.isAttacking && currentAction !== 'hit') p.playAction(locomotion);

      const action = actions.get(currentAction);
      mixer.update(dt);
      // 以動畫自己的時間為準，跨過命中點的第一格只發出一次事件。
      if (attack && !attack.emitted && action.time >= attack.hitAt) {
        attack.emitted = true;
        if (attack.weapon) {
          game.events.emit('player:attack', {
            weapon: attack.weapon,
            origin: p.position.clone(),
            facing: facing.clone(),
          });
        }
      }
      if (action.paused && currentAction !== 'die') {
        attack = null;
        p.playAction(locomotion);
      }
    },
  };
  p.playAction('idle');
  mixer.update(0);
  return p;
}

// 把位置推出障礙物，並限制在場地內
function collide(pos, radius) {
  for (const o of obstacles) {
    const dx = pos.x - o.x;
    const dz = pos.z - o.z;
    const min = o.r + radius;
    const d = Math.hypot(dx, dz);
    if (d < min && d > 0.0001) {
      pos.x = o.x + (dx / d) * min;
      pos.z = o.z + (dz / d) * min;
    }
  }
  const d = Math.hypot(pos.x, pos.z);
  if (d > ARENA_RADIUS) {
    pos.x *= ARENA_RADIUS / d;
    pos.z *= ARENA_RADIUS / d;
  }
}

// ---------- 鏡頭 ----------
function updateCamera(dt) {
  const { input, camera } = game;
  // Q、E 或左右方向鍵轉鏡頭；按住滑鼠右鍵拖曳也可以
  const turn = (input.held('KeyE') || input.held('ArrowRight') ? 1 : 0) - (input.held('KeyQ') || input.held('ArrowLeft') ? 1 : 0);
  cam.yaw -= turn * 2.2 * dt;
  if (input.mouse.right) {
    cam.yaw -= input.mouse.dx * 0.005;
    cam.pitch = Math.min(1.2, Math.max(0.15, cam.pitch + input.mouse.dy * 0.004));
  }
  const p = player.position;
  const flat = Math.cos(cam.pitch) * cam.dist;
  camera.position.set(p.x + Math.sin(cam.yaw) * flat, p.y + 1.2 + Math.sin(cam.pitch) * cam.dist, p.z + Math.cos(cam.yaw) * flat);
  camera.lookAt(p.x, p.y + 1.2, p.z);
}

// ---------- 畫面上的資訊 ----------
function buildHud() {
  const root = document.getElementById('hud-world');
  root.innerHTML = `
    <div class="w-hp"><div class="w-hp-fill"></div><span>HP</span></div>
    <div class="w-keys">WASD 移動　Q / E 轉鏡頭　J 或滑鼠左鍵 攻擊　1–5 換武器　F 鍛造</div>`;
  hpFill = root.querySelector('.w-hp-fill');
}
