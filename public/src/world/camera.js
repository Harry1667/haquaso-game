import * as THREE from 'three';

const CAMERA_DISTANCE = 5.2;
const CAMERA_LOOK_HEIGHT = 1.2;
const CAMERA_DEFAULT_PITCH = 0.17;
const CAMERA_PITCH_LIMITS = { min: 0.15, max: 1.2 };
const CAMERA_FOLLOW_RATE = 3;
const CAMERA_POSITION_RATE = 12;
const CAMERA_HEIGHT_RATE = 9;
const CAMERA_CLEARANCE = 0.24;
const CAMERA_MANUAL_HOLD = 0.9;
const CAMERA_KEY_SPEED = 2.2;
const CAMERA_DRAG_SPEED = { yaw: 0.005, pitch: 0.004 };
const LOCK_CAMERA_PITCH = 0.38;
const LOCK_CAMERA_RATE = 8;
const LOCK_SHOULDER_OFFSET = 1.2;
const LOCK_SHOULDER_HEIGHT = 0.55;
const LOCK_CLOSE_YAW = THREE.MathUtils.degToRad(56);
const LOCK_CLOSE_DISTANCE = { full: 1.7, start: 4.5 };
const LOCK_FRAME_FILL = 0.88;
const PLAYER_FRAME_HEIGHT = 1.7;
const LOCK_RING_COLOR = 0xffbf47;
const LOCK_RING_HEIGHT = 0.035;
const LOCK_RING_PADDING = 0.28;

