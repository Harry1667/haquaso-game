// 鍛造儀式：取代原本蓋在畫面上的結果面板。
// 流程：獻祭（照片變成發光卡片浮在熔爐上，碎成光點被吸進爐口，地上符文一圈圈亮起，一直循環到結果回來）
//   → 現身（光柱、衝擊波、武器從爐口升起、旋轉飄浮，大字武器名）
//   → 取得（按鍵、點畫面或 3 秒後：武器飛向主角的手，主角舉起武器，鏡頭回到平常位置）。
// 只聽 forge:stage / forge:close；鏡頭用 game.customRender 暫時改用自己的相機，不動 camera.js。
// 每次儀式的 3D 物件都在開始時建立、結束時從場景移除並釋放。
import * as THREE from 'three';
import { STYLE_LABEL } from '../core/rules.js';

const LIMIT = 420; // 粒子上限（全部在一個 Points 裡）
const HAMMER_INTERVAL = 0.72;
const AUTO_TAKE = 3; // 現身後幾秒自動收下
const TAKE_TIME = 1.6; // 收下的動作總長
const SAYINGS = ['讓我看看這是什麼……', '嗯——有意思！', '這裡面藏著一把好武器。',
  '先添一把火，靈感就快來了！', '別小看日常的小東西。', '聽！它好像有話要說。'];
const PALETTE = [
  [/雷|電|thunder|lightning|electric/i, 0xffdc48], [/火|炎|焰|熱|爆|fire|flame/i, 0xff692f],
  [/冰|雪|霜|凍|ice|frost/i, 0x9feaff], [/水|海|潮|water/i, 0x389cff],
  [/風|氣|wind|air/i, 0xa1ffd7], [/草|木|花|葉|植|藤|grass|plant|wood/i, 0x67d951],
  [/毒|酸|蝕/i, 0xb6f23c], [/光|聖|愛/i, 0xfff3a8],
  [/鋼|鐵|金屬|銀|steel|metal|iron/i, 0xd9e5f5], [/魔|暗|影|咒|星|magic|dark/i, 0xc18aff],
];
// 熔爐上的幾個位置（熔爐的局部座標，正面朝 +z）
const MOUTH = new THREE.Vector3(0, 0.85, 0.7);
const CARD_AT = new THREE.Vector3(0, 2.55, 1.05);
const SHOW_AT = new THREE.Vector3(0, 2.35, 1.25);
const CAM_OFFSET = new THREE.Vector3(1.4, 2.0, 4.8);
const CAM_LOOK = new THREE.Vector3(0, 1.75, 0.6);

let game, hud, statusLine, titleBox, nameEl, statEl, subEl, hintEl, againBtn, flashEl;
// 一次儀式的全部狀態；沒有儀式時是 null
let run = null;
const color = new THREE.Color();
const FIRE = new THREE.Color(); // 等待時爐火的顏色（跟現身用的 color 分開，免得互相蓋掉）
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

const elementColor = (element) => PALETTE.find(([re]) => re.test(String(element || '')))?.[1] ?? 0xffe2a0;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------- 程式畫的貼圖 ----------
function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 符文環：同心圓加上一圈自己設計的刻痕記號（只用直線和弧組成，不是任何現成文字）
function runeTexture(seed) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return canvasTexture(512, (g, n) => {
    const c = n / 2;
    g.strokeStyle = '#fff';
    g.lineCap = 'round';
    g.lineWidth = 6;
    g.beginPath(); g.arc(c, c, c - 10, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3;
    g.beginPath(); g.arc(c, c, c - 70, 0, Math.PI * 2); g.stroke();
    const count = 18;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      g.save();
      g.translate(c + Math.cos(a) * (c - 40), c + Math.sin(a) * (c - 40));
      g.rotate(a + Math.PI / 2);
      g.lineWidth = 4;
      g.beginPath();
      for (let k = 0; k < 3; k += 1) {
        const x1 = (rnd() - 0.5) * 30, y1 = (rnd() - 0.5) * 30;
        g.moveTo(x1, y1);
        if (rnd() < 0.4) g.arc(x1, y1, 6 + rnd() * 6, 0, Math.PI * (1 + rnd()));
        else g.lineTo((rnd() - 0.5) * 30, (rnd() - 0.5) * 30);
      }
      g.stroke();
      g.restore();
    }
  });
}
const glowTexture = () => canvasTexture(128, (g, n) => {
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
});

