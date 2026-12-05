// 甲：場景、主角、鏡頭。與其他模組只透過 game 和事件溝通。
import * as THREE from 'three';
import { MELEE_STYLES } from '../core/rules.js';
import { buildMountain } from './mountain.js';
import { createCameraRig } from './camera.js';
import { loadHero } from './hero.js';
import { initTouchControls } from './touch.js';

const MOVE_SPEED = 5;
const PLAYER_RADIUS = 0.5;
const GRAVITY = 24;
const JUMP_HEIGHT = 1.3;
const BOUNCE_HEIGHT = 5;
const GLIDE_SPEED = 7;
const GLIDE_SINK = 1.6;
const STEP_HEIGHT = 0.46;
const ROLL_TIME = 0.55;
const ROLL_DISTANCE = 4;
const ROLL_INVULNERABLE = 0.4;
const ROLL_COOLDOWN = 0.8;
const MELEE_STEP_DISTANCE = 0.5;
const ACTION_FADE = 0.12;
const HIT_COLOR = new THREE.Color(0xff2929);

let game;
let player;
let mountain;
let cameraRig;
let hpFill;
let zoneLabel;
let hint;
let hintTime = 0;

export async function init(g) {
  game = g;
  const tier = new URLSearchParams(location.search).get('tier');
  const startIndex = /^[1-4]$/.test(tier) ? Number(tier) - 1 : 0;
  const hero = await loadHero();
  mountain = buildMountain(game, startIndex, showHint);
  game.world = mountain.world;
  player = createPlayer(hero, startIndex);
  game.player = player;
  game.scene.add(player.object3D);
  cameraRig = createCameraRig(game, player, mountain.blocksGate);
  buildHud();
  mountain.update(0, player);
}

export function update(dt) {
  cameraRig.updateControls(dt);
  const moving = player.update(dt);
  cameraRig.update(dt, moving);
  mountain.update(dt, player);
  hpFill.style.width = `${100 * player.hp / player.maxHp}%`;
  zoneLabel.textContent = player.zone.name;
  if (hintTime > 0) {
    hintTime = Math.max(0, hintTime - dt);
    hint.hidden = hintTime === 0;
  }
}

