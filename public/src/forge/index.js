// 丙：鍛造與武器。武器物件、武器欄、手上的模型在這個檔案；鍛造台的畫面在 panel.js。
// 伺服器有 AI 金鑰時，玩家從空手開始，要自己鍛造；沒有金鑰（隊友的電腦）或網址帶 ?dev=1 時，直接給四把測試武器。
// 對外的介面（game.inventory、武器物件、事件）定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DEFAULT_DURABILITY, MAX_WEAPONS, STYLE_ICON, STYLE_LABEL } from '../core/rules.js';
import { createForgePanel } from './panel.js';

// 開發用的測試武器：四種攻擊方式各一把，讓甲、乙不用金鑰也能測。
const DEV_WEAPONS = [
  { name: '酸雷爆擊錘', kind: '戰錘', element: '雷', attackStyle: 'smash', attack: 6, skillName: '檸檬落雷', imageUrl: '/assets/weapons/dev-hammer.png', modelUrl: '/assets/weapons/dev-hammer.glb' },
  { name: '暴雨傘劍', kind: '長劍', element: '水', attackStyle: 'slash', attack: 6, skillName: '驟雨連斬', imageUrl: '/assets/weapons/dev-sword.png', modelUrl: '/assets/weapons/dev-sword.glb' },
  { name: '轉運金鏢', kind: '手裡劍', element: '鋼', attackStyle: 'shoot', attack: 5, skillName: '財神旋風', imageUrl: '/assets/weapons/dev-shuriken.png', modelUrl: '/assets/weapons/dev-shuriken.glb' },
  { name: '星願筆杖', kind: '法杖', element: '魔法', attackStyle: 'magic', attack: 6, skillName: '許願流星', imageUrl: '/assets/weapons/dev-staff.png', modelUrl: '/assets/weapons/dev-staff.glb' },
];

// 身上沒有武器時用拳頭：打不壞，但很弱
const FIST = { id: 'fist', name: '拳頭', kind: '拳頭', element: '無', attackStyle: 'smash', attack: 1, durability: Infinity, maxDurability: Infinity, skillName: '', imageUrl: '', object3D: null };

let game;
let bar;
let panel;
let toasts;
let startHint;
const TOAST_MS = 4500;
let nextId = 1;
const holder = new THREE.Group(); // 掛在主角手上，裡面放目前武器的模型
const loader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();

// 拿在手上的武器大小。約定：握柄在原點，本體往 +Y 延伸。
const WEAPON_LENGTH = 1.15; // 長形武器（劍、錘、杖）的全長，公尺
const GRIP_RATIO = 0.12; // 手握在離底端多遠的位置（全長的比例）
const COMPACT_SIZE = 0.6; // 不是長形的武器（手裡劍、書、盾）的最大邊長
const LONG_ASPECT = 1.3; // 高度是寬度的幾倍以上才算長形

export async function init(g) {
  game = g;
  game.inventory = createInventory();
  if (game.player) game.player.handSlot.add(holder);
  // 問伺服器有沒有金鑰（不會拿到金鑰內容）
  let status = { forge: false, model3d: false };
  try {
    const res = await fetch('/api/status');
    if (!res.ok) throw new Error(`伺服器回傳 ${res.status}`);
    status = await res.json();
  } catch (err) {
    console.error('查不到伺服器的鍛造狀態，當成沒有金鑰：', err);
  }
  const query = new URLSearchParams(location.search);
  // 網址帶 ?flat=1：只出平面的武器圖，不轉立體（試玩時省錢）
  if (query.has('flat')) status.model3d = false;
  const devMode = query.has('dev') || !status.forge;
  buildHud(status, devMode);
  game.events.on('player:attack', ({ weapon }) => game.inventory.use(weapon));
  game.events.on('weapon:upgraded', renderBar);
  if (devMode) giveDevWeapons();
  refresh();
}

function giveDevWeapons() {
  for (const data of DEV_WEAPONS) {
    if (game.inventory.weapons.length >= MAX_WEAPONS) break;
    game.inventory.add(makeWeapon(data));
  }
}

// 鍛造完成：把 AI 的結果變成武器放進武器欄，並拿在手上。滿了就丟掉最快壞的那一把。
function addForgedWeapon(info, imageUrl) {
  const inv = game.inventory;
  const weapon = makeWeapon({
    name: info.weapon_name, kind: info.weapon_kind, element: info.element, attackStyle: info.attack_style,
    attack: info.attack, skillName: info.skill_name, imageUrl,
  });
  weapon.skillDesc = info.skill_desc;
  weapon.item = info.item; // 原本是什麼東西
  if (inv.weapons.length >= MAX_WEAPONS) {
    const drop = inv.weapons.reduce((a, b) => (b.durability < a.durability ? b : a));
    inv.remove(drop);
    toast(`武器欄滿了，丟掉了快壞的「${drop.name}」`);
  }
  inv.add(weapon);
  inv.select(inv.weapons.indexOf(weapon));
  return weapon;
}

