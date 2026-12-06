import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLAYER_ACTIONS } from '../core/rules.js';
import { applyToonMaterial } from './toon.js';
import { addHeroGear } from './hero-gear.js';
import { addHeroMotion } from './hero-motion.js';

const MODEL_URL = '/assets/models/hero/Apprentice.glb';
const MODEL_SCALE = 1; // 鍛造學徒的模型本身就是 1.7 公尺高
// run 的腳趾骨在觸地區間（第 3～6 格，30 FPS）向後移 0.54 公尺。
export const RUN_REFERENCE_SPEED = 5.4;
export const JUMP_START_TIME = 0.2;
const OPTIONAL_CLIPS = { climb: 'idle', fly: 'fall', attack_bow: 'attack_shoot' };
const LOOPING_ACTIONS = ['idle', 'run', 'fall', 'glide', 'climb', 'fly'];

// 命中時間以動畫的進度（0～1）表示，換模型時跟著調整。
const ATTACKS = {
  attack_smash: { hitFraction: 0.52, timeScale: 2.5 },
  attack_slash: { hitFraction: 0.24, timeScale: 1.5 },
  attack_shoot: { hitFraction: 0.54, timeScale: 2.2 },
  attack_magic: { hitFraction: 0.30, timeScale: 1.3 },
  attack_bow: { hitFraction: 0.64, timeScale: 1.1 }, // 拉弓：放箭在 0.45 秒（全長 0.7 秒）
};