function createPlayer({ model, handSlot, poseGlider, mixer, actions, bodyMaterials }, startIndex) {
  const object3D = new THREE.Group();
  object3D.add(model);
  object3D.rotation.y = Math.PI;
  object3D.position.copy(mountain.entries[startIndex]);
  const facing = new THREE.Vector3(0, 0, -1);
  const direction = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const glideDirection = new THREE.Vector3();
  const lastGrounded = object3D.position.clone();
  const entered = new Set();
  const originalColors = new Map([...bodyMaterials].map((mat) => [mat, [mat.color.clone(), mat.emissive.clone()]]));
  let verticalSpeed = 0;
  let glide = false;
  let attack = null;
  let roll = null;
  let rollCooldown = 0;
  let flashTime = 0;
  let currentAction = null;

  function flash(on) {
    for (const [mat, [color, emissive]] of originalColors) {
      mat.color.copy(color);
      mat.emissive.copy(emissive);
      if (on) {
        mat.color.lerp(HIT_COLOR, 0.75);
        mat.emissive.lerp(HIT_COLOR, 0.4);
      }
    }
  }

  function announceZone(zone) {
    if (entered.has(zone)) return;
    entered.add(zone);
    game.events.emit('zone:entered', { zone });
  }

  function faceToward(position) {
    aim.subVectors(position, p.position).setY(0);
    if (aim.lengthSq() > 0) facing.copy(aim).normalize();
  }

  function canMoveTo(x, z) {
    const feet = p.position.y;
    if (game.world.groundHeight(x, z) > feet + (p.grounded ? STEP_HEIGHT : 0.035)) return false;
    if (mountain.blocksGate(x, feet, z, PLAYER_RADIUS)) return false;
    for (const obstacle of game.world.obstacles) {
      const distance = Math.hypot(x - obstacle.x, z - obstacle.z);
      if (distance >= obstacle.r + PLAYER_RADIUS) continue;
      const ground = game.world.groundHeight(obstacle.x, obstacle.z);
      if (feet > ground + 1.6 || feet + 1.7 < ground) continue;
      // 出生或重設時若已與障礙重疊，仍可往外走。
      if (distance < Math.hypot(p.position.x - obstacle.x, p.position.z - obstacle.z)) return false;
    }
    return true;
  }

  function stepPhysics(dx, dz, dt) {
    const { position } = p;
    const steps = Math.max(1, Math.ceil(dt * 120), Math.ceil(Math.hypot(dx, dz) / 0.13));
    const tick = dt / steps;
    dx /= steps;
    dz /= steps;
    for (let i = 0; i < steps; i += 1) {
      if (dx || dz) {
        if (canMoveTo(position.x + dx, position.z + dz)) {
          position.x += dx;
          position.z += dz;
        } else {
          if (dx && canMoveTo(position.x + dx, position.z)) position.x += dx;
          if (dz && canMoveTo(position.x, position.z + dz)) position.z += dz;
        }
      }

      const floor = game.world.groundHeight(position.x, position.z);
      if (p.grounded && Math.abs(position.y - floor) <= STEP_HEIGHT) {
        position.y = floor;
        lastGrounded.copy(position);
        continue;
      }
      p.grounded = false;
      const y = glide
        ? position.y - GLIDE_SINK * tick
        : position.y + verticalSpeed * tick - GRAVITY * tick * tick / 2;
      verticalSpeed = glide ? -GLIDE_SINK : verticalSpeed - GRAVITY * tick;
      if (verticalSpeed <= 0 && y <= floor && position.y >= floor - 0.035) {
        position.y = floor;
        p.grounded = true;
        verticalSpeed = 0;
        glide = false;
        lastGrounded.copy(position);
      } else {
        position.y = y;
      }
    }
  }

  function respawn() {
    p.position.copy(lastGrounded);
    verticalSpeed = 0;
    p.grounded = true;
    glide = false;
    poseGlider(false);
    attack = null;
    roll = null;
    p.takeDamage(10);
    game.events.emit('player:fell', {});
  }

  function updateZone() {
    if (!p.grounded) return;
    const zone = mountain.zoneAt(p.position.x, p.position.z);
    if (!zone) return;
    p.zone = zone;
    if (zone.id === 'tier3') mountain.openGate(1);
    if (zone.id === 'tier4') mountain.openGate(2);
    announceZone(zone);
  }

  function locomotion(moving) {
    if (glide) return 'glide';
    if (!p.grounded) return verticalSpeed > 0 ? 'jump' : 'fall';
    return moving ? 'run' : 'idle';
  }

  const p = {
    object3D, handSlot, position: object3D.position, facing,
    radius: PLAYER_RADIUS, hp: 100, maxHp: 100, alive: true, lockTarget: null,
    grounded: true, zone: game.world.zones[startIndex],
    get isAttacking() { return attack !== null; },
    get currentAction() { return currentAction; },
    playAction(name) {
      const data = actions.get(name);
      if (!data) throw new Error(`未知的主角動作：${name}`);
      const { action: next, hitFraction } = data;
      const clipDuration = next.getClip().duration;
      const timeScale = name === 'roll' ? clipDuration / ROLL_TIME : data.timeScale ?? 1;
      const duration = clipDuration / timeScale;
      if (currentAction === 'die' || ((attack || roll) && name !== 'die')) return duration;
      if (currentAction === name && ['idle', 'run', 'jump', 'fall', 'glide'].includes(name)) return duration;

      const previous = actions.get(currentAction)?.action;
      if (hitFraction !== undefined) {
        const hitAt = clipDuration * hitFraction;
        attack = {
          weapon: game.inventory?.current, hitAt, stepUntil: hitAt * 0.85, emitted: false,
          stepDirection: MELEE_STYLES.includes(name.slice(7)) ? facing.clone() : null,
        };
      } else {
        attack = null;
      }
      if (name === 'die') {
        roll = null;
        glide = false;
      }
      currentAction = name;
      next.reset().setEffectiveTimeScale(timeScale).play();
      if (previous && previous !== next) previous.crossFadeTo(next, ACTION_FADE);
      return duration;
    },
    takeDamage(amount) {
      if (!p.alive || (roll && roll.elapsed < ROLL_INVULNERABLE)) return;
      p.hp = Math.max(0, p.hp - amount);
      if (amount > 0) {
        flashTime = 0.15;
        flash(true);
      }
      game.events.emit('player:hurt', { amount, hp: p.hp });
      if (p.hp === 0) {
        p.alive = false;
        p.playAction('die');
        game.events.emit('player:died', {});
      } else {
        p.playAction('hit');
      }
    },
    update(dt) {
      // 開場事件等乙初始化完畢後，在第一次更新時送出。
      announceZone(p.zone);
      if (flashTime > 0) {
        flashTime = Math.max(0, flashTime - dt);
        if (flashTime === 0) flash(false);
      }
      if (!p.alive) {
        mixer.update(dt);
        poseGlider(false);
        return false;
      }

      const { input } = game;
      const weapon = game.inventory?.current;
      const keyForward = Number(input.held('KeyW') || input.held('ArrowUp')) - Number(input.held('KeyS') || input.held('ArrowDown'));
      const keySide = Number(input.held('KeyD')) - Number(input.held('KeyA'));
      const stickX = input.stick?.x ?? 0;
      const stickY = input.stick?.y ?? 0;
      const forward = keyForward + stickY;
      const side = keySide + stickX;
      const strength = Math.min(1, Math.hypot(forward, side));
      const moving = strength > 0;
      const yaw = cameraRig.getMoveYaw(keyForward, keySide, stickX !== 0 || stickY !== 0);
      if (moving) {
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        direction.set(fx * forward - fz * side, 0, fz * forward + fx * side).normalize();
      }

      rollCooldown = Math.max(0, rollCooldown - dt);
      const jumpPressed = input.pressed('Space');
      const jump = p.grounded && !attack && !roll && jumpPressed;
      if (jump) {
        const bounce = weapon?.use === 'bounce';
        verticalSpeed = Math.sqrt(2 * GRAVITY * (bounce ? BOUNCE_HEIGHT : JUMP_HEIGHT));
        p.grounded = false;
        p.playAction('jump');
        if (bounce) {
          mountain.bounce(p.position);
          game.events.emit('item:used', { weapon });
        }
      }
      if (!input.held('Space')) glide = false;
      if (!glide && !p.grounded && !jump && !attack && !roll && weapon?.use === 'glide'
        && input.held('Space') && (verticalSpeed <= 0 || jumpPressed)) {
        glideDirection.copy(moving ? direction : facing);
        glide = true;
        game.events.emit('item:used', { weapon });
      }

      if (!roll && !attack) {
        if (p.lockTarget && !glide) faceToward(p.lockTarget.position);
        else if (moving) facing.copy(direction);

        if (!glide && !jump && weapon && (input.pressed('KeyJ') || input.mouse.clicked)) {
          if (!p.lockTarget && !mountain.aimsAtGate(p.position, facing)) {
            const target = findAttackTarget(p, weapon.attackStyle);
            if (target) faceToward(target.position);
          }
          p.playAction(`attack_${weapon.attackStyle}`);
        } else if (p.grounded && rollCooldown === 0 && (input.pressed('ShiftLeft') || input.pressed('ShiftRight'))) {
          if (moving) facing.copy(direction);
          p.playAction('roll');
          roll = { direction: facing.clone(), elapsed: 0 };
          rollCooldown = ROLL_COOLDOWN;
        }
      } else if (attack && p.lockTarget) {
        faceToward(p.lockTarget.position);
      }

      let dx = 0;
      let dz = 0;
      if (roll) {
        const travel = Math.min(dt, ROLL_TIME - roll.elapsed) * ROLL_DISTANCE / ROLL_TIME;
        dx = roll.direction.x * travel;
        dz = roll.direction.z * travel;
        roll.elapsed = Math.min(ROLL_TIME, roll.elapsed + dt);
      } else if (glide) {
        if (moving) {
          const start = Math.atan2(glideDirection.x, glideDirection.z);
          const target = Math.atan2(direction.x, direction.z);
          const delta = Math.atan2(Math.sin(target - start), Math.cos(target - start));
          const turn = start + THREE.MathUtils.clamp(delta, -6 * dt, 6 * dt);
          glideDirection.set(Math.sin(turn), 0, Math.cos(turn));
        }
        facing.copy(glideDirection);
        dx = glideDirection.x * GLIDE_SPEED * dt;
        dz = glideDirection.z * GLIDE_SPEED * dt;
      } else if (moving) {
        const travel = MOVE_SPEED * strength * (attack ? 0.35 : 1) * dt;
        dx = direction.x * travel;
        dz = direction.z * travel;
      }

      if (!attack && !roll && currentAction !== 'hit') p.playAction(locomotion(moving));
      const { action } = actions.get(currentAction);
      const previousTime = action.time;
      mixer.update(dt);
      if (attack?.stepDirection) {
        const advance = Math.min(action.time, attack.stepUntil) - Math.min(previousTime, attack.stepUntil);
        const travel = MELEE_STEP_DISTANCE * advance / attack.stepUntil;
        dx += attack.stepDirection.x * travel;
        dz += attack.stepDirection.z * travel;
      }
      stepPhysics(dx, dz, dt);
      object3D.rotation.y = Math.atan2(facing.x, facing.z);
      poseGlider(glide);

      if (!p.grounded && p.position.y < Math.max(-5.35, lastGrounded.y - 9)) {
        respawn();
        return false;
      }
      updateZone();

      // 以動畫時間為準，跨過命中點只發一次。
      if (attack && !attack.emitted && action.time >= attack.hitAt) {
        attack.emitted = true;
        if (attack.weapon) {
          game.events.emit('player:attack', { weapon: attack.weapon, origin: p.position.clone(), facing: facing.clone() });
        }
      }
      if (roll?.elapsed >= ROLL_TIME || (!roll && action.paused)) {
        attack = null;
        roll = null;
      }
      if (p.alive && !attack && !roll && (currentAction !== 'hit' || action.paused)) {
        p.playAction(locomotion(moving));
      }
      return moving || glide || Boolean(roll);
    },
  };
  p.playAction('idle');
  mixer.update(0);
  return p;
}