const additive = (opts = {}) => new THREE.MeshBasicMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide, ...opts,
});

// ---------- 粒子（一個 Points） ----------
function makeParticles() {
  const p = {
    pos: new Float32Array(LIMIT * 3), col: new Float32Array(LIMIT * 3), alpha: new Float32Array(LIMIT),
    size: new Float32Array(LIMIT), life: new Float32Array(LIMIT), max: new Float32Array(LIMIT),
    vel: new Float32Array(LIMIT * 3), homing: new Uint8Array(LIMIT), cursor: 0,
  };
  const geometry = new THREE.BufferGeometry();
  for (const [name, array, n] of [['position', p.pos, 3], ['color', p.col, 3], ['alpha', p.alpha, 1], ['size', p.size, 1]]) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage));
  }
  p.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute vec3 color; attribute float alpha; attribute float size; varying vec3 tint; varying float fade; void main(){ tint=color; fade=alpha; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=clamp(size*500./max(1.,-p.z),1.,48.); }',
    fragmentShader: `varying vec3 tint; varying float fade;
      void main(){float a=1.-smoothstep(0.05,0.5,length(gl_PointCoord-0.5)); gl_FragColor=vec4(tint,a*fade);
      #include <colorspace_fragment>
      }`,
  }));
  p.points.frustumCulled = false;
  return p;
}
// 放一顆粒子：位置、速度、顏色、壽命、大小、是否被爐口吸過去
function spawn(p, x, y, z, vx, vy, vz, r, g, b, life, size, homing = 0) {
  const i = p.cursor;
  p.cursor = (p.cursor + 1) % LIMIT;
  const k = i * 3;
  p.pos[k] = x; p.pos[k + 1] = y; p.pos[k + 2] = z;
  p.vel[k] = vx; p.vel[k + 1] = vy; p.vel[k + 2] = vz;
  p.col[k] = r; p.col[k + 1] = g; p.col[k + 2] = b;
  p.life[i] = p.max[i] = life; p.size[i] = size; p.alpha[i] = 1; p.homing[i] = homing;
}
function sparks(p, count, at, speed, c = color) {
  for (let n = 0; n < count; n += 1) {
    const a = Math.random() * Math.PI * 2;
    const up = 1.5 + Math.random() * 2.5;
    spawn(p, at.x + (Math.random() - 0.5) * 0.5, at.y, at.z + Math.random() * 0.2,
      Math.cos(a) * speed * Math.random(), up * speed, Math.sin(a) * speed * 0.6 + 0.4 * speed,
      Math.min(1, c.r + 0.3), Math.min(1, c.g + 0.2), c.b, 0.5 + Math.random() * 0.8, 0.05 + Math.random() * 0.06);
  }
}
function stepParticles(p, dt) {
  for (let i = 0; i < LIMIT; i += 1) {
    if (p.life[i] <= 0) continue;
    p.life[i] -= dt;
    const k = i * 3;
    if (p.homing[i]) {
      // 被爐口吸進去：速度一直轉向爐口，越近越快，到了就消失
      tmp.set(MOUTH.x - p.pos[k], MOUTH.y - p.pos[k + 1], MOUTH.z - p.pos[k + 2]);
      const d = tmp.length();
      if (d < 0.12) { p.life[i] = 0; p.alpha[i] = 0; continue; }
      tmp.multiplyScalar((9 + 6 / d) / d);
      p.vel[k] += (tmp.x - p.vel[k]) * Math.min(1, dt * 5);
      p.vel[k + 1] += (tmp.y - p.vel[k + 1]) * Math.min(1, dt * 5);
      p.vel[k + 2] += (tmp.z - p.vel[k + 2]) * Math.min(1, dt * 5);
    } else {
      p.vel[k + 1] -= dt * 3.2;
    }
    p.pos[k] += p.vel[k] * dt; p.pos[k + 1] += p.vel[k + 1] * dt; p.pos[k + 2] += p.vel[k + 2] * dt;
    p.alpha[i] = p.life[i] <= 0 ? 0 : Math.min(1, (p.life[i] / p.max[i]) * 1.5);
  }
  for (const key in p.points.geometry.attributes) p.points.geometry.attributes[key].needsUpdate = true;
}

