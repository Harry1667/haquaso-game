import * as THREE from 'three';

const CAMERA_DISTANCE = 5.2;
const CAMERA_LOOK_HEIGHT = 1.2;
const CAMERA_DEFAULT_PITCH = 0.42;
const CAMERA_PITCH_LIMITS = { min: 0.15, max: 1.2 };
const CAMERA_FOLLOW_RATE = 3;
const CAMERA_POSITION_RATE = 12;
const CAMERA_MANUAL_HOLD = 0.9;
const CAMERA_KEY_SPEED = 2.2;
const CAMERA_MOUSE_SPEED = { yaw: 0.005, pitch: 0.004 };
const LOCK_CAMERA_PITCH = 0.38;
const LOCK_CAMERA_RATE = 8;
const LOCK_FRAME_FILL = 0.88;
const PLAYER_FRAME_HEIGHT = 1.7;
const LOCK_RING_COLOR = 0xffbf47;
const LOCK_RING_HEIGHT = 0.035;
const LOCK_RING_PADDING = 0.28;

export function createCameraRig(game, player) {
  const { camera, input, scene } = game;
  const focus = player.position.clone().add(new THREE.Vector3(0, CAMERA_LOOK_HEIGHT, 0));
  const playerCenter = new THREE.Vector3();
  const targetCenter = new THREE.Vector3();
  const focusGoal = new THREE.Vector3();
  const back = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const offset = new THREE.Vector3();
  let yaw = Math.atan2(-player.facing.x, -player.facing.z);
  let pitch = CAMERA_DEFAULT_PITCH;
  let freePitch = pitch;
  let distance = CAMERA_DISTANCE;
  let manualHold = 0;
  let moveYaw = yaw;
  let lastForward = 0;
  let lastSide = 0;
  let lockOrder = [];

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.83, 1, 48),
    new THREE.MeshBasicMaterial({ color: LOCK_RING_COLOR, toneMapped: false }),
  );
  ring.name = '鎖定標記';
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);

  function clearLock() {
    player.lockTarget = null;
    lockOrder = [];
    lastForward = 0;
    lastSide = 0;
    ring.visible = false;
  }

  game.events.on('monster:died', ({ monster }) => {
    if (player.lockTarget === monster) clearLock();
  });
  game.events.on('player:died', clearLock);

  function updateControls(dt) {
    if (player.lockTarget && !player.lockTarget.alive) clearLock();
    if (player.alive && input.pressed('Tab')) {
      if (player.lockTarget) {
        const currentIndex = lockOrder.indexOf(player.lockTarget);
        const next = lockOrder.slice(currentIndex + 1).find((monster) => monster.alive);
        if (next && currentIndex >= 0) player.lockTarget = next;
        else clearLock();
      } else {
        lockOrder = game.monsters.filter((monster) => monster.alive)
          .sort((a, b) => a.position.distanceToSquared(player.position) - b.position.distanceToSquared(player.position));
        player.lockTarget = lockOrder[0] ?? null;
      }
    }

    if (player.lockTarget) return;
    const turn = Number(input.held('KeyE') || input.held('ArrowRight')) - Number(input.held('KeyQ') || input.held('ArrowLeft'));
    if (turn || input.mouse.right) manualHold = CAMERA_MANUAL_HOLD;
    else manualHold = Math.max(0, manualHold - dt);
    yaw -= turn * CAMERA_KEY_SPEED * dt;
    if (input.mouse.right) {
      yaw -= input.mouse.dx * CAMERA_MOUSE_SPEED.yaw;
      freePitch = THREE.MathUtils.clamp(freePitch + input.mouse.dy * CAMERA_MOUSE_SPEED.pitch,
        CAMERA_PITCH_LIMITS.min, CAMERA_PITCH_LIMITS.max);
    }
  }

  function getMoveYaw(forward, side) {
    // 以輸入開始時的鏡頭為準，避免按住側移或後退時被自動轉鏡頭帶著繞圈。
    if (player.lockTarget || manualHold > 0 || forward !== lastForward || side !== lastSide) moveYaw = yaw;
    lastForward = forward;
    lastSide = side;
    return moveYaw;
  }

  function distanceToFrame(center, radius, tanX, tanY) {
    offset.subVectors(center, focus);
    const horizontal = (Math.abs(offset.dot(right)) + radius * Math.hypot(1, tanX)) / tanX;
    const vertical = (Math.abs(offset.dot(up)) + radius * Math.hypot(1, tanY)) / tanY;
    return offset.dot(back) + Math.max(horizontal, vertical, camera.near + radius);
  }

  function update(dt, moving) {
    const target = player.lockTarget;
    if (target || (moving && manualHold === 0)) {
      const rearYaw = Math.atan2(-player.facing.x, -player.facing.z);
      const delta = rearYaw - yaw;
      const rate = target ? LOCK_CAMERA_RATE : CAMERA_FOLLOW_RATE;
      yaw += THREE.MathUtils.damp(0, Math.atan2(Math.sin(delta), Math.cos(delta)), rate, dt);
    }
    pitch = THREE.MathUtils.damp(pitch, target ? LOCK_CAMERA_PITCH : freePitch, CAMERA_POSITION_RATE, dt);

    focusGoal.copy(player.position);
    focusGoal.y += CAMERA_LOOK_HEIGHT;
    ring.visible = Boolean(target);
    if (target) {
      playerCenter.copy(player.position);
      playerCenter.y += PLAYER_FRAME_HEIGHT / 2;
      targetCenter.copy(target.position);
      targetCenter.y += target.height / 2;
      focusGoal.addVectors(playerCenter, targetCenter).multiplyScalar(0.5);
      ring.position.copy(target.position);
      ring.position.y += LOCK_RING_HEIGHT;
      ring.scale.setScalar(target.radius + LOCK_RING_PADDING);
    }
    focus.lerp(focusGoal, 1 - Math.exp(-CAMERA_POSITION_RATE * dt));

    const flat = Math.cos(pitch);
    back.set(Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat);
    let requiredDistance = CAMERA_DISTANCE;
    if (target) {
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      up.crossVectors(back, right);
      const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * LOCK_FRAME_FILL / camera.zoom;
      const tanX = tanY * camera.aspect;
      // 依長寬比與鏡頭目前的方向計算兩個包圍球需要的取景距離。
      requiredDistance = Math.max(requiredDistance,
        distanceToFrame(playerCenter, Math.hypot(player.radius, PLAYER_FRAME_HEIGHT / 2), tanX, tanY),
        distanceToFrame(targetCenter, Math.hypot(target.radius, target.height / 2), tanX, tanY));
    }
    distance = Math.max(requiredDistance, THREE.MathUtils.damp(distance, CAMERA_DISTANCE, CAMERA_POSITION_RATE, dt));
    camera.position.copy(focus).addScaledVector(back, distance);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
  }

  update(0, false);
  return { getMoveYaw, updateControls, update };
}
