// 鍛造過場獨立更新；鍛造暫停世界時仍會繼續，不改動主角或鍛造流程。
import * as THREE from 'three';

const LIMIT = 128;
const HAMMER_INTERVAL = 0.72;
const SAYINGS = ['讓我看看這是什麼……', '嗯——有意思！', '這裡面藏著一把好武器。',
  '先添一把火，靈感就快來了！', '別小看日常的小東西。', '聽！它好像有話要說。'];
const PALETTE = [
  [/雷|電|thunder|lightning|electric/i, 0xffdc48], [/火|炎|焰|熱|fire|flame/i, 0xff692f],
  [/冰|雪|霜|凍|ice|frost/i, 0x9feaff], [/水|海|潮|water/i, 0x389cff],
  [/風|氣|wind|air/i, 0xa1ffd7], [/草|木|花|葉|植|grass|plant|wood/i, 0x67d951],
  [/鋼|鐵|金屬|銀|steel|metal|iron/i, 0xd9e5f5], [/魔|暗|影|咒|magic|dark/i, 0xc18aff],
];
let game, banner, title, detail, rig, light, flame, wave, particles;
let stage = '', age = 0, clock = 0, nextSpark = 0, nextHammer = 0, cursor = 0;
let located = false, element = '', weaponName = '';
const color = new THREE.Color();
const positions = new Float32Array(LIMIT * 3);
const colors = new Float32Array(LIMIT * 3);
const opacity = new Float32Array(LIMIT);
const sizes = new Float32Array(LIMIT);
const life = new Float32Array(LIMIT);
const maxLife = new Float32Array(LIMIT);
const velocity = new Float32Array(LIMIT * 3);
const smoke = new Uint8Array(LIMIT);

function locateForge() {
  const player = game.player?.position;
  let closest = null, distance = Infinity;
  if (player && Array.isArray(game.world?.forges)) {
    for (const forge of game.world.forges) {
      if (![forge.x, forge.y, forge.z].every(Number.isFinite)) continue;
      const d = (forge.x - player.x) ** 2 + (forge.y - player.y) ** 2 + (forge.z - player.z) ** 2;
      if (d < distance) { closest = forge; distance = d; }
    }
  }
  located = Boolean(closest && game.scene);
  if (located) rig.position.set(closest.x, closest.y, closest.z);
  rig.visible = located;
}

function emit(count, gray = false, speed = 1) {
  if (!located) return;
  for (let n = 0; n < count; n += 1) {
    const i = cursor;
    cursor = (cursor + 1) % LIMIT;
    const p = i * 3, a = Math.random() * Math.PI * 2;
    positions[p] = (Math.random() - 0.5) * 0.7;
    positions[p + 1] = 0.75;
    positions[p + 2] = 0.65;
    velocity[p] = Math.cos(a) * speed * (gray ? 0.3 : 1);
    velocity[p + 1] = (gray ? 0.8 : 1.6 + Math.random() * 2) * speed;
    velocity[p + 2] = Math.sin(a) * speed * (gray ? 0.3 : 1);
    colors[p] = gray ? 0.38 : color.r;
    colors[p + 1] = gray ? 0.40 : color.g;
    colors[p + 2] = gray ? 0.44 : color.b;
    maxLife[i] = life[i] = gray ? 0.9 + Math.random() * 0.3 : 0.4 + Math.random() * 0.7;
    sizes[i] = gray ? 0.6 : 0.07 + Math.random() * 0.08;
    opacity[i] = 1;
    smoke[i] = gray ? 1 : 0;
  }
}

function onStage({ stage: next, info, weapon } = {}) {
  if (!['reading', 'drawing', 'done', 'failed'].includes(next)) return;
  if (next === 'reading' || !stage) {
    life.fill(0); opacity.fill(0); weaponName = ''; element = '';
    locateForge();
  }
  stage = next; age = 0; nextSpark = 0; nextHammer = 0;
  if (info || weapon) {
    weaponName = String(weapon?.name || info?.weapon_name || '新武器');
    element = String(weapon?.element || info?.element || '');
  }
  color.setHex(stage === 'reading' ? 0xff8a35 : PALETTE.find(([match]) => match.test(element))?.[1] ?? 0xffffff);
  light.color.copy(color); flame.material.color.copy(color); wave.material.color.copy(color);
  flame.visible = stage !== 'failed'; wave.visible = stage === 'done';
  banner.hidden = false; banner.dataset.stage = stage;
  banner.style.setProperty('--c-forge-accent', `#${color.getHexString()}`);
  title.textContent = stage === 'reading' ? SAYINGS[Math.floor(Math.random() * SAYINGS.length)]
    : stage === 'drawing' ? `正在鍛造：〈${weaponName}〉` : stage === 'done' ? weaponName || '神兵出爐！' : '這次火候不對，再試一次吧。';
  detail.textContent = stage === 'reading' ? '鍛造精靈正在端詳你的作品'
    : stage === 'drawing' ? '爐火持續淬鍊中，完成後就會出爐' : stage === 'done' ? '鍛造完成' : '鍛造精靈正在收拾爐灰';
  if (stage === 'done') emit(56, false, 2.2);
  if (stage === 'failed') { life.fill(0); opacity.fill(0); light.intensity = 0; emit(28, true); }
}