// ---------- 建立／清除一次儀式的 3D 物件 ----------
function nearestForge() {
  const player = game.player?.position;
  let best = null, distance = Infinity;
  for (const f of game.world?.forges || []) {
    if (![f.x, f.y, f.z].every(Number.isFinite)) continue;
    const d = player ? (f.x - player.x) ** 2 + (f.y - player.y) ** 2 + (f.z - player.z) ** 2 : 0;
    if (d < distance) { best = f; distance = d; }
  }
  return best;
}

function buildRig(forge) {
  const rig = new THREE.Group();
  rig.name = 'c-forge-ritual';
  rig.position.set(forge.x, forge.y, forge.z);
  const glow = glowTexture();
  const light = new THREE.PointLight(0xff8a35, 0, 9, 2);
  light.position.copy(MOUTH).add(tmp.set(0, 0.3, 0.6));
  // 爐口的火球（發光的一團）
  const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff8a35, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  fire.position.copy(MOUTH);
  // 地上三圈符文：由內往外輪流亮起
  const runes = [1.7, 2.45, 3.2].map((r, i) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), additive({ map: runeTexture(11 + i * 37), opacity: 0 }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, 0.06 + i * 0.01, 0.6);
    mesh.renderOrder = 2;
    return mesh;
  });
  // 光柱與衝擊波（現身時才出現）
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 14, 24, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { tint: { value: new THREE.Color() }, strength: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 tint; uniform float strength; varying vec2 vUv; void main(){ float a=(1.-vUv.y)*strength*0.6*(0.55+0.45*sin(vUv.x*40.)); gl_FragColor=vec4(tint+vec3(0.15),a); }',
  }));
  beam.position.set(MOUTH.x, 7, MOUTH.z + 0.3);
  beam.visible = false;
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), additive({ opacity: 0 }));
  wave.rotation.x = -Math.PI / 2;
  wave.position.set(0, 0.1, 0.6);
  wave.visible = false;
  // 卡片後面的光暈、武器後面的光暈
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 }));
  halo.scale.setScalar(3.4);
  const particles = makeParticles();
  rig.add(light, fire, ...runes, beam, wave, halo, particles.points);
  return { rig, light, fire, runes, beam, wave, halo, particles, glow };
}

function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u.value?.isTexture) u.value.dispose();
      m.dispose();
    }
  });
}

// 照片 → 帶發光邊框的卡片；同時留著像素，讓碎掉的光點用照片的顏色
async function makeCard(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = 512, h = Math.round(512 * Math.min(1.4, Math.max(0.6, img.height / img.width)));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, h);
  const pixels = g.getImageData(0, 0, w, h).data;
  g.strokeStyle = '#ffe6b0'; g.lineWidth = 14; g.strokeRect(7, 7, w - 14, h - 14);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3 * (h / w)), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  mesh.renderOrder = 3;
  return { mesh, pixels, w, h };
}

async function makeWeaponBoard(url) {
  const map = await new THREE.TextureLoader().loadAsync(url);
  map.colorSpace = THREE.SRGBColorSpace;
  const ratio = (map.image?.height || 1) / (map.image?.width || 1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7 * ratio), new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.04, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  mesh.renderOrder = 4;
  return mesh;
}

function heroPose() {
  let found = null;
  game.player?.object3D?.traverse((o) => { if (!found && o.userData?.heroPose) found = o.userData.heroPose; });
  return found;
}

// ---------- 畫面上的字 ----------
function buildHud() {
  hud = document.createElement('div');
  hud.className = 'c-ritual-hud';
  hud.hidden = true;
  hud.innerHTML = `
    <div class="c-ritual-status" role="status" aria-live="polite"></div>
    <div class="c-ritual-title" hidden><strong class="c-ritual-name"></strong><span class="c-ritual-stat"></span></div>
    <div class="c-ritual-sub" hidden></div>
    <div class="c-ritual-hint" hidden>按任意鍵或點一下畫面收下<i></i></div>
    <button type="button" class="c-ritual-again" hidden>再造一把</button>
    <div class="c-ritual-flash"></div>`;
  document.getElementById('hud-combat').appendChild(hud);
  const $ = (s) => hud.querySelector(s);
  statusLine = $('.c-ritual-status'); titleBox = $('.c-ritual-title'); nameEl = $('.c-ritual-name');
  statEl = $('.c-ritual-stat'); subEl = $('.c-ritual-sub'); hintEl = $('.c-ritual-hint'); againBtn = $('.c-ritual-again');
  flashEl = $('.c-ritual-flash');
  againBtn.addEventListener('click', (e) => { e.stopPropagation(); forgeAgain(); });
  hud.addEventListener('pointerdown', (e) => {
    if (run?.phase === 'reveal' && e.target !== againBtn) { e.preventDefault(); beginTake(false); }
  });
}