export function createCameraRig(game, player, { cameraSolids, boulder, fadeCanopies }) {
  const { camera, input, scene } = game;
  const focus = player.position.clone().add(new THREE.Vector3(0, CAMERA_LOOK_HEIGHT, 0));
  const playerCenter = new THREE.Vector3();
  const targetCenter = new THREE.Vector3();
  const focusGoal = new THREE.Vector3();
  const orbitBack = new THREE.Vector3();
  const back = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const cameraOffset = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const ideal = new THREE.Vector3();
  const sample = new THREE.Vector3();
  const rayOrigin = new THREE.Vector3();
  const sight = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const obstructions = [];
  const gateSolids = boulder.children.filter((part) => part.isMesh);
  let yaw = Math.atan2(-player.facing.x, -player.facing.z);
  let pitch = CAMERA_DEFAULT_PITCH;
  let freePitch = pitch;
  let distance = CAMERA_DISTANCE;
  let shoulder = 0;
  let manualHold = 0;
  let moveYaw = yaw;
  let lastForward = 0;
  let lastSide = 0;
  let lastStickMoving = false;
  let lockOrder = [];
  let clearance = 1;

  function canLock(monster) {
    return monster.alive && (monster.zone ? monster.zone === player.zone
      : Math.abs(monster.position.y - player.zone.center.y) < 2);
  }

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
    lastStickMoving = false;
    ring.visible = false;
  }

  game.events.on('monster:died', ({ monster }) => {
    if (player.lockTarget === monster) clearLock();
  });
  game.events.on('player:died', clearLock);
  game.events.on('player:fell', () => {
    clearLock();
    focus.copy(player.position);
    focus.y += CAMERA_LOOK_HEIGHT;
    clearance = 1;
  });

  function updateControls(dt) {
    if (player.lockTarget && !canLock(player.lockTarget)) clearLock();
    if (player.alive && input.pressed('Tab')) {
      if (player.lockTarget) {
        const currentIndex = lockOrder.indexOf(player.lockTarget);
        const next = lockOrder.slice(currentIndex + 1).find(canLock);
        if (next && currentIndex >= 0) player.lockTarget = next;
        else clearLock();
      } else {
        lockOrder = game.monsters.filter(canLock)
          .sort((a, b) => a.position.distanceToSquared(player.position) - b.position.distanceToSquared(player.position));
        player.lockTarget = lockOrder[0] ?? null;
      }
    }

    if (player.lockTarget) return;
    const turn = Number(input.held('KeyE') || input.held('ArrowRight')) - Number(input.held('KeyQ') || input.held('ArrowLeft'));
    if (turn || input.mouse.right) manualHold = CAMERA_MANUAL_HOLD;
    else manualHold = Math.max(0, manualHold - dt);
    yaw -= turn * CAMERA_KEY_SPEED * dt;
    if (input.mouse.right) drag(input.mouse.dx, input.mouse.dy);
  }

  function drag(dx, dy) {
    if (player.lockTarget) return;
    manualHold = CAMERA_MANUAL_HOLD;
    yaw -= dx * CAMERA_DRAG_SPEED.yaw;
    freePitch = THREE.MathUtils.clamp(freePitch + dy * CAMERA_DRAG_SPEED.pitch,
      CAMERA_PITCH_LIMITS.min, CAMERA_PITCH_LIMITS.max);
  }

  function getMoveYaw(forward, side, stickMoving) {
    // 以輸入開始時的鏡頭為準，避免按住側移或後退時被自動轉鏡頭帶著繞圈。
    const inputChanged = forward !== lastForward || side !== lastSide || stickMoving !== lastStickMoving;
    if (player.lockTarget || manualHold > 0 || inputChanged) moveYaw = yaw;
    lastForward = forward;
    lastSide = side;
    lastStickMoving = stickMoving;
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
      let rearYaw = Math.atan2(-player.facing.x, -player.facing.z);
      if (target) {
        offset.subVectors(player.position, target.position).setY(0);
        const gap = offset.length();
        if (gap > 0) rearYaw = Math.atan2(offset.x, offset.z);
        // 貼身時逐漸繞到右側，讓兩個模型的輪廓拉開。
        const close = 1 - THREE.MathUtils.smoothstep(gap, LOCK_CLOSE_DISTANCE.full, LOCK_CLOSE_DISTANCE.start);
        rearYaw += LOCK_CLOSE_YAW * close;
      }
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
      const floor = game.world.groundHeight(ring.position.x, ring.position.z);
      ring.visible = Number.isFinite(floor);
      ring.position.y = floor + LOCK_RING_HEIGHT;
      ring.scale.setScalar(target.radius + LOCK_RING_PADDING);
    }
    const blend = 1 - Math.exp(-CAMERA_POSITION_RATE * dt);
    focus.x = THREE.MathUtils.lerp(focus.x, focusGoal.x, blend);
    focus.y = THREE.MathUtils.damp(focus.y, focusGoal.y, CAMERA_HEIGHT_RATE, dt);
    focus.z = THREE.MathUtils.lerp(focus.z, focusGoal.z, blend);
    shoulder = THREE.MathUtils.lerp(shoulder, target ? 1 : 0, blend);
    distance = THREE.MathUtils.damp(distance, CAMERA_DISTANCE, CAMERA_POSITION_RATE, dt);

    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);
    const flat = Math.cos(pitch);
    orbitBack.set(sinYaw * flat, Math.sin(pitch), cosYaw * flat);
    cameraOffset.copy(orbitBack).multiplyScalar(distance);
    cameraOffset.x += cosYaw * LOCK_SHOULDER_OFFSET * shoulder;
    cameraOffset.y += LOCK_SHOULDER_HEIGHT * shoulder;
    cameraOffset.z -= sinYaw * LOCK_SHOULDER_OFFSET * shoulder;
    if (target) {
      const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * LOCK_FRAME_FILL / camera.zoom;
      const tanX = tanY * camera.aspect;
      const playerBounds = Math.hypot(player.radius, PLAYER_FRAME_HEIGHT / 2);
      const targetBounds = Math.hypot(target.radius, target.height / 2);
      // 越肩後鏡頭仍朝向兩者之間。拉遠會稍微改變視線角度，所以用新的鏡頭方向重新取景。
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const lookDistance = cameraOffset.length();
        back.copy(cameraOffset).divideScalar(lookDistance);
        right.set(back.z, 0, -back.x).normalize();
        up.crossVectors(back, right);
        const required = Math.max(
          distanceToFrame(playerCenter, playerBounds, tanX, tanY),
          distanceToFrame(targetCenter, targetBounds, tanX, tanY));
        if (required <= lookDistance) break;
        const pullBack = required - lookDistance;
        distance += pullBack;
        cameraOffset.addScaledVector(orbitBack, pullBack);
      }
    }
    eye.copy(player.position);
    eye.y += CAMERA_LOOK_HEIGHT;
    ideal.copy(focus).add(cameraOffset);
    // 視線和近裁切面兩側都查場景實體，碰到障礙就立即拉近。
    sight.subVectors(ideal, eye);
    const reach = sight.length();
    sight.normalize();
    right.set(sight.z, 0, -sight.x).normalize();
    let available = reach;
    for (const side of [0, -1, 1]) {
      rayOrigin.copy(eye).addScaledVector(right, side * 0.13);
      raycaster.set(rayOrigin, sight);
      raycaster.far = available;
      obstructions.length = 0;
      raycaster.intersectObjects(cameraSolids, false, obstructions);
      if (boulder.visible) raycaster.intersectObjects(gateSolids, false, obstructions);
      if (obstructions.length) available = Math.max(0, obstructions[0].distance - CAMERA_CLEARANCE);
    }
    const clear = reach > 0 ? available / reach : 1;
    clearance = Math.min(clear, THREE.MathUtils.damp(clearance, clear, 6, dt));
    camera.position.lerpVectors(eye, ideal, clearance);
    if (camera.position.distanceToSquared(focus) < 0.3 ** 2) {
      sample.subVectors(focus, ideal).add(camera.position);
      camera.lookAt(sample);
    } else {
      camera.lookAt(focus);
    }
    camera.updateMatrixWorld();
    fadeCanopies(eye, camera.position, dt);
  }

  update(0, false);
  return { drag, getMoveYaw, updateControls, update };
}