function findAttackTarget(player, attackStyle) {
  const melee = MELEE_STYLES.includes(attackStyle);
  const minDot = Math.cos(THREE.MathUtils.degToRad(melee ? 75 : 45));
  let nearest = null;
  let nearestDistance = melee ? 4 : 14;
  for (const monster of game.monsters) {
    if (!monster.alive || (monster.zone && monster.zone !== player.zone)
      || Math.abs(monster.position.y - player.position.y) > 3.5) continue;
    const dx = monster.position.x - player.position.x;
    const dz = monster.position.z - player.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > nearestDistance || dx * player.facing.x + dz * player.facing.z < distance * minDot) continue;
    nearest = monster;
    nearestDistance = distance;
  }
  return nearest;
}

function showHint(message) {
  hint.textContent = message;
  hint.hidden = false;
  hintTime = 2;
}

function buildHud() {
  const root = document.getElementById('hud-world');
  root.innerHTML = `
    <div class="w-hp"><div class="w-hp-fill"></div><span>HP</span></div>
    <div class="w-zone"></div>
    <div class="w-keys">WASD 移動　Space 跳／滑翔　Shift 翻滾　Q / E 轉鏡頭　Tab 鎖定　J 或點擊 攻擊　1–5 換武器　F 鍛造</div>
    <div class="w-hint" role="status" hidden></div>`;
  hpFill = root.querySelector('.w-hp-fill');
  zoneLabel = root.querySelector('.w-zone');
  zoneLabel.textContent = player.zone.name;
  hint = root.querySelector('.w-hint');
  initTouchControls(game, root, cameraRig.drag);
}