// ---------- 階段 ----------
function startRitual() {
  const forge = nearestForge();
  if (!forge || !game.scene) return;
  const parts = buildRig(forge);
  game.scene.add(parts.rig);
  const cam = new THREE.PerspectiveCamera();
  run = {
    ...parts, cam, phase: 'offer', age: 0, total: 0, nextSpark: 0, nextHammer: 0, element: '', info: null, weapon: null,
    card: null, board: null, prevRender: game.customRender, camFrom: new THREE.Vector3(), lookFrom: new THREE.Vector3(),
    camTo: new THREE.Vector3(), lookTo: new THREE.Vector3(), handSlotWasVisible: true, pose: heroPose(),
    heroWasVisible: game.player?.object3D?.visible ?? true, heroHidden: false,
  };
  // 主角站在熔爐正前方會擋住鏡頭：獻祭和現身時先藏起來，收下時再出現
  if (game.player?.object3D) { game.player.object3D.visible = false; run.heroHidden = true; }
  // 鏡頭：從熔爐正面偏右上方看著爐口
  parts.rig.updateMatrixWorld(true);
  run.camTo.copy(CAM_OFFSET).applyMatrix4(parts.rig.matrixWorld);
  run.lookTo.copy(CAM_LOOK).applyMatrix4(parts.rig.matrixWorld);
  syncLens();
  cam.position.copy(run.camTo);
  cam.lookAt(run.lookTo);
  game.customRender = () => game.renderer.render(game.scene, cam);
  document.body.classList.add('c-ritual');
  hud.hidden = false; hud.dataset.phase = 'offer';
  statusLine.textContent = SAYINGS[Math.floor(Math.random() * SAYINGS.length)];
  titleBox.hidden = subEl.hidden = hintEl.hidden = againBtn.hidden = true;
  // 玩家的照片：鍛造台送出前已經放在掃描框裡
  const src = document.querySelector('#hud-forge .f-scanimg')?.src;
  const mine = run;
  if (src) {
    makeCard(src).then((card) => {
      if (run !== mine) { disposeTree(card.mesh); return; }
      run.card = card;
      card.mesh.position.copy(CARD_AT);
      card.mesh.scale.setScalar(0.01);
      run.rig.add(card.mesh);
    }).catch((err) => console.error('鍛造儀式：照片卡片做不出來', err));
  }
}

function syncLens() {
  const src = game.camera;
  run.cam.fov = src.fov; run.cam.aspect = src.aspect; run.cam.near = src.near; run.cam.far = src.far;
  run.cam.updateProjectionMatrix();
}

function reveal(info, weapon) {
  run.phase = 'reveal'; run.age = 0; run.info = info; run.weapon = weapon;
  run.wallStart = performance.now(); // 自動收下用真實時間算：畫面很卡時 dt 被限制，不能讓玩家等好幾倍久
  run.element = String(weapon?.element || info?.element || '');
  color.setHex(elementColor(run.element));
  hud.dataset.phase = 'reveal';
  hud.style.setProperty('--c-ritual-accent', `#${color.getHexString()}`);
  statusLine.textContent = '';
  // 衝擊、光柱、白光
  run.beam.visible = run.wave.visible = true;
  run.beam.material.uniforms.tint.value.copy(color);
  run.wave.material.color.copy(color);
  run.halo.material.color.copy(color);
  flashEl.classList.remove('c-on'); void flashEl.offsetWidth; flashEl.classList.add('c-on');
  sparks(run.particles, 90, MOUTH, 2.4);
  if (run.card) run.card.mesh.visible = false;
  // 大字：名字；下面一行：攻擊力與屬性
  const attack = weapon?.attack ?? info?.attack ?? '?';
  const style = STYLE_LABEL[weapon?.attackStyle || info?.attack_style] || '';
  nameEl.textContent = weapon?.name || info?.weapon_name || '新武器';
  statEl.textContent = weapon?.use && weapon.use !== 'weapon' ? `道具｜${run.element}屬性` : `攻擊 ${attack}｜${run.element}屬性${style ? `｜${style}` : ''}`;
  // 下方窄字幕：原本是什麼、技能、鍛造師的話
  const bits = [];
  if (info?.item) bits.push(`原本是：${info.item}${info.source ? `（${info.source}）` : ''}`);
  if (info?.skill_name) bits.push(`技能「${info.skill_name}」${info.skill_desc ? `：${info.skill_desc}` : ''}`);
  if (info?.reason) bits.push(`鍛造師：「${info.reason}」`);
  subEl.textContent = bits.join('　·　');
  titleBox.hidden = false; subEl.hidden = !bits.length; hintEl.hidden = false; againBtn.hidden = false;
  // 武器板：先用平面圖，載好才升起；載不到就只留光
  const url = weapon?.imageUrl;
  const mine = run;
  if (url) {
    makeWeaponBoard(url).then((board) => {
      if (run !== mine) { disposeTree(board); return; }
      run.board = board;
      board.position.copy(MOUTH);
      board.scale.setScalar(0.2);
      run.rig.add(board);
    }).catch((err) => console.error('鍛造儀式：武器圖載不到', err));
  }
}