function toast(text) {
  const item = document.createElement('div');
  item.className = 'f-toast';
  item.textContent = text;
  toasts.appendChild(item);
  setTimeout(() => item.remove(), TOAST_MS);
}

export function update() {
  const { input } = game;
  // 鍛造面板開著的時候遊戲是暫停的，這裡仍然會被呼叫
  if (input.pressed('KeyF')) panel.toggle();
  else if (input.pressed('Escape')) panel.close();
  if (game.paused) return;
  for (let i = 0; i < MAX_WEAPONS; i += 1) {
    if (input.pressed(`Digit${i + 1}`)) game.inventory.select(i);
  }
}

// ---------- 武器 ----------
// 把鍛造結果（或測試資料）整理成遊戲裡的武器物件
export function makeWeapon(data) {
  const durability = data.durability ?? DEFAULT_DURABILITY;
  const weapon = {
    id: `w${nextId}`,
    name: data.name,
    kind: data.kind,
    element: data.element,
    attackStyle: data.attackStyle,
    attack: data.attack,
    durability,
    maxDurability: durability,
    skillName: data.skillName || '',
    imageUrl: data.imageUrl,
    modelUrl: data.modelUrl || '',
    is3D: false, // 立體模型載入完成後變成 true
    modelPending: false, // 立體模型正在後端製作中
    object3D: null,
  };
  nextId += 1;
  weapon.object3D = buildWeaponObject(weapon);
  return weapon;
}

// 武器的模型。先放一片貼著武器圖的平面（立刻就有），有立體模型的話載入完成後換上去。
function buildWeaponObject(weapon) {
  const group = new THREE.Group();
  const tex = loader.load(weapon.imageUrl, undefined, undefined, () => console.error(`武器圖載入失敗：${weapon.imageUrl}`));
  tex.colorSpace = THREE.SRGBColorSpace;
  const flat = new THREE.Mesh(
    new THREE.PlaneGeometry(WEAPON_LENGTH, WEAPON_LENGTH),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide }),
  );
  flat.position.y = WEAPON_LENGTH * (0.5 - GRIP_RATIO); // 握柄在圖的下方，往上移讓握柄落在手的位置
  flat.rotation.y = Math.PI / 2; // 側面朝前，揮起來才看得到整把
  group.add(flat);
  group.userData.flat = flat;
  if (weapon.modelUrl) setWeaponModel(weapon, weapon.modelUrl, group);
  return group;
}

// 把武器換成立體模型。url 可以是檔案路徑，也可以是 /api/model3d 回傳的 data URL。
// 鍛造時會先給平面版本讓玩家馬上能用，模型轉好之後再呼叫這個函式升級。
export async function setWeaponModel(weapon, url, group = weapon.object3D) {
  try {
    const gltf = await gltfLoader.loadAsync(url);
    const model = normalizeModel(gltf.scene);
    if (group.userData.flat) group.remove(group.userData.flat);
    group.add(model);
    weapon.modelUrl = url;
    weapon.is3D = true;
    game.events.emit('weapon:upgraded', { weapon });
  } catch (err) {
    // 模型載入失敗時留著平面版本繼續用，但要印出原因
    console.error(`武器「${weapon.name}」的立體模型載入失敗，改用平面版本：`, err);
  }
}

// 把外部來的模型整理成約定的樣子：握柄在原點、本體往 +Y 延伸、大小固定
function normalizeModel(model) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const wrap = new THREE.Group();
  wrap.add(model);
  const isLong = size.y >= Math.max(size.x, size.z) * LONG_ASPECT;
  if (isLong) {
    // 長形武器：握在靠近底端的地方
    model.position.set(-center.x, -(box.min.y + size.y * GRIP_RATIO), -center.z);
    wrap.scale.setScalar(WEAPON_LENGTH / size.y);
  } else {
    // 不是長形的：握在正中央
    model.position.set(-center.x, -center.y, -center.z);
    wrap.scale.setScalar(COMPACT_SIZE / Math.max(size.x, size.y, size.z));
  }
  model.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return wrap;
}

