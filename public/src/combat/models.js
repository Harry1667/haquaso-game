// 乙：怪物模型的載入與動作控制。
// 同一個模型只下載一次，之後用 SkeletonUtils.clone 複製（帶骨架的模型直接 .clone() 會壞）。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { addMonsterGear } from './monster-gear.js';

const FADE = 0.15; // 動作切換的淡入淡出秒數

// 每種怪物用哪個模型、縮放多少、動作叫什麼名字。
// rawHeight 是模型原本的高度，targetHeight 是想要縮放成的高度（主角 1.7）。
// clips 的值會先找完全同名的動作，找不到再找「…|名稱」結尾的（Quaternius 的模型前面有 CharacterArmature|）。
export const MODEL_DEFS = {
  skeleton: {
    url: '/assets/models/monsters/Skeleton_Warrior.glb',
    rawHeight: 2.59,
    targetHeight: 1.85,
    clips: { idle: 'Idle', move: 'Walking_A', run: 'Running_A', attack: '1H_Melee_Attack_Chop', hit: 'Hit_A', die: 'Death_A' },
  },
  flyer: {
    url: '/assets/models/monsters/Armabee.glb',
    rawHeight: 2.34,
    targetHeight: 1.3,
    metalness: 0, // 原檔是 0.4，場景沒有環境貼圖時會變得很暗
    clips: { idle: 'Flying_Idle', move: 'Fast_Flying', run: 'Fast_Flying', attack: 'Headbutt', hit: 'HitReact', die: 'Death' },
  },
  ghost: {
    url: '/assets/models/monsters/Ghost.glb',
    rawHeight: 3.13,
    targetHeight: 2.0,
    opacity: 0.8, // 半透明：沒有實體的感覺
    metalness: 0,
    glow: { material: 'Ghost_Main', color: 0x8a5cff, intensity: 0.55 }, // 身體微微發光
    clips: { idle: 'Flying_Idle', move: 'Fast_Flying', run: 'Fast_Flying', attack: 'Punch', hit: 'HitReact', die: 'Death' },
  },
  blob: {
    url: '/assets/models/monsters/Green_Blob.glb',
    rawHeight: 1.9,
    targetHeight: 1.35,
    metalness: 0,
    clips: { idle: 'Idle', move: 'Walk', run: 'Walk', attack: 'Bite_Front', hit: 'HitRecieve', die: 'Death' },
  },
  boss: {
    url: '/assets/models/monsters/Giant.glb',
    rawHeight: 3.88,
    targetHeight: 3.6,
    clips: { idle: 'Idle', move: 'Walk', run: 'Run', attack: 'Attack', hit: 'HitRecieve', die: 'Death' },
  },
};

// 只播一次、播完停在最後一格的動作
const ONCE = new Set(['attack', 'hit', 'die']);

const cache = new Map(); // type → Promise<gltf>
const loader = new GLTFLoader();

function loadGltf(type) {
  if (!cache.has(type)) {
    const { url } = MODEL_DEFS[type];
    const p = loader.loadAsync(url).catch((cause) => {
      cache.delete(type);
      throw new Error(`載入怪物模型失敗（${url}）：${cause.message || cause}`, { cause });
    });
    cache.set(type, p);
  }
  return cache.get(type);
}

// 先把要用到的模型都下載好
export async function preloadModels(types) {
  await Promise.all(types.map(loadGltf));
}

function findClip(animations, name) {
  return animations.find((c) => c.name === name) || animations.find((c) => c.name.endsWith(`|${name}`)) || null;
}

// 建立一隻怪物的模型。回傳 { root, mixer, play, materials, duration }
export async function createMonsterModel(type) {
  const def = MODEL_DEFS[type];
  if (!def) throw new Error(`沒有這種怪物的模型設定：${type}`);
  const gltf = await loadGltf(type);
  const model = cloneSkinned(gltf.scene);
  model.scale.setScalar(def.targetHeight / def.rawHeight);

  // 每一隻都要有自己的材質，被打中閃色時才不會整群一起閃
  const materials = [];
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.castShadow = true;
    part.frustumCulled = false; // 骨架動畫會讓包圍盒不準，避免怪物在畫面邊緣突然消失
    const list = Array.isArray(part.material) ? part.material : [part.material];
    const cloned = list.map((m) => {
      const c = m.clone();
      if (def.metalness != null && 'metalness' in c) c.metalness = def.metalness;
      if (def.glow && c.name === def.glow.material && c.emissive) {
        c.emissive.setHex(def.glow.color);
        c.emissiveIntensity = def.glow.intensity;
      }
      if (def.opacity != null) {
        c.transparent = true;
        c.opacity = def.opacity;
        c.depthWrite = false;
      }
      // 記住原本的發光，被打中閃色後要還原
      if (c.emissive) c.userData.baseEmissive = { color: c.emissive.clone(), intensity: c.emissiveIntensity };
      materials.push(c);
      return c;
    });
    part.material = Array.isArray(part.material) ? cloned : cloned[0];
  });

  // 原創配件（角、護甲、尖刺、發光魔星）；材質也加進受擊閃色的清單
  materials.push(...addMonsterGear(type, gltf.scene, model));

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const [key, clipName] of Object.entries(def.clips)) {
    const clip = findClip(gltf.animations, clipName);
    if (!clip) {
      console.warn(`[combat] ${type} 找不到動作 ${clipName}`);
      continue;
    }
    const action = mixer.clipAction(clip);
    if (ONCE.has(key)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions[key] = action;
  }

  let current = null;
  let currentKey = '';
  // 播動作，回傳動作長度（秒）。同一個循環動作重複呼叫不會重播。
  function play(key, { restart = false, timeScale = 1 } = {}) {
    const next = actions[key] || actions.idle;
    if (!next) return 0;
    if (next === current && !restart && !ONCE.has(key)) return next.getClip().duration;
    next.reset();
    next.setEffectiveTimeScale(timeScale);
    next.setEffectiveWeight(1);
    next.play();
    if (current && current !== next) current.crossFadeTo(next, FADE, false);
    current = next;
    currentKey = key;
    return next.getClip().duration / timeScale;
  }

  play('idle');
  // 每一隻的待機動作錯開，才不會整齊劃一
  if (current) current.time = Math.random() * current.getClip().duration;

  return {
    root: model,
    mixer,
    materials,
    play,
    get currentKey() {
      return currentKey;
    },
    duration: (key) => (actions[key] ? actions[key].getClip().duration : 0),
    // 目前動作播到哪裡（0～1）
    progress: () => (current ? Math.min(1, current.time / current.getClip().duration) : 1),
    // 改變目前動作的播放速度（擊殺慢動作用）
    setSpeed(scale) {
      if (current) current.setEffectiveTimeScale(scale);
    },
  };
}