// 收下：關掉鍛造台（遊戲恢復），武器飛到手上，主角舉起來，鏡頭滑回平常位置
function beginTake(fromClose) {
  if (!run || run.phase !== 'reveal') return;
  run.phase = 'take'; run.age = 0; run.wallStart = performance.now();
  hud.dataset.phase = 'take';
  titleBox.hidden = subEl.hidden = hintEl.hidden = againBtn.hidden = true;
  run.camFrom.copy(run.cam.position);
  run.lookFrom.copy(run.lookTo);
  run.boardFrom = run.board ? run.board.getWorldPosition(new THREE.Vector3()) : null;
  const slot = game.player?.handSlot;
  if (slot) { run.handSlotWasVisible = slot.visible; slot.visible = false; }
  showHero(run);
  document.body.classList.remove('c-ritual');
  if (!fromClose) document.querySelector('#hud-forge .f-panel [data-act=close]')?.click();
}

// 在現身時按「再造一把」：結束儀式、留在鍛造台的拍照畫面
function forgeAgain() {
  if (!run) return;
  endRitual();
  document.querySelector('#hud-forge .f-panel [data-act=again]')?.click();
}

function showHero(r) {
  if (!r.heroHidden) return;
  r.heroHidden = false;
  if (game.player?.object3D) game.player.object3D.visible = r.heroWasVisible;
}

function endRitual() {
  if (!run) return;
  const r = run;
  run = null;
  game.customRender = r.prevRender ?? null;
  if (r.pose) r.pose.grab = 0;
  const slot = game.player?.handSlot;
  if (slot && r.phase === 'take') slot.visible = r.handSlotWasVisible;
  showHero(r);
  game.scene?.remove(r.rig);
  disposeTree(r.rig);
  document.body.classList.remove('c-ritual');
  hud.hidden = true;
  delete hud.dataset.phase;
}

function onStage({ stage, info, weapon } = {}) {
  if (stage === 'reading') {
    if (run) endRitual();
    startRitual();
    return;
  }
  if (!run) return;
  if (stage === 'drawing') {
    run.element = String(info?.element || '');
    statusLine.textContent = `正在鍛造：〈${info?.weapon_name || '新武器'}〉`;
    hud.dataset.phase = 'forge';
  } else if (stage === 'done') {
    if (run.phase === 'offer') reveal(info, weapon);
  } else if (stage === 'failed') {
    // 失敗：冒一陣灰煙就結束，鍛造台會顯示原因
    sparks(run.particles, 40, MOUTH, 0.8, new THREE.Color(0.25, 0.25, 0.28));
    endRitual();
  }
}

export async function init(g) {
  game = g;
  buildHud();
  game.events.on('forge:stage', onStage);
  // 開發模式：主控台和自動測試可以不呼叫 AI 直接跑一次儀式
  if (new URLSearchParams(location.search).has('dev')) game.forgeRitualDemo = demo;
  // 鍛造台被關掉（F、Esc、按鈕）：等待中就取消儀式（武器回來後照樣進武器欄）；現身中就當作收下
  game.events.on('forge:close', () => {
    if (!run) return;
    if (run.phase === 'reveal') beginTake(true);
    else if (run.phase !== 'take') endRitual();
  });
  // 現身時按任意鍵收下（Esc 交給暫停／關面板）
  addEventListener('keydown', (e) => {
    if (run?.phase !== 'reveal' || e.code === 'Escape' || e.repeat) return;
    e.preventDefault();
    beginTake(false);
  }, true);
}

