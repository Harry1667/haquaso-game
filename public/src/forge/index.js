// 丙：鍛造與武器。這個檔案是「起始版本」：先給四把測試武器，鍛造面板還沒接上 AI。
// 對外的介面（game.inventory、武器物件、事件）定義在 docs/CONTRACT.md。
import * as THREE from 'three';
import { DEFAULT_DURABILITY, MAX_WEAPONS, STYLE_ICON, STYLE_LABEL } from '../core/rules.js';

// 開發用的測試武器：四種攻擊方式各一把，讓甲、乙不用金鑰也能測。
const DEV_WEAPONS = [
  { name: '酸雷爆擊錘', kind: '戰錘', element: '雷', attackStyle: 'smash', attack: 6, skillName: '檸檬落雷', imageUrl: '/assets/weapons/dev-hammer.png' },
  { name: '暴雨傘劍', kind: '長劍', element: '水', attackStyle: 'slash', attack: 6, skillName: '驟雨連斬', imageUrl: '/assets/weapons/dev-sword.png' },
  { name: '轉運金鏢', kind: '手裡劍', element: '鋼', attackStyle: 'shoot', attack: 5, skillName: '財神旋風', imageUrl: '/assets/weapons/dev-shuriken.png' },
  { name: '星願筆杖', kind: '法杖', element: '魔法', attackStyle: 'magic', attack: 6, skillName: '許願流星', imageUrl: '/assets/weapons/dev-staff.png' },
];

// 身上沒有武器時用拳頭：打不壞，但很弱
const FIST = { id: 'fist', name: '拳頭', kind: '拳頭', element: '無', attackStyle: 'smash', attack: 1, durability: Infinity, maxDurability: Infinity, skillName: '', imageUrl: '', object3D: null };

let game;
let bar;
let panel;
let nextId = 1;
const holder = new THREE.Group(); // 掛在主角手上，裡面放目前武器的模型
const loader = new THREE.TextureLoader();

export async function init(g) {
  game = g;
  game.inventory = createInventory();
  if (game.player) game.player.handSlot.add(holder);
  buildHud();
  game.events.on('player:attack', ({ weapon }) => game.inventory.use(weapon));
  for (const data of DEV_WEAPONS) game.inventory.add(makeWeapon(data));
  game.inventory.select(0);
}

export function update() {
  const { input } = game;
  // 鍛造面板開著的時候遊戲是暫停的，這裡仍然會被呼叫
  if (input.pressed('KeyF')) toggleForge();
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
    object3D: null,
  };
  nextId += 1;
  weapon.object3D = buildWeaponObject(weapon);
  return weapon;
}

// 起始版本：把武器圖貼在一片立著的平面上（握柄在下）。之後丙會換成加厚的立牌或立體模型。
function buildWeaponObject(weapon) {
  const tex = loader.load(weapon.imageUrl, undefined, undefined, () => console.error(`武器圖載入失敗：${weapon.imageUrl}`));
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 1.4),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide }),
  );
  mesh.position.y = 0.45; // 握柄在圖的下方，往上移讓握柄落在手的位置
  mesh.rotation.y = Math.PI / 2; // 側面朝前，揮起來才看得到整把
  const group = new THREE.Group();
  group.add(mesh);
  return group;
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
function buildHud() {
  const root = document.getElementById('hud-forge');
  bar = document.createElement('div');
  bar.className = 'f-bar';
  root.appendChild(bar);

  panel = document.createElement('div');
  panel.className = 'f-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="f-box">
      <h2>鍛造台（開發中）</h2>
      <p>這裡之後會放「用鏡頭拍」和「在螢幕上畫」。現在可以先補測試武器。</p>
      <p><a href="/forge-demo.html" target="_blank" rel="noopener">打開舊的鍛造測試頁</a>（需要金鑰）</p>
      <button type="button" data-act="refill">補一組測試武器</button>
      <button type="button" data-act="close">關閉（F）</button>
    </div>`;
  panel.addEventListener('click', (e) => {
    const act = e.target.dataset.act;
    if (act === 'close') toggleForge();
    if (act === 'refill') {
      for (const data of DEV_WEAPONS) game.inventory.add(makeWeapon(data));
      toggleForge();
    }
  });
  root.appendChild(panel);
}

function renderBar() {
  const inv = game.inventory;
  bar.innerHTML = '';
  for (let i = 0; i < MAX_WEAPONS; i += 1) {
    const w = inv.weapons[i];
    const slot = document.createElement('div');
    slot.className = `f-slot${w && i === inv.index ? ' f-on' : ''}`;
    if (w) {
      slot.innerHTML = `<img alt=""><div class="f-style"></div><div class="f-dur"><div></div></div>`;
      slot.querySelector('img').src = w.imageUrl;
      slot.querySelector('.f-style').textContent = `${STYLE_ICON[w.attackStyle]} ${w.attack}`;
      slot.querySelector('.f-dur > div').style.width = `${(w.durability / w.maxDurability) * 100}%`;
      slot.title = `${w.name}（${STYLE_LABEL[w.attackStyle]}，攻擊 ${w.attack}）`;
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
}

function toggleForge() {
  panel.hidden = !panel.hidden;
  game.paused = !panel.hidden;
  game.events.emit(panel.hidden ? 'forge:close' : 'forge:open', {});
}