export async function init(g) {
  game = g;
  banner = document.createElement('div');
  banner.className = 'c-forge-cutscene'; banner.hidden = true;
  banner.setAttribute('role', 'status'); banner.setAttribute('aria-live', 'polite'); banner.setAttribute('aria-atomic', 'true');
  banner.innerHTML = '<strong class="c-forge-title"></strong><span class="c-forge-detail"></span><div class="c-forge-loop" aria-hidden="true"><i></i></div>';
  document.getElementById('hud-combat').appendChild(banner);
  title = banner.querySelector('.c-forge-title'); detail = banner.querySelector('.c-forge-detail');
  rig = new THREE.Group(); rig.name = 'c-forge-effects'; rig.visible = false;
  light = new THREE.PointLight(0xff8a35, 0, 8, 2); light.position.set(0, 1.2, 1.3);
  flame = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65, 0), new THREE.MeshBasicMaterial({ color: 0xff8a35, transparent: true, depthWrite: false, toneMapped: false }));
  flame.position.set(0, 0.8, 0.7);
  wave = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 40), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  wave.rotation.x = -Math.PI / 2; wave.position.y = 0.08; wave.visible = false;
  const geometry = new THREE.BufferGeometry();
  for (const [name, array, size] of [['position', positions, 3], ['color', colors, 3], ['alpha', opacity, 1], ['size', sizes, 1]]) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage));
  }
  particles = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'attribute vec3 color; attribute float alpha; attribute float size; varying vec3 tint; varying float fade; void main(){ tint=color; fade=alpha; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=clamp(size*400./max(1.,-p.z),1.,64.); }',
    fragmentShader: `varying vec3 tint; varying float fade;
      void main(){float a=1.-smoothstep(0.1,0.5,length(gl_PointCoord-0.5)); gl_FragColor=vec4(tint,a*fade);
      #include <colorspace_fragment>
      }`,
  }));
  particles.frustumCulled = false;
  rig.add(light, flame, wave, particles); game.scene?.add(rig);
  game.events.on('forge:stage', onStage);
}

export function update(dt) {
  if (!stage) return;
  age += dt; clock += dt;
  if (stage === 'drawing' && age >= nextHammer) {
    nextHammer = age + HAMMER_INTERVAL;
    emit(14, false, 1.5);
    game.audio?.playForgeHammer?.(element);
  } else if (stage === 'reading' && age >= nextSpark) {
    nextSpark = age + 0.12; emit(3);
  }
  const dying = stage === 'done' || stage === 'failed';
  const fade = dying ? Math.max(0, 1 - age / 1.2) : 1;
  light.intensity = stage === 'failed' ? 0 : (stage === 'done' ? 32 : 12 + Math.sin(clock * 13) * 2) * fade;
  flame.scale.set(1, 1.15 + Math.sin(clock * 10) * 0.15, 0.5);
  flame.material.opacity = (stage === 'done' ? 0.95 : 0.8) * fade;
  if (wave.visible) { wave.scale.setScalar(0.5 + age * 5); wave.material.opacity = fade; }
  for (let i = 0; i < LIMIT; i += 1) {
    if (life[i] <= 0) continue;
    life[i] -= dt;
    const p = i * 3;
    velocity[p + 1] -= smoke[i] ? 0 : dt * 3.5;
    positions[p] += velocity[p] * dt; positions[p + 1] += velocity[p + 1] * dt; positions[p + 2] += velocity[p + 2] * dt;
    opacity[i] = Math.max(0, life[i] / maxLife[i]) * (smoke[i] ? 0.65 : 1);
    if (smoke[i]) sizes[i] += dt * 0.7;
  }
  for (const key in particles.geometry.attributes) particles.geometry.attributes[key].needsUpdate = true;
  if (dying && age >= 1.2) { stage = ''; banner.hidden = true; rig.visible = false; light.intensity = 0; life.fill(0); }
}