export function update(dt) {
  if (!run) return;
  const r = run;
  r.age += dt; r.total += dt;
  syncLens();
  const t = r.total;
  const p = r.particles;
  const fireColor = FIRE.setHex(r.element ? elementColor(r.element) : 0xff8a35);
  if (r.phase === 'offer') {
    // 卡片：0–1.2 秒浮出，1.2–2.8 秒碎成光點被吸進爐口；之後爐火持續，符文循環亮
    const card = r.card;
    if (card) {
      const k = card.t = (card.t || 0) + dt;
      card.mesh.lookAt(r.cam.position);
      if (k < 1.2) {
        card.mesh.scale.setScalar(ease(k / 1.2));
        card.mesh.position.y = CARD_AT.y + Math.sin(k * 3) * 0.05;
      } else if (k < 2.8) {
        const d = (k - 1.2) / 1.6;
        card.mesh.scale.setScalar(1 - d * 0.6);
        card.mesh.material.opacity = 1 - d;
        card.mesh.position.lerpVectors(CARD_AT, MOUTH, d * d * 0.5);
        // 從卡片上隨機的地方剝下光點，顏色取照片那一點的像素
        const w = 1.3 * card.mesh.scale.x, h = w * (card.h / card.w);
        for (let n = 0; n < 7; n += 1) {
          const u = Math.random(), v = Math.random();
          const px = (Math.floor(v * (card.h - 1)) * card.w + Math.floor(u * (card.w - 1))) * 4;
          const lift = 0.6;
          spawn(p, card.mesh.position.x + (u - 0.5) * w, card.mesh.position.y + (0.5 - v) * h, card.mesh.position.z,
            (Math.random() - 0.5) * 2, Math.random() * 1.5, Math.random(),
            Math.min(1, card.pixels[px] / 255 + lift * 0.4), Math.min(1, card.pixels[px + 1] / 255 + lift * 0.3), Math.min(1, card.pixels[px + 2] / 255 + lift * 0.1),
            2.5, 0.06 + Math.random() * 0.05, 1);
        }
      } else card.mesh.visible = false;
    }
    if (t >= r.nextSpark) { r.nextSpark = t + 0.09; sparks(p, 2, MOUTH, 0.9, fireColor); }
    if (r.element && t >= r.nextHammer) {
      r.nextHammer = t + HAMMER_INTERVAL;
      sparks(p, 16, MOUTH, 1.6, fireColor);
      game.audio?.playForgeHammer?.(r.element);
    }
    r.light.color.copy(fireColor);
    r.light.intensity = 14 + Math.sin(t * 13) * 3 + Math.min(10, t * 4);
    r.fire.material.color.copy(fireColor);
    r.fire.scale.setScalar(1.2 + Math.sin(t * 9) * 0.15 + Math.min(0.6, t * 0.2));
    // 符文：一圈一圈輪流亮起（2.4 秒一輪），慢慢轉
    r.runes.forEach((m, i) => {
      const phase = (t * 0.42 - i * 0.22) % 1;
      m.material.opacity = 0.18 + 0.7 * Math.max(0, Math.sin(Math.min(1, Math.max(0, phase)) * Math.PI)) * Math.min(1, t);
      m.material.color.copy(fireColor);
      m.rotation.z = t * (i % 2 ? -0.25 : 0.18);
    });
  } else if (r.phase === 'reveal') {
    const a = r.age;
    // 光柱：0.2 秒衝到最亮，0.9 秒內退成淡淡一層，不要蓋住武器
    r.beam.material.uniforms.strength.value = Math.max(0, a < 0.2 ? a / 0.2 : 1 - (a - 0.2) / 0.9) * 0.75 + 0.1;
    r.wave.scale.setScalar(0.5 + a * 7);
    r.wave.material.opacity = Math.max(0, 1 - a / 0.9);
    r.light.color.copy(color); r.light.intensity = 30 * Math.max(0.4, 1 - a);
    r.fire.material.color.copy(color);
    r.runes.forEach((m, i) => { m.material.color.copy(color); m.material.opacity = 0.9 * Math.max(0.35, 1 - a * 0.5); m.rotation.z += dt * (i % 2 ? -0.6 : 0.5); });
    if (r.board) {
      const k = r.board.t = (r.board.t || 0) + dt;
      const rise = ease(Math.min(1, k / 1.1));
      r.board.position.lerpVectors(MOUTH, SHOW_AT, rise);
      r.board.position.y += Math.sin(k * 2.2) * 0.08 * rise;
      r.board.scale.setScalar(0.2 + 0.8 * rise);
      // 面向鏡頭，再左右慢慢轉，看起來在空中旋轉
      r.board.lookAt(r.cam.position);
      r.board.rotateY(Math.sin(k * 1.3) * 0.55);
      r.halo.position.copy(r.board.position).add(tmp.set(0, 0, -0.1));
      r.halo.material.opacity = 0.55 * rise;
      if (Math.random() < 0.5) sparks(p, 1, r.board.position, 0.4, color);
    }
    const wall = (performance.now() - r.wallStart) / 1000;
    hintEl.style.setProperty('--c-left', String(Math.max(0, 1 - wall / AUTO_TAKE)));
    if (wall >= AUTO_TAKE) beginTake(false);
  } else if (r.phase === 'take') {
    const a = r.age;
    // 鏡頭：從熔爐滑回遊戲鏡頭（遊戲鏡頭已經恢復由 camera.js 控制）
    const k = ease(Math.min(1, a / 1.0));
    r.cam.position.lerpVectors(r.camFrom, game.camera.position, k);
    game.camera.getWorldDirection(tmp2).multiplyScalar(10).add(game.camera.position);
    tmp.lerpVectors(r.lookFrom, tmp2, k);
    r.cam.lookAt(tmp);
    if (k >= 1) r.cam.quaternion.copy(game.camera.quaternion);
    // 主角動作：0–0.35 秒伸手、舉到 1.1 秒、1.6 秒放下
    if (r.pose) r.pose.grab = a < 0.35 ? ease(a / 0.35) : a < 1.1 ? 1 : 1 - ease((a - 1.1) / 0.5);
    // 武器飛向手：0.55 秒抵達，到手時迸一下光點，換成手上真正的武器
    const slot = game.player?.handSlot;
    if (r.board && r.board.visible && r.boardFrom && slot) {
      const f = Math.min(1, a / 0.55);
      slot.getWorldPosition(tmp);
      r.rig.worldToLocal(tmp);
      r.rig.worldToLocal(tmp2.copy(r.boardFrom));
      r.board.position.lerpVectors(tmp2, tmp, ease(f));
      r.board.position.y += Math.sin(f * Math.PI) * 0.5;
      r.board.scale.setScalar(1 - 0.7 * f);
      r.board.lookAt(r.cam.position);
      r.halo.position.copy(r.board.position);
      r.halo.material.opacity = 0.5 * (1 - f);
      if (f >= 1) {
        r.board.visible = false;
        slot.visible = r.handSlotWasVisible;
        sparks(p, 50, tmp, 1.2, color);
      }
    } else if (slot && a >= 0.55) slot.visible = r.handSlotWasVisible;
    r.beam.material.uniforms.strength.value = Math.max(0, 0.15 - a * 0.2);
    r.light.intensity = Math.max(0, 12 * (1 - a / TAKE_TIME));
    r.fire.material.opacity = Math.max(0, 1 - a / TAKE_TIME);
    r.runes.forEach((m) => { m.material.opacity = Math.max(0, 0.5 * (1 - a / 0.8)); });
    // 正常是 1.6 秒；畫面很卡時最多等 3 秒真實時間就結束，玩家不會被卡在過場裡
    if (a >= TAKE_TIME || performance.now() - r.wallStart > 3000) { stepParticles(p, dt); endRitual(); return; }
  }
  stepParticles(p, dt);
}

// 測試用：不呼叫 AI，直接用一把現成的武器跑完整段儀式
export function demo(weapon, info = {}) {
  onStage({ stage: 'reading' });
  return {
    drawing: () => onStage({ stage: 'drawing', info: { weapon_name: weapon.name, element: weapon.element, ...info } }),
    done: () => onStage({ stage: 'done', weapon, info: { weapon_name: weapon.name, element: weapon.element, attack: weapon.attack, attack_style: weapon.attackStyle, ...info } }),
    state: () => run && { phase: run.phase, age: run.age },
  };
}
