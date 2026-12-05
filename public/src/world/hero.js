import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLAYER_ACTIONS } from '../core/rules.js';
import { applyToonMaterial } from './toon.js';

const MODEL_URL = '/assets/models/hero/Knight.glb';
const MODEL_SCALE = 1.7 / 2.47;
const CLIPS = {
  idle: 'Idle',
  run: 'Running_A',
  attack_smash: '2H_Melee_Attack_Chop',
  attack_slash: '1H_Melee_Attack_Slice_Horizontal',
  attack_shoot: 'Throw',
  attack_magic: 'Spellcast_Shoot',
  hit: 'Hit_A',
  die: 'Death_A',
  roll: 'Dodge_Forward',
  jump: 'Jump_Start',
  fall: 'Jump_Idle',
  glide: 'Jump_Idle',
};

// 命中時間以動畫的進度（0～1）表示，換模型時跟著調整。
const ATTACKS = {
  attack_smash: { hitFraction: 0.52, timeScale: 2.5 },
  attack_slash: { hitFraction: 0.24, timeScale: 1.5 },
  attack_shoot: { hitFraction: 0.54, timeScale: 2.2 },
  attack_magic: { hitFraction: 0.30, timeScale: 1.3 },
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
  const poseGlider = createGliderPose(model, rightHand, handSlot);

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map();
  for (const name of PLAYER_ACTIONS) {
    const source = THREE.AnimationClip.findByName(animations, CLIPS[name]);
    if (!source || source.duration <= 0) throw new Error(`主角模型缺少可播放的動作：${CLIPS[name]}`);
    // 讓 fall 和 glide 各有自己的淡入淡出，並由物理系統處理根骨位移。
    const clip = ['roll', 'jump', 'fall', 'glide'].includes(name) ? source.clone() : source;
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
    if (!['idle', 'run', 'fall', 'glide'].includes(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(name, { action, ...ATTACKS[name] });
  }
  return { model, rightHand, handSlot, poseGlider, mixer, actions, bodyMaterials };
}

function createGliderPose(model, grip, handSlot) {
  const wrist = grip.parent.parent;
  const forearm = wrist.parent;
  const upperArm = forearm.parent;
  const liftedUpper = new THREE.Vector3(-0.44, 0.87, 0.23).normalize();
  const liftedFore = new THREE.Vector3(0.14, 0.94, 0.31).normalize();
  const normalGrip = handSlot.quaternion.clone();
  const modelRotation = new THREE.Quaternion();
  const parentRotation = new THREE.Quaternion();
  const delta = new THREE.Quaternion();
  const current = new THREE.Vector3();
  const desired = new THREE.Vector3();

  function aim(bone, child, direction) {
    current.copy(child.position).normalize().applyQuaternion(bone.quaternion);
    bone.parent.getWorldQuaternion(parentRotation).invert();
    desired.copy(direction).applyQuaternion(modelRotation).applyQuaternion(parentRotation);
    bone.quaternion.premultiply(delta.setFromUnitVectors(current, desired));
  }

  return (active) => {
    if (!active) {
      handSlot.quaternion.copy(normalGrip);
      return;
    }
    // 保留滯空的身體姿勢，抬起右臂，武器仍從手掌往上伸。
    model.getWorldQuaternion(modelRotation);
    aim(upperArm, forearm, liftedUpper);
    aim(forearm, wrist, liftedFore);
    grip.getWorldQuaternion(parentRotation).invert();
    handSlot.quaternion.multiplyQuaternions(parentRotation, modelRotation);
  };
}
