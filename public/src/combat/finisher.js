// 原創終結演出：用本作模型快照、交錯切面與鏡頭段落，不改角色狀態或死亡時計。
import * as THREE from 'three';
import { createFinisherProfile, finisherKind } from './finisher-profiles.js';
import { createBossFinisher, BOSS_FINISHER_IMPACT } from './boss-finisher.js';

// 普通擊殺保留短版武器分鏡；Boss 每類武器各有長分鏡及熔爐岩甲崩解收尾。
export const NORMAL_FINISHER_DURATION = 2.65;
export const BOSS_FINISHER_DURATION = 7.3;
export const FINISHER_DURATION = NORMAL_FINISHER_DURATION;

const clamp = (n) => Math.max(0, Math.min(1, n));
const ease = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };

// 同步複製骨架目前姿態；幾何與貼圖只借用，材質及骨架則由演出自行擁有。
function poseClone(source, materials, skeletons) {
  const copy = source.clone(true);
  const mapping = new Map();
  function pair(a, b) {
    mapping.set(a, b);
    for (let i = 0; i < a.children.length; i += 1) pair(a.children[i], b.children[i]);
  }
  pair(source, copy);
  copy.traverse((node) => {
    if (node.isSkinnedMesh) {
      const original = [...mapping].find(([, value]) => value === node)?.[0];
      node.skeleton = original.skeleton.clone();
      skeletons.add(node.skeleton);
      node.skeleton.bones = original.skeleton.bones.map((bone) => mapping.get(bone) || bone);
      node.bind(node.skeleton, original.bindMatrix);
    }
    if (node.material) {
      const owned = (material) => {
        const next = material.clone();
        next.transparent = true;
        next.opacity = material.userData.startOpacity ?? material.opacity;
        next.userData.finisherOpacity = next.opacity;
        if (Number.isFinite(next.metalness)) next.metalness = Math.min(next.metalness, 0.3);
        if (Number.isFinite(next.roughness)) next.roughness = Math.max(next.roughness, 0.45);
        if (next.emissive) {
          next.emissive.copy(next.color || new THREE.Color(0xdcefff)); next.emissiveIntensity = 0.16;
          if (!next.emissiveMap && next.map) next.emissiveMap = next.map;
        }
        materials.add(next);
        return next;
      };
      node.material = Array.isArray(node.material) ? node.material.map(owned) : owned(node.material);
      node.castShadow = false; node.receiveShadow = false;
    }
  });
  return copy;
}