function createInventory() {
  const inv = {
    weapons: [],
    index: 0,
    get current() {
      return inv.weapons[inv.index] || FIST;
    },
    add(weapon) {
      if (inv.weapons.length >= MAX_WEAPONS) return false;
      inv.weapons.push(weapon);
      game.events.emit('weapon:added', { weapon });
      if (inv.weapons.length === 1) inv.select(0);
      else renderBar();
      return true;
    },
    select(i) {
      if (i < 0 || i >= inv.weapons.length) return;
      inv.index = i;
      refresh();
    },
    // 丟掉一把（武器欄滿了要換新的時候用）
    remove(weapon) {
      const at = inv.weapons.indexOf(weapon);
      if (at === -1) return;
      inv.weapons.splice(at, 1);
      if (at < inv.index) inv.index -= 1;
      if (inv.index >= inv.weapons.length) inv.index = Math.max(0, inv.weapons.length - 1);
      refresh();
    },
    // 用一下：扣耐久，用完就壞掉
    use(weapon) {
      if (weapon === FIST) return;
      weapon.durability -= 1;
      if (weapon.durability > 0) {
        renderBar();
        return;
      }
      const at = inv.weapons.indexOf(weapon);
      if (at === -1) return;
      inv.weapons.splice(at, 1);
      if (inv.index >= inv.weapons.length) inv.index = Math.max(0, inv.weapons.length - 1);
      game.events.emit('weapon:broken', { weapon });
      refresh();
    },
  };
  return inv;
}

// 目前的武器換了：更新手上的模型和下方的武器欄
function refresh() {
  const { current } = game.inventory;
  holder.clear();
  if (current.object3D) holder.add(current.object3D);
  renderBar();
  game.events.emit('weapon:changed', { weapon: current });
}

// ---------- 畫面上的資訊 ----------
function buildHud(status, devMode) {
  const root = document.getElementById('hud-forge');
  bar = document.createElement('div');
  bar.className = 'f-bar';
  // 武器欄可以用點的（手機沒有數字鍵）
  bar.addEventListener('click', (e) => {
    const slot = e.target.closest('[data-i]');
    if (slot) game.inventory.select(Number(slot.dataset.i));
    else if (e.target.closest('.f-forgebtn')) panel.toggle();
  });
  root.appendChild(bar);

  startHint = document.createElement('div');
  startHint.className = 'f-starthint';
  startHint.innerHTML = '<span class="f-title">隨手神兵 <small>Handy Arsenal</small></span>赤手空拳打不贏的！<br>' + (matchMedia('(pointer: coarse)').matches ? '點右下角的 <b>🔨</b>' : '按 <b>F</b> 或點 <b>🔨</b>') + '，拍一樣東西或畫一把武器';
  root.appendChild(startHint);

  toasts = document.createElement('div');
  toasts.className = 'f-toasts';
  root.appendChild(toasts);

  panel = createForgePanel({
    root,
    canForge: status.forge,
    canModel3d: status.model3d,
    onWeapon: addForgedWeapon,
    onModel: (weapon, url) => setWeaponModel(weapon, url),
    onPendingChange: renderBar,
    onToggle(open) {
      game.paused = open;
      game.events.emit(open ? 'forge:open' : 'forge:close', {});
      renderBar();
    },
    toast,
    devRefill: devMode ? giveDevWeapons : null,
  });
}

function renderBar() {
  const inv = game.inventory;
  bar.innerHTML = '';
  for (let i = 0; i < MAX_WEAPONS; i += 1) {
    const w = inv.weapons[i];
    const slot = document.createElement('div');
    slot.className = `f-slot${w && i === inv.index ? ' f-on' : ''}`;
    if (w) {
      slot.dataset.i = i;
      slot.innerHTML = `<img alt=""><div class="f-style"></div><div class="f-dur"><div></div></div>`;
      slot.querySelector('img').src = w.imageUrl;
      slot.querySelector('.f-style').textContent = `${STYLE_ICON[w.attackStyle]} ${w.attack}`;
      slot.querySelector('.f-dur > div').style.width = `${(w.durability / w.maxDurability) * 100}%`;
      slot.title = `${w.name}（${STYLE_LABEL[w.attackStyle]}，攻擊 ${w.attack}）`;
      if (w.modelPending) {
        const tag = document.createElement('div');
        tag.className = 'f-pending';
        tag.textContent = '雕刻中';
        slot.appendChild(tag);
      }
    }
    const key = document.createElement('span');
    key.className = 'f-key';
    key.textContent = String(i + 1);
    slot.appendChild(key);
    bar.appendChild(slot);
  }
  const name = document.createElement('div');
  name.className = 'f-name';
  const cur = inv.current;
  name.textContent = `${cur.name}｜${STYLE_LABEL[cur.attackStyle]}｜攻擊 ${cur.attack}`;
  bar.appendChild(name);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'f-forgebtn';
  btn.innerHTML = '🔨<span>鍛造</span>';
  bar.appendChild(btn);
  // 身上沒有武器、鍛造台也沒開的時候，提醒玩家去鍛造
  if (startHint) startHint.hidden = inv.weapons.length > 0 || (panel && panel.isOpen);
}