export async function loadHero() {
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(MODEL_URL);
  } catch (cause) {
    throw new Error(`載入主角模型失敗（${MODEL_URL}）`, { cause });
  }
  const { scene: model, animations } = gltf;
  model.scale.setScalar(MODEL_SCALE);
  const rightHand = model.getObjectByName('handslotr');
  if (!rightHand?.isBone) throw new Error(`主角模型缺少右手掛點：${MODEL_URL}`);
  const upperBack = model.getObjectByName('chest') ?? model.getObjectByName('spine');
  if (!upperBack?.isBone) throw new Error(`主角模型缺少上背骨頭：${MODEL_URL}`);

  applyToonMaterial(model);
  const bodyMaterials = new Set();
  model.traverse((part) => {
    if (!part.isMesh) return;
    // 內建劍盾由武器欄取代。
    if (part.parent === rightHand || part.parent.name === 'handslotl') part.visible = false;
    if (!part.visible) return;
    part.castShadow = true;
    for (const material of [part.material].flat()) bodyMaterials.add(material);
  });

  const handSlot = new THREE.Group();
  handSlot.scale.setScalar(1 / MODEL_SCALE);
  rightHand.add(handSlot);
  const backSlot = new THREE.Group();
  backSlot.name = '背部掛點';
  upperBack.add(backSlot);
  // 護肩、護臂、膝甲、髮束、寶石、披風（掛在骨頭上，跟著動畫動）；受傷閃色也一起閃
  const gear = addHeroGear(model, backSlot);
  for (const material of gear.materials) bodyMaterials.add(material);
  // 每次場景更新矩陣之後，披風的布料模擬往前走一步（骨頭位置此時最新）
  const updateMatrixWorld = model.updateMatrixWorld.bind(model);
  model.updateMatrixWorld = (force) => {
    updateMatrixWorld(force);
    gear.step();
  };
  const poseEquipment = createEquipmentPose(model, rightHand, handSlot, upperBack, backSlot);

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map();
  for (const name of new Set([...PLAYER_ACTIONS, ...Object.keys(OPTIONAL_CLIPS)])) {
    let source = THREE.AnimationClip.findByName(animations, name);
    if ((!source || source.duration <= 0) && OPTIONAL_CLIPS[name]) {
      source = THREE.AnimationClip.findByName(animations, OPTIONAL_CLIPS[name]);
    }
    if (!source || source.duration <= 0) throw new Error(`主角模型缺少可播放的動作：${name}`);
    // 空中位移與翻滾距離交給物理，保留模型本身的身體姿勢。
    const clip = ['roll', 'jump', 'fall', 'glide', 'climb', 'fly'].includes(name) ? source.clone() : source;
    if (clip !== source) {
      const root = clip.tracks.find((track) => track.name === 'root.position');
      if (root) {
        for (let i = 3; i < root.values.length; i += 3) {
          root.values[i] = root.values[0];
          if (name !== 'roll') root.values[i + 1] = root.values[1];
          root.values[i + 2] = root.values[2];
        }
      }
    }
    const action = mixer.clipAction(clip);
    if (!LOOPING_ACTIONS.includes(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(name, { action, ...ATTACKS[name] });
  }
  addHeroMotion(model, mixer, actions); // 跑步前傾、扭腰、攻擊蓄力、呼吸
  poseEquipment(0, 0);
  return { model, handSlot, backSlot, poseEquipment, mixer, actions, bodyMaterials };
}

function createEquipmentPose(model, grip, handSlot, upperBack, backSlot) {
  const up = new THREE.Vector3(0, 1, 0);
  const outward = new THREE.Vector3(-0.88, 0.46, -0.12).normalize();
  const modelRotation = new THREE.Quaternion();
  const gripInverse = new THREE.Quaternion();
  const target = new THREE.Quaternion();
  const backRotation = new THREE.Quaternion().setFromAxisAngle(up, Math.PI);
  const backOffset = new THREE.Vector3(0, 0, 0.15);

  const forward = new THREE.Vector3();
  const aimRotation = new THREE.Quaternion();
  const gripPosition = new THREE.Vector3();
  const middle = new THREE.Vector3();
  const leftHand = model.getObjectByName('handl');

  // aimWeight：槍、砲這類武器在發射動作中要整把指向正前方
  // overhead：手上是舉過頭的滑翔道具，沒在滑翔時縮小收在手邊，滑翔時才撐開
  return (rollWeight, glideWeight, aimWeight = 0, overhead = false) => {
    model.getWorldQuaternion(modelRotation);
    // 掛點跟著胸骨移動，抵銷胸骨的轉動和縮放，讓裝備保持直立。
    upperBack.getWorldQuaternion(backSlot.quaternion).invert().multiply(modelRotation).multiply(backRotation);
    const scale = upperBack.getWorldScale(backSlot.scale);
    scale.set(1 / scale.x, 1 / scale.y, 1 / scale.z);
    backSlot.position.copy(backOffset).applyQuaternion(backSlot.quaternion).multiply(backSlot.scale);
    handSlot.quaternion.identity();
    handSlot.position.set(0, 0, 0);
    handSlot.scale.setScalar(THREE.MathUtils.lerp(1, 0.52, rollWeight) * (overhead ? THREE.MathUtils.lerp(0.5, 1, glideWeight) : 1) / MODEL_SCALE);
    if (!rollWeight && !glideWeight && !aimWeight) return;
    // 手臂由動畫控制。翻滾時武器朝外收短，滑翔時道具從掌心朝上。
    grip.getWorldQuaternion(gripInverse).invert();
    if (rollWeight) {
      target.setFromUnitVectors(up, outward).premultiply(modelRotation).premultiply(gripInverse);
      handSlot.quaternion.slerp(target, rollWeight);
    }
    if (glideWeight) {
      handSlot.quaternion.slerp(target.copy(gripInverse).multiply(modelRotation), glideWeight);
      // 滑翔時雙手高舉：把道具從右手移到兩手正中間，看起來是兩隻手一起抓
      if (leftHand) {
        grip.getWorldPosition(gripPosition);
        leftHand.getWorldPosition(middle).lerp(gripPosition, 0.5);
        handSlot.position.copy(grip.worldToLocal(middle)).multiplyScalar(glideWeight);
      }
    }
    if (aimWeight) {
      forward.set(0, 0, 1).applyQuaternion(modelRotation).applyQuaternion(gripInverse);
      handSlot.quaternion.slerp(aimRotation.setFromUnitVectors(up, forward), aimWeight);
    }
  };
}
