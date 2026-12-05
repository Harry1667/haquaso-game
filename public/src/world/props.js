import * as THREE from 'three';

const PAD_RADIUS = 0.85;
const PAD_SURFACE = 0.4;
const PAD_REBOUND_TIME = 0.32;
const FLAT_PROP_MIN_HEIGHT = 2.5;
const FLAT_PROP_THIN_RATIO = 0.4;
const FLAT_PROP_LIFT = 0.02;
const LADDER_REACH = 5;
const LADDER_WALL_DISTANCE = 2.5;
const LADDER_STEP = 0.1;
const PLAYER_HEIGHT = 1.7;
const UP = new THREE.Vector3(0, 1, 0);

export function canPlace(weapon) {
  return weapon?.use === 'bounce' && (weapon.mode === 'place' || weapon.mode === 'climb');
}

export function createProps(game, rockMass, showHint) {
  const placed = new Map();
  const { groundHeight } = game.world;
  const wallRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(), 0, LADDER_WALL_DISTANCE);

  function remove(weapon) {
    placed.get(weapon)?.object.removeFromParent();
    placed.delete(weapon);
  }

  function removeDropped() {
    for (const weapon of placed.keys()) {
      if (!game.inventory.weapons.includes(weapon)) remove(weapon);
    }
  }

  game.events.on('weapon:broken', ({ weapon }) => remove(weapon));
  game.events.on('weapon:changed', removeDropped);

  function findLadderSite(player) {
    const { position, facing } = player;
    wallRay.ray.origin.copy(position).addScaledVector(UP, PLAYER_HEIGHT);
    wallRay.ray.direction.copy(facing);
    const hit = wallRay.intersectObject(rockMass, false)[0];
    if (!hit) return null;
    const normal = hit.face.normal;
    if (Math.abs(normal.y) > 0.5 || facing.dot(normal) > -0.4) return null;

    const intoWall = normal.clone().setY(0).normalize().negate();
    const top = hit.point.clone();
    // 沿著岩面的法線找上緣，即使玩家斜著面對也能把梯子靠正。
    for (let offset = -0.1; offset <= 1.5; offset += LADDER_STEP) {
      top.copy(hit.point).addScaledVector(intoWall, offset);
      top.y = groundHeight(top.x, top.z);
      if (top.y > position.y + PLAYER_HEIGHT) break;
    }
    if (top.y <= position.y + PLAYER_HEIGHT) return null;
    const base = top.clone().addScaledVector(intoWall, -1);
    base.y = groundHeight(base.x, base.z);
    const landing = top.clone().addScaledVector(intoWall, player.radius + LADDER_STEP);
    landing.y = groundHeight(landing.x, landing.z);
    const length = base.distanceTo(top);
    if (length > LADDER_REACH || top.y - base.y <= PLAYER_HEIGHT
      || !Number.isFinite(landing.y) || Math.abs(landing.y - top.y) > 0.46) return null;
    return { base, top, landing, length, facing: intoWall };
  }

  function place(weapon, player) {
    const ladder = weapon.mode === 'climb' ? findLadderSite(player) : null;
    if (weapon.mode === 'climb' && !ladder) {
      game.events.emit('item:placement-failed', { weapon, reason: 'wall' });
      showHint('要面對岩壁才能架');
      return;
    }
    const position = ladder?.base ?? player.position.clone().addScaledVector(player.facing, 1.2);
    position.y = groundHeight(position.x, position.z);
    if (!Number.isFinite(position.y)) {
      game.events.emit('item:placement-failed', { weapon, reason: 'ground' });
      showHint('前方沒有地面可以放置');
      return;
    }

    const model = weapon.makeProp();
    const object = new THREE.Group();
    object.position.copy(position);
    object.add(model);
    object.name = ladder ? '場上的攀爬道具' : '場上的彈跳道具';
    if (ladder) {
      model.rotation.y = Math.atan2(-ladder.facing.x, -ladder.facing.z);
      object.quaternion.setFromUnitVectors(UP, ladder.top.clone().sub(position).normalize());
      object.scale.y = ladder.length / (model.userData.height ?? LADDER_REACH);
    } else {
      object.rotation.y = player.object3D.rotation.y;
      // 圖片或扁平的模型（例如螺旋彈簧）是直立的，比踩踏面高很多；把它平放在地上當墊子。
      const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
      const thin = Math.min(size.x, size.z);
      if (size.y > PAD_SURFACE * FLAT_PROP_MIN_HEIGHT && thin < size.y * FLAT_PROP_THIN_RATIO) {
        if (size.z <= size.x) {
          model.rotation.x = -Math.PI / 2;
          model.position.set(0, thin / 2 + FLAT_PROP_LIFT, size.y / 2);
        } else {
          model.rotation.z = Math.PI / 2;
          model.position.set(size.y / 2, thin / 2 + FLAT_PROP_LIFT, 0);
        }
      }
    }
    remove(weapon);
    placed.set(weapon, { object, weapon, ladder, rebound: 0 });
    game.scene.add(object);
    game.events.emit('item:placed', { weapon });
    if (ladder) game.events.emit('item:used', { weapon });
  }

  function findPad(position, nextY, grounded) {
    for (const prop of placed.values()) {
      if (prop.ladder) continue;
      const base = prop.object.position;
      if (Math.hypot(position.x - base.x, position.z - base.z) > PAD_RADIUS) continue;
      const surface = base.y + PAD_SURFACE;
      if (grounded ? Math.abs(position.y - base.y) < PAD_SURFACE
        : position.y >= base.y - 0.035 && nextY <= surface) return prop;
    }
    return null;
  }

  function rebound(prop) {
    prop.rebound = PAD_REBOUND_TIME;
    prop.object.scale.y = 0.5;
    game.events.emit('item:used', { weapon: prop.weapon });
  }

  function findLadder(player, direction) {
    for (const { ladder } of placed.values()) {
      if (ladder && player.position.distanceTo(ladder.base) < 0.65
        && direction.dot(ladder.facing) > 0.5) return ladder;
    }
    return null;
  }

  return {
    place, findPad, rebound, findLadder,
    hasLadder(ladder) {
      for (const prop of placed.values()) {
        if (prop.ladder === ladder) return true;
      }
      return false;
    },
    update(dt) {
      removeDropped();
      for (const prop of placed.values()) {
        if (prop.rebound === 0) continue;
        prop.rebound = Math.max(0, prop.rebound - dt);
        const phase = 1 - prop.rebound / PAD_REBOUND_TIME;
        prop.object.scale.y = 1 - 0.5 * (1 - phase) ** 2 * Math.cos(phase * Math.PI * 2);
      }
    },
  };
}
