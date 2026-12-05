// 甲：世界與操作。game.player、game.world 和事件的介面定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MELEE_STYLES } from '../core/rules.js';
import { buildArena } from './arena.js';
import { createCameraRig } from './camera.js';
import { initTouchControls } from './touch.js';
import { applyToonMaterial } from './toon.js';

const MOVE_SPEED = 5; // 每秒幾公尺
const ARENA_RADIUS = 28; // 場地半徑，超出會被擋回來
const PLAYER_RADIUS = 0.5;
const KNIGHT_MODEL_URL = '/assets/models/hero/Knight.glb';
const KNIGHT_SCALE = 1.7 / 2.47;
const ACTION_FADE = 0.12;
const MELEE_ASSIST_RANGE = 4;
const MELEE_ASSIST_HALF_ANGLE = THREE.MathUtils.degToRad(75);
const RANGED_ASSIST_RANGE = 14;
const RANGED_ASSIST_HALF_ANGLE = THREE.MathUtils.degToRad(45);
const MELEE_STEP_DISTANCE = 0.5;
const MELEE_STEP_END_FRACTION = 0.85; // 以出手到命中的時間為基準
const DODGE_DISTANCE = 3.5;
const DODGE_COOLDOWN = 0.8;
const HIT_FLASH_DURATION = 0.15;
const HIT_FLASH_COLOR = new THREE.Color(0xff2929);
const HIT_FLASH_TINT = 0.75;
const HIT_FLASH_EMISSIVE = 0.4;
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
  dodge_backward: 'Dodge_Backward',
  dodge_forward: 'Dodge_Forward',
  dodge_left: 'Dodge_Left',
  dodge_right: 'Dodge_Right',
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
const ATTACK_TIME_SCALES = {
  attack_smash: 2.5,
  attack_slash: 1.5,
  attack_shoot: 2.2,
  attack_magic: 1.3,
};

let game;
let player;
let hpFill;
let cameraRig;

export async function init(g) {
  game = g;
  const [hero, obstacles] = await Promise.all([createPlayer(), buildArena(game.scene, ARENA_RADIUS)]);
  player = hero;
  game.player = player;
  game.world = { obstacles, radius: ARENA_RADIUS };
  game.scene.add(player.object3D);
  cameraRig = createCameraRig(game, player);
  buildHud();
}

