// 甲：世界與操作。這個檔案是「起始版本」：用方塊和膠囊代替模型，讓全隊第一天就能跑。
// 甲的工作是把這裡換成真的模型、動作、鏡頭和場景。對外的介面（game.player、game.world、事件）要維持不變，
// 介面的定義在 docs/CONTRACT.md。
import * as THREE from 'three';

const MOVE_SPEED = 5; // 每秒幾公尺
const ARENA_RADIUS = 28; // 場地半徑，超出會被擋回來
const PLAYER_RADIUS = 0.5;
const ATTACK_TIME = 0.4; // 一次攻擊動作多長（秒）
const ATTACK_HIT_AT = 0.18; // 動作開始後幾秒算打中

let game;
let player;
let hpFill;
const cam = { yaw: 0, pitch: 0.42, dist: 8 };
const obstacles = []; // { x, z, r }：樹和石頭，主角和怪物都不能穿過

export async function init(g) {
  game = g;
  buildScene();
  player = createPlayer();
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
function createPlayer() {
  const object3D = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.9, 4, 12), new THREE.MeshLambertMaterial({ color: 0xff7a59 }));
  body.position.y = 0.85;
  body.castShadow = true;
  object3D.add(body);
  // 鼻子：看得出主角面朝哪裡（模型的正面是 +Z）
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.3), new THREE.MeshLambertMaterial({ color: 0xffe0b2 }));
  nose.position.set(0, 1.3, 0.45);
  object3D.add(nose);
  // 手上掛武器的位置。丙會把武器加到這個節點底下。
  const handSlot = new THREE.Group();
  handSlot.position.set(0.55, 0.9, 0.25);
  object3D.add(handSlot);

  const facing = new THREE.Vector3(0, 0, -1);
  let attackT = -1; // 小於 0 表示沒有在攻擊
  let attackHit = false;
  let attackWeapon = null;
  let currentAction = 'idle';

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
      return attackT >= 0;
    },
    get currentAction() {
      return currentAction;
    },
    // 播動作。起始版本只記名稱；甲換成模型後在這裡接上動畫。回傳動作長度（秒）。
    playAction(name) {
      currentAction = name;
      return name.startsWith('attack_') ? ATTACK_TIME : 0;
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
      if (!p.alive) return;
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
        attackWeapon = game.inventory.current;
        attackT = 0;
        attackHit = false;
        p.playAction(`attack_${attackWeapon.attackStyle}`);
      }
      if (p.isAttacking) {
        attackT += dt;
        // 揮動手上的武器
        handSlot.rotation.x = Math.sin((attackT / ATTACK_TIME) * Math.PI) * 1.6;
        if (!attackHit && attackT >= ATTACK_HIT_AT) {
          attackHit = true;
          game.events.emit('player:attack', {
            weapon: attackWeapon,
            origin: p.position.clone(),
            facing: facing.clone(),
          });
        }
        if (attackT >= ATTACK_TIME) {
          attackT = -1;
          handSlot.rotation.x = 0;
          currentAction = 'idle';
        }
      } else if (currentAction !== 'hit') {
        currentAction = moving ? 'run' : 'idle';
      } else if (moving) {
        currentAction = 'run';
      }
    },
  };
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