export function createFinisher({ game, root, monster, weapon, color, boss, reducedMotion, full = boss, duration: requestedDuration }) {
  if (reducedMotion) return null;
  const cinematic = boss || full;
  const duration = requestedDuration ?? (boss ? BOSS_FINISHER_DURATION : cinematic ? NORMAL_FINISHER_DURATION : 0.6);
  const impactAt = boss ? BOSS_FINISHER_IMPACT : cinematic ? 1.03 : 0.11;
  const style = weapon?.attackStyle || 'slash';
  const kind = finisherKind(weapon);
  const stage = new THREE.Group();
  stage.name = boss ? 'c-finisher-boss' : cinematic ? 'c-finisher-normal' : 'c-finisher-local';
  stage.userData.style = style; stage.userData.profile = boss ? `boss-${kind}` : kind;
  stage.position.copy(monster.position);
  stage.position.y += cinematic ? 80 : (monster.height || 1.7) * 0.55;
  game.scene.add(stage);
  const geometries = new Set(), materials = new Set();
  const geometry = (value) => { geometries.add(value); return value; };
  const material = (value) => { materials.add(value); return value; };
  const base = {
    position: game.camera.position.clone(), quaternion: game.camera.quaternion.clone(), fov: game.camera.fov,
  };
  const cameraAt = new THREE.Vector3(), aim = new THREE.Vector3();
  const actorMaterials = new Set(), skeletons = new Set();
  function actor(source, height, x, z, maxWidth = Infinity, maxDepth = Infinity) {
    if (!source?.isObject3D) return null;
    const wrapper = new THREE.Group();
    const copy = poseClone(source, actorMaterials, skeletons);
    copy.position.set(0, 0, 0); copy.quaternion.identity();
    wrapper.add(copy);
    copy.updateMatrixWorld(true);
    copy.traverse((node) => { if (node.isSkinnedMesh) node.skeleton.update(); });
    const bounds = new THREE.Box3().setFromObject(copy);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    if (Number.isFinite(size.y) && size.y > 0.01) {
      copy.position.set(-center.x, -bounds.min.y, -center.z);
      // 熔渣魔的前臂遠比軀幹寬：以完整包圍盒限寬／限深，不能只按身高塞進舞台。
      const scale = Math.min(height / size.y, maxWidth / Math.max(0.01, size.x), maxDepth / Math.max(0.01, size.z));
      wrapper.scale.setScalar(scale);
      wrapper.userData.finisherBounds = { width: size.x * scale, height: size.y * scale, depth: size.z * scale };
    }
    wrapper.position.set(x, 0, z);
    wrapper.userData.finisherMaterials = [];
    copy.traverse((node) => {
      if (node.material) wrapper.userData.finisherMaterials.push(...(Array.isArray(node.material) ? node.material : [node.material]));
    });
    stage.add(wrapper);
    return wrapper;
  }
  let hero, foe, weaponClose, dome, screen, bars, tint, impact;
  if (cinematic) {
    // 遠離場景的封閉舞台，無需改 scene.background / fog 或原角色可見性。
    dome = new THREE.Mesh(geometry(new THREE.SphereGeometry(34, 20, 12)),
      material(new THREE.MeshBasicMaterial({ color: 0x080c18, side: THREE.BackSide, fog: false, toneMapped: false })));
    stage.add(dome);
    hero = actor(game.player?.object3D, 1.85, -1.45, 1.2);
    foe = actor(monster.object3D || monster.body, boss ? 3.4 : 2.4, 1.45, -0.25, boss ? 3.9 : 2.8, boss ? 2.8 : 2.6);
    if (hero) { hero.name = 'c-finisher-hero'; hero.rotation.y = 0.15; }
    if (foe) { foe.name = 'c-finisher-foe'; foe.rotation.y = -0.2; }
    weaponClose = actor(weapon?.object3D, 1.8, -0.9, 1.8);
    if (weaponClose) {
      weaponClose.name = 'c-finisher-weapon';
      weaponClose.position.y = 0.65; weaponClose.rotation.z = -0.35;
      for (const material of weaponClose.userData.finisherMaterials) {
        if (material.emissive) material.emissiveIntensity = 0.35;
      }
    }
    const key = new THREE.PointLight(0xdcefff, 35, 22, 2);
    key.position.set(-2, 4, 5); stage.add(key);
    const rim = new THREE.PointLight(color, 60, 24, 2);
    rim.position.set(4, 3, -3); stage.add(rim);
    screen = document.createElement('div');
    screen.className = 'c-finisher-screen';
    screen.setAttribute?.('aria-hidden', 'true');
    screen.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:15;';
    bars = document.createElement('div');
    bars.style.cssText = 'position:absolute;inset:0;border-top:7vh solid #03050b;border-bottom:7vh solid #03050b;box-sizing:border-box;';
    tint = document.createElement('div');
    tint.style.cssText = 'position:absolute;inset:0;background:radial-gradient(ellipse,transparent 18%,rgba(2,4,12,.68) 85%);';
    impact = document.createElement('div');
    // 單次黑場加少量亮切面，不整屏反覆閃白。
    impact.style.cssText = `position:absolute;inset:0;opacity:0;background:linear-gradient(154deg,transparent 48.5%,#edfaff 49%,#edfaff 50%,transparent 50.5%),rgba(0,0,0,.78);`;
    screen.appendChild(tint); screen.appendChild(bars); screen.appendChild(impact); root.appendChild(screen);
  }

  const focus = new THREE.Vector3(cinematic ? 1.45 : 0, cinematic ? 1.65 : 0, cinematic ? -0.25 : 0);
  const profile = boss ? createBossFinisher({ kind, stage, focus, foe, hero, weaponClose, dome, geometry, material })
    : createFinisherProfile({ stage, focus, kind, color, cinematic, geometry, material });
  stage.userData.duration = duration;
  if (impact) impact.style.background = profile.impactBackground;
  let time = 0, disposed = false, impactShown = false;

  function dispose() {
    if (disposed) return;
    disposed = true;
    stage.removeFromParent(); screen?.remove();
    for (const mesh of profile.instanced) mesh.dispose();
    for (const item of geometries) item.dispose();
    for (const item of [...materials, ...actorMaterials]) item.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
    if (cinematic) {
      if (game.camera.position.distanceTo(stage.position) > 35) {
        base.position.copy(game.camera.position); base.quaternion.copy(game.camera.quaternion);
      }
      game.camera.position.copy(base.position); game.camera.quaternion.copy(base.quaternion);
      game.camera.fov = base.fov; game.camera.updateProjectionMatrix(); game.camera.updateMatrixWorld();
    }
  }

  function composeCamera(t) {
    const camera = game.camera;
    // world 在前一階段擺好的玩家鏡頭才是返場目的地；不把上幀舞台鏡頭存回去。
    if (camera.position.distanceTo(stage.position) > 35) {
      base.position.copy(camera.position); base.quaternion.copy(camera.quaternion);
    }
    const portrait = t < (boss ? 0.6 : 0.34);
    let shotFov = portrait ? 36 : t < impactAt ? 48 : 61;
    if (boss) {
      shotFov = profile.poseCamera(t, cameraAt, aim, camera.aspect);
    } else if (portrait) {
      const u = ease(t / 0.34);
      cameraAt.set(-1.1 + u * 0.35, 1.55, 4.0 - u * 0.3);
      aim.set(-1.0, 1.2, 1.15);
    } else if (t < 0.67) {
      const u = ease((t - 0.34) / 0.33);
      cameraAt.set(-2.0 - u, 2.4, 6.4); aim.set(0.15, 1.6, 0.3);
      if (kind === 'smash') { cameraAt.set(-2.4, 0.8, 6.8); aim.set(0.7, 2.3, 0); }
      else if (kind === 'bow' || kind === 'gun') { cameraAt.set(-3.5, 1.9, 5.5); aim.set(0, 1.5, 0.4); }
      else if (kind === 'magic') { cameraAt.set(0.2, 2.8, 7); aim.copy(focus); }
      else if (kind === 'throw') { cameraAt.set(-3 + u * 2, 2.8, 7); aim.copy(focus); }
    } else if (t < impactAt) {
      const u = (t - 0.67) / (impactAt - 0.67);
      cameraAt.set(4.2 - u * 1.4, 1.5 + u * 0.8, 5.4); aim.copy(focus);
      if (kind === 'smash') cameraAt.set(3.8, 1 + u, 6.8);
      else if (kind === 'throw') cameraAt.set(Math.cos(u * 1.2) * 5, 2.5, 6 + Math.sin(u * 1.2));
      else if (kind === 'bow') cameraAt.set(-3.2 + u, 1.8, 6.5);
      else if (kind === 'gun') cameraAt.set(0.2, 1.7, 6.5);
      else if (kind === 'magic') cameraAt.set(1.2, 2.5, 7.8 - u * 0.6);
    } else {
      const u = ease((t - impactAt) / 0.8);
      cameraAt.set(0.2 + u * 0.8, 2.5 + u * 1.3, (boss ? 10.8 : 9.2) + u * 1.5); aim.set(0.8, 1.6, 0);
    }
    // 直式畫面拉遠構圖，避免把角色或重點切面裁光。
    if (!boss && camera.aspect < 0.8) cameraAt.z += 1.8;
    cameraAt.add(stage.position); aim.add(stage.position);
    camera.position.copy(cameraAt); camera.lookAt(aim);
    const returnMix = ease((t - (boss ? profile.returnAt : 2.16)) / (boss ? profile.returnDuration : 0.49));
    // 在短暗幕最深處切回玩家鏡頭，不讓相機穿越舞台與關卡之間的距離。
    if (returnMix >= 0.5) {
      camera.position.copy(base.position); camera.quaternion.copy(base.quaternion);
    }
    camera.fov = returnMix >= 0.5 ? base.fov : shotFov;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    bars.style.opacity = String(1 - returnMix);
    tint.style.background = returnMix > 0 ? '#03050b' : 'radial-gradient(ellipse,transparent 18%,rgba(2,4,12,.68) 85%)';
    tint.style.opacity = String(returnMix > 0 ? Math.sin(returnMix * Math.PI) : t < 0.67 ? 0.5 : 1);
    // 回到世界時仍可看到原怪物的既有崩解，舞台快照則一併收起。
    dome.visible = stage.visible = returnMix < 0.5;
  }

  function update(dt) {
    if (disposed) return true;
    // 演出採絕對時間取樣，不做物理積分；RAF 偶爾慢一格時仍跟音效時計對齊。
    time += Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (time >= duration) { dispose(); return true; }
    const t = cinematic ? time * (boss ? BOSS_FINISHER_DURATION : NORMAL_FINISHER_DURATION) / duration : time;
    stage.userData.phase = boss ? profile.phase(t) : t < (cinematic ? 0.34 : 0.04) ? 'portrait' : t < (cinematic ? 0.67 : 0.08) ? 'charge'
      : t < impactAt ? 'cuts' : t < impactAt + 0.055 ? 'impact' : t < (cinematic ? 1.85 : 0.35) ? 'release' : 'aftermath';
    if (cinematic) {
      composeCamera(t);
      if (!boss && kind === 'slash') {
        // 切縫先停留，再讓背幕漸淡、黑色裂片撐開；中心留給角色，不加透明爆炸球。
        const grey = ease((t - 1.13) / 0.14) * (1 - ease((t - 1.85) / 0.27)) * 0.44;
        dome.material.color.setRGB(0.012 + grey, 0.018 + grey, 0.032 + grey);
      }
      if (!boss && weaponClose) { weaponClose.visible = t < 0.42; weaponClose.rotation.y = t * 0.7; }
      if (!boss && hero) {
        const dash = ease((t - 0.68) / 0.35), charge = ease((t - 0.34) / 0.33);
        hero.position.set(-1.45, 0, 1.2); hero.rotation.y = 0.15;
        if (kind === 'slash') {
          hero.position.x += dash * 5.3; hero.position.z -= dash * 0.35; hero.rotation.y += dash * 1.45;
        } else if (kind === 'smash') {
          hero.position.x += dash * 1.1; hero.position.y = Math.sin(dash * Math.PI) * 0.8;
          hero.rotation.z = -Math.sin(dash * Math.PI) * 0.24;
        } else if (kind === 'throw') {
          hero.position.z -= dash * 0.45; hero.rotation.y += Math.sin(dash * Math.PI) * 1.1;
        } else if (kind === 'magic') {
          hero.position.y = charge * (1 - ease((t - 1.03) / 0.7)) * 0.4; hero.rotation.y += charge * 0.3;
        } else if (kind === 'bow') {
          hero.position.x -= charge * 0.3; hero.rotation.y += 0.9; hero.rotation.z = Math.sin(dash * Math.PI) * 0.08;
        } else {
          const recoil = Math.max(0, Math.sin((t - 0.69) * Math.PI / 0.15));
          hero.position.x -= t >= 0.69 && t < 1.22 ? recoil * 0.12 : 0; hero.rotation.y += 0.55;
        }
      }
      if (!boss && foe) {
        const recoil = ease((t - impactAt) / 0.4);
        foe.rotation.z = -recoil * 0.2;
        foe.position.x = 1.45 + recoil * 0.65;
        foe.position.y = kind === 'smash' ? -recoil * 0.35 : kind === 'magic' ? recoil * 0.55 : recoil * 0.18;
        const opacity = 1 - ease((t - impactAt - 0.35) / 0.9);
        for (const material of foe.userData.finisherMaterials) material.opacity = material.userData.finisherOpacity * opacity;
      }
      if (t >= impactAt && !impactShown) impactShown = true;
      impact.style.opacity = String(impactShown && t < impactAt + 0.055 ? 0.8 : 0);
    }
    profile.update(cinematic ? t : t * 1.03 / impactAt, game.camera);
    return false;
  }
  update(0);
  return { update, dispose, stage, get duration() { return duration; }, get time() { return time; }, get disposed() { return disposed; } };
}