export function update(dt) {
  cameraRig.updateControls(dt);
  const moving = player.update(dt);
  cameraRig.update(dt, moving);
  hpFill.style.width = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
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
  applyToonMaterial(model);
  const bodyMaterials = new Map();
  // 在掛上武器前記下騎士各部位的原色。共用同一個材質的零件只記一次。
  model.traverse((part) => {
    if (!part.isMesh || !part.visible) return;
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    for (const material of materials) {
      if (bodyMaterials.has(material)) continue;
      bodyMaterials.set(material, { color: material.color.clone(), emissive: material.emissive.clone() });
    }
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
    if (name.startsWith('dodge_')) {
      const rootTrack = clip.tracks.find((track) => track.name === 'root.position');
      if (!rootTrack) throw new Error(`閃避動作缺少根骨位置軌：${clipName}`);
      // 根骨的水平位移交給場地碰撞處理，保留動作本身的高度變化。
      const { values } = rootTrack;
      for (let i = 3; i < values.length; i += 3) {
        values[i] = values[0];
        values[i + 2] = values[2];
      }
    }
    const action = mixer.clipAction(clip);
    if (name !== 'idle' && name !== 'run') {
      action.setLoop(THREE.LoopOnce, 1);
      // 收招時從最後一格淡出。死亡動作沒有下一個動作，因此會留在最後一格。
      action.clampWhenFinished = true;
    }
    actions.set(name, action);
  }
  const facing = new THREE.Vector3(0, 0, -1);
  const direction = new THREE.Vector3();
  const aim = new THREE.Vector3();
  let attack = null;
  let dodge = null;
  let dodgeCooldown = 0;
  let hitFlashLeft = 0;
  let currentAction = null;

  function setHitFlash(on) {
    for (const [material, original] of bodyMaterials) {
      material.color.copy(original.color);
      material.emissive.copy(original.emissive);
      if (on) {
        material.color.lerp(HIT_FLASH_COLOR, HIT_FLASH_TINT);
        material.emissive.lerp(HIT_FLASH_COLOR, HIT_FLASH_EMISSIVE);
      }
    }
  }

  function faceToward(position) {
    aim.subVectors(position, object3D.position).setY(0);
    if (aim.lengthSq() > 0) facing.copy(aim).normalize();
  }

  const p = {
    object3D,
    handSlot,
    position: object3D.position, // 腳底的位置
    facing, // XZ 平面上的單位向量
    radius: PLAYER_RADIUS,
    hp: 100,
    maxHp: 100,
    alive: true,
    lockTarget: null,
    get isAttacking() {
      return attack !== null;
    },
    get currentAction() {
      return currentAction;
    },
    playAction(name) {
      const next = actions.get(name);
      if (!next) throw new Error(`未知的主角動作：${name}`);
      const clipDuration = next.getClip().duration;
      const timeScale = ATTACK_TIME_SCALES[name] ?? 1;
      const duration = clipDuration / timeScale;
      // 揮擊或閃避只會被死亡打斷。死亡姿勢會一直保留。
      if (currentAction === 'die' || ((attack || dodge) && name !== 'die')) return duration;
      const previous = actions.get(currentAction);
      if (previous === next && (name === 'idle' || name === 'run')) return duration;

      const hitFraction = ATTACK_HIT_FRACTIONS[name];
      if (hitFraction !== undefined) {
        const hitAt = clipDuration * hitFraction;
        const melee = MELEE_STYLES.includes(name.slice('attack_'.length));
        attack = {
          weapon: game.inventory?.current,
          hitAt,
          stepDirection: melee ? facing.clone() : null,
          stepUntil: hitAt * MELEE_STEP_END_FRACTION,
          emitted: false,
        };
      } else {
        attack = null;
      }
      dodge = null;
      currentAction = name;
      next.reset().setEffectiveTimeScale(timeScale).play();
      if (previous && previous !== next) previous.crossFadeTo(next, ACTION_FADE);
      return duration;
    },
    takeDamage(amount) {
      if (!p.alive || dodge) return;
      p.hp = Math.max(0, p.hp - amount);
      if (amount > 0) {
        hitFlashLeft = HIT_FLASH_DURATION;
        setHitFlash(true);
      }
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
      if (hitFlashLeft > 0) {
        hitFlashLeft = Math.max(0, hitFlashLeft - dt);
        if (hitFlashLeft === 0) setHitFlash(false);
      }
      if (currentAction === 'die') {
        mixer.update(dt);
        return false;
      }
      const { input } = game;
      dodgeCooldown = Math.max(0, dodgeCooldown - dt);
      const weapon = game.inventory?.current;
      const canStartAction = !dodge && !p.isAttacking;
      const startsAttack = canStartAction && weapon && (input.pressed('KeyJ') || input.mouse.clicked);
      const startsDodge = canStartAction && !startsAttack && dodgeCooldown === 0
        && (input.pressed('ShiftLeft') || input.pressed('ShiftRight'));

      // 鍵盤與搖桿都以鏡頭為準，合成後保留類比速度，上限為全速。
      const keyForward = Number(input.held('KeyW') || input.held('ArrowUp')) - Number(input.held('KeyS') || input.held('ArrowDown'));
      const keySide = Number(input.held('KeyD')) - Number(input.held('KeyA'));
      const stickX = input.stick?.x ?? 0;
      const stickY = input.stick?.y ?? 0;
      const fwd = keyForward + stickY;
      const side = keySide + stickX;
      const moveStrength = Math.min(1, Math.hypot(fwd, side));
      const moving = moveStrength > 0;
      const yaw = cameraRig.getMoveYaw(keyForward, keySide, stickX !== 0 || stickY !== 0);
      if (moving) {
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        direction.set(fx * fwd - fz * side, 0, fz * fwd + fx * side).normalize();
      }
      if (!dodge && !startsDodge) {
        if (moving) {
          // 攻擊中走慢一點。
          const speed = MOVE_SPEED * moveStrength * (p.isAttacking ? 0.35 : 1);
          p.position.addScaledVector(direction, speed * dt);
        }
        collide(p.position, PLAYER_RADIUS);
      }

      if (!dodge) {
        if (p.lockTarget) {
          faceToward(p.lockTarget.position);
        } else if (moving && !p.isAttacking) {
          facing.copy(direction);
        }
        // 未鎖定時在出手前選定方向，揮擊期間保留，避免移動輸入覆蓋輔助瞄準。
        if (startsAttack && !p.lockTarget) {
          const target = findAttackTarget(p.position, facing, weapon.attackStyle);
          if (target) faceToward(target.position);
        }
        object3D.rotation.y = Math.atan2(facing.x, facing.z);
        if (startsDodge) {
          const dodgeDirection = moving ? direction.clone() : facing.clone().negate();
          const duration = p.playAction(getDodgeAction(facing, dodgeDirection));
          dodge = { direction: dodgeDirection, duration };
          dodgeCooldown = DODGE_COOLDOWN;
        } else if (startsAttack) {
          p.playAction(`attack_${weapon.attackStyle}`);
        }
      }
      const locomotion = moving ? 'run' : 'idle';
      if (!dodge && !p.isAttacking && currentAction !== 'hit') p.playAction(locomotion);

      const action = actions.get(currentAction);
      const previousTime = action.time;
      mixer.update(dt);
      if (dodge) {
        moveAlongGround(p.position, dodge.direction, DODGE_DISTANCE * (action.time - previousTime) / dodge.duration);
      } else if (attack?.stepDirection) {
        const advance = Math.min(action.time, attack.stepUntil) - Math.min(previousTime, attack.stepUntil);
        moveAlongGround(p.position, attack.stepDirection, MELEE_STEP_DISTANCE * advance / attack.stepUntil);
        if (advance > 0 && p.lockTarget) {
          faceToward(p.lockTarget.position);
          object3D.rotation.y = Math.atan2(facing.x, facing.z);
        }
      }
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
        dodge = null;
        p.playAction(locomotion);
      }
      return moving;
    },
  };
  p.playAction('idle');
  mixer.update(0);
  return p;
}

function getDodgeAction(facing, direction) {
  const forward = facing.dot(direction);
  const right = facing.x * direction.z - facing.z * direction.x;
  if (Math.abs(forward) >= Math.abs(right)) return forward >= 0 ? 'dodge_forward' : 'dodge_backward';
  return right >= 0 ? 'dodge_right' : 'dodge_left';
}

function findAttackTarget(position, facing, attackStyle) {
  const melee = MELEE_STYLES.includes(attackStyle);
  const range = melee ? MELEE_ASSIST_RANGE : RANGED_ASSIST_RANGE;
  const minDot = Math.cos(melee ? MELEE_ASSIST_HALF_ANGLE : RANGED_ASSIST_HALF_ANGLE);
  let nearest = null;
  let nearestDistance = Infinity;
  for (const monster of game.monsters) {
    if (!monster.alive) continue;
    const dx = monster.position.x - position.x;
    const dz = monster.position.z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > range || distance >= nearestDistance || dx * facing.x + dz * facing.z < distance * minDot) continue;
    nearest = monster;
    nearestDistance = distance;
  }
  return nearest;
}

// 沿整段位移找第一個接觸點，讓快速移動也會停在障礙物或場地邊界。
function moveAlongGround(position, direction, distance) {
  if (distance <= 0) return;
  const projection = position.x * direction.x + position.z * direction.z;
  const edge = game.world.radius ** 2 - position.x ** 2 - position.z ** 2;
  let allowed = Math.max(0, -projection + Math.sqrt(Math.max(0, projection ** 2 + edge)));
  for (const obstacle of game.world.obstacles) {
    const dx = obstacle.x - position.x;
    const dz = obstacle.z - position.z;
    const along = dx * direction.x + dz * direction.z;
    if (along <= 0) continue;
    const clearance = obstacle.r + PLAYER_RADIUS;
    const discriminant = along ** 2 - (dx ** 2 + dz ** 2 - clearance ** 2);
    if (discriminant > 0) allowed = Math.min(allowed, Math.max(0, along - Math.sqrt(discriminant)));
  }
  position.addScaledVector(direction, Math.min(distance, allowed));
}

// 把位置推出障礙物，並限制在場地內
function collide(pos, radius) {
  for (const o of game.world.obstacles) {
    const dx = pos.x - o.x;
    const dz = pos.z - o.z;
    const min = o.r + radius;
    const d = Math.hypot(dx, dz);
    if (d < min) {
      pos.x = o.x + (d === 0 ? min : (dx / d) * min);
      pos.z = o.z + (d === 0 ? 0 : (dz / d) * min);
    }
  }
  const d = Math.hypot(pos.x, pos.z);
  if (d > ARENA_RADIUS) {
    pos.x *= ARENA_RADIUS / d;
    pos.z *= ARENA_RADIUS / d;
  }
}

// ---------- 畫面上的資訊 ----------
function buildHud() {
  const root = document.getElementById('hud-world');
  root.innerHTML = `
    <div class="w-hp"><div class="w-hp-fill"></div><span>HP</span></div>
    <div class="w-keys">WASD 移動　Q / E 轉鏡頭　Tab 鎖定　J 或滑鼠左鍵 攻擊　Shift 閃避　1–5 換武器　F 鍛造</div>`;
  hpFill = root.querySelector('.w-hp-fill');
  initTouchControls(game, root, cameraRig.drag);
}
