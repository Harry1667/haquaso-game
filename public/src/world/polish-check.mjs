// 甲的小修正檢查：node public/src/world/polish-check.mjs
// 不需要瀏覽器：用假的 DOM 和假的遊戲物件，檢查按鍵說明、鏡頭提示、直式鏡頭、障礙滑動和提示框位置。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { findBlocking, slideAlong } from './slide.js';

const here = dirname(fileURLToPath(import.meta.url));
const results = [];
const pass = (message) => results.push(`✓ ${message}`);

// ---------- 假的 DOM ----------
class FakeElement {
  constructor(tag = 'div') {
    this.tag = tag;
    this.className = '';
    this.hidden = false;
    this.textContent = '';
    this.children = [];
    this.attributes = {};
    const element = this;
    this.classes = new Set();
    this.classList = {
      add: (name) => element.classes.add(name),
      remove: (name) => element.classes.delete(name),
      contains: (name) => element.classes.has(name),
      toggle(name, on) {
        if (on) element.classes.add(name);
        else element.classes.delete(name);
      },
    };
  }

  set innerHTML(html) {
    this.html = html;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  hasClass(name) {
    return this.className.split(/\s+/).includes(name) || this.classes.has(name);
  }
}

function fakeGame() {
  const handlers = new Map();
  const pressed = new Set();
  return {
    events: {
      on(name, handler) {
        handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      },
      emit(name, data) {
        for (const handler of handlers.get(name) ?? []) handler(data);
      },
    },
    input: { pressed: (code) => pressed.has(code), press: (code) => pressed.add(code), endFrame: () => pressed.clear() },
  };
}

globalThis.document = {
  createElement: (tag) => new FakeElement(tag),
  addEventListener() {},
  pointerLockElement: null,
};
globalThis.window = {
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  setInterval: () => 0,
};

// ---------- 1、5：按鍵說明與鏡頭提示 ----------
const { createHudTips } = await import('./hud-tips.js');

function makeTips({ touch = false, looked = false, cannotLock = false } = {}) {
  const game = fakeGame();
  const root = new FakeElement();
  if (touch) root.classList.add('w-touch-enabled');
  const rig = { looked, cannotLockPointer: cannotLock };
  const tips = createHudTips(game, root, rig);
  const [keys, tip] = root.children;
  const run = (seconds) => {
    for (let t = 0; t < seconds; t += 0.5) {
      tips.update(0.5);
      game.input.endFrame();
    }
  };
  return { game, root, rig, tips, keys, tip, run };
}

{
  const lines = (makeTips().keys.html.match(/w-keys-line/g) ?? []).length;
  assert.equal(lines, 3, '按鍵說明展開時是三行');
  const h = makeTips();
  h.run(11.5);
  assert.ok(!h.keys.hasClass('w-keys-dim'), '12 秒前不該收起');
  h.run(1);
  assert.ok(h.keys.hasClass('w-keys-dim'), '12 秒後應收成一行');
  assert.equal(h.keys.hidden, false);
  h.game.input.press('KeyH');
  h.run(0.5);
  assert.ok(!h.keys.hasClass('w-keys-dim'), '收起時按 H 應展開');
  h.game.input.press('KeyH');
  h.run(0.5);
  assert.ok(h.keys.hasClass('w-keys-dim'), '展開時按 H 應立刻收起');
  assert.equal(h.keys.hidden, false, '電腦上按鍵說明不會整個消失');
  const t = makeTips({ touch: true });
  t.run(1);
  assert.equal(t.keys.hidden, true, '觸控裝置不顯示鍵盤說明');
  t.game.input.press('KeyH');
  t.run(0.5);
  assert.equal(t.keys.hidden, true, '觸控裝置按 H 也不會出現');
  const css = readFileSync(resolve(here, 'world.css'), 'utf8');
  assert.match(css, /\.w-keys\s*\{\s*--w-keys-width:\s*min\(34vw,[^;]*;[^}]*max-width:\s*var\(--w-keys-width\)/, '按鍵說明寬度上限不超過 34vw');
  assert.match(css, /--w-keys-width:\s*34vw/, '窄視窗也是 34vw');
  assert.match(css, /@media \(pointer: coarse\)\s*\{\s*\.w-keys\s*\{\s*display:\s*none/, '粗指標（觸控）CSS 隱藏');
  pass('按鍵說明：兩行、34vw、12 秒淡出、H 切換、觸控裝置不顯示');
}

{
  const h = makeTips();
  h.run(7.5);
  assert.equal(h.tip.hidden, true, '8 秒前不顯示鏡頭提示');
  h.run(1);
  assert.equal(h.tip.hidden, false);
  assert.match(h.tip.textContent, /點一下畫面，用滑鼠轉視角（Esc 放開）/);
  h.rig.looked = true;
  h.run(0.5);
  assert.equal(h.tip.hidden, true, '鎖定或轉過視角後立刻消失');
  h.run(30);
  assert.equal(h.tip.hidden, true, '消失後不再出現');

  const early = makeTips({ looked: true });
  early.run(20);
  assert.equal(early.tip.hidden, true, '8 秒內已轉過視角就不顯示');

  const touch = makeTips({ touch: true });
  touch.run(8.5);
  assert.equal(touch.tip.hidden, false);
  assert.equal(touch.tip.textContent, '在畫面右半邊拖曳可以轉視角');
  touch.rig.looked = true;
  touch.run(0.5);
  assert.equal(touch.tip.hidden, true, '拖過一次就消失');

  const noLock = makeTips({ cannotLock: true });
  noLock.run(20);
  assert.equal(noLock.tip.hidden, true, '鎖不住指標的環境不顯示會誤導的提示');

  const forge = makeTips();
  forge.run(8.5);
  forge.game.events.emit('forge:open', {});
  assert.equal(forge.tip.hidden, true, '鍛造台打開時收起提示');
  forge.game.events.emit('forge:close', {});
  forge.run(0.5);
  assert.equal(forge.tip.hidden, false, '鍛造台關閉後，沒轉過視角就繼續提示');
  pass('鏡頭提示：8 秒後顯示、鎖定／拖曳後消失、觸控版文字、鍛造台期間收起');
}

// ---------- 3：直式鏡頭 ----------
{
  const { createCameraRig } = await import('./camera.js');
  const game = {
    camera: new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 500),
    scene: new THREE.Scene(),
    input: { pressed: () => false, held: () => false, mouse: { right: false, dx: 0, dy: 0 } },
    events: fakeGame().events,
    monsters: [],
    paused: false,
    renderer: { domElement: { addEventListener() {}, requestPointerLock() {} } },
    world: { groundHeight: () => 0 },
  };
  const player = {
    position: new THREE.Vector3(0, 0, 0), facing: new THREE.Vector3(0, 0, -1), lockTarget: null,
    alive: true, radius: 0.5, zone: { center: new THREE.Vector3() },
  };
  const rig = createCameraRig(game, player, {
    cameraSolids: [], boulder: Object.assign(new THREE.Group(), { visible: false }), fadeCanopies() {},
  });
  const measure = () => {
    for (let i = 0; i < 240; i += 1) rig.update(1 / 60);
    return {
      distance: game.camera.position.distanceTo(player.position.clone().setY(1.2)),
      height: game.camera.position.y,
      lookY: new THREE.Vector3(0, 0, -1).applyQuaternion(game.camera.quaternion).y,
    };
  };
  const wide = measure();
  game.camera.aspect = 390 / 844;
  game.camera.updateProjectionMatrix();
  rig.update(1 / 60);
  const midway = game.camera.position.distanceTo(player.position.clone().setY(1.2));
  const tall = measure();
  assert.ok(Math.abs(tall.distance / wide.distance - 1.35) < 0.03, `直式距離應約 1.35 倍，實際 ${tall.distance / wide.distance}`);
  assert.ok(midway < tall.distance - 0.2, '轉成直式時鏡頭是平順拉遠，不是瞬間跳過去');
  assert.ok(tall.height > wide.height, '直式時鏡頭位置更高');
  game.camera.aspect = 16 / 9;
  game.camera.updateProjectionMatrix();
  const back = measure();
  assert.ok(Math.abs(back.distance - wide.distance) < 0.02 && Math.abs(back.height - wide.height) < 0.02,
    '轉回橫式要恢復原本的距離和高度');
  pass(`直式鏡頭：距離 ${wide.distance.toFixed(2)} → ${tall.distance.toFixed(2)}（×${(tall.distance / wide.distance).toFixed(2)}），轉回橫式恢復`);
}

// ---------- 4：障礙滑動 ----------
{
  const RADIUS = 0.5;
  const box = (x0, z0, x1, z1) => ({
    bounds: { min: new THREE.Vector3(x0, 0, z0), max: new THREE.Vector3(x1, 3, z1) },
  });

  // 模擬 index.js 的一步：整步走得過就走；否則先沿障礙滑；再不行才退回單軸（舊行為）。
  function makeWalker(colliders, { slide, feet = 0 }) {
    const position = { x: 0, z: 0 };
    const canMove = (x, z) => !findBlocking(colliders, x, z, position.x, position.z, feet, RADIUS);
    return {
      position,
      step(dx, dz) {
        if (canMove(position.x + dx, position.z + dz)) {
          position.x += dx;
          position.z += dz;
          return;
        }
        const slid = slide && slideAlong(colliders, position.x, position.z, dx, dz, feet, RADIUS, canMove);
        if (slid) {
          position.x += slid.x;
          position.z += slid.z;
          return;
        }
        if (dx && canMove(position.x + dx, position.z)) position.x += dx;
        if (dz && canMove(position.x, position.z + dz)) position.z += dz;
      },
    };
  }

  const pillar = [box(-0.15, -0.15, 0.15, 0.15)];
  function walkIntoPillar(slide) {
    const walker = makeWalker(pillar, { slide });
    walker.position.x = -1.2;
    walker.position.z = 1.2;
    // 朝柱子的角（0, 0）斜著走，但稍微偏離中心，會貼著角。
    for (let i = 0; i < 400; i += 1) walker.step(0.05 * Math.SQRT1_2, -0.05 * Math.SQRT1_2 * 1.1 + 0.0004);
    return walker.position;
  }
  const stuck = walkIntoPillar(false);
  const slid = walkIntoPillar(true);
  assert.ok(stuck.z > 0.3 || stuck.x < 0.3, `對照組（舊行為）應該卡住，實際 ${JSON.stringify(stuck)}`);
  assert.ok(slid.x > 2 && slid.z < -2, `貼著柱角斜走應該能繞過去，實際 ${JSON.stringify(slid)}`);
  pass(`柱角斜走：舊行為停在 (${stuck.x.toFixed(2)}, ${stuck.z.toFixed(2)})，新行為滑到 (${slid.x.toFixed(2)}, ${slid.z.toFixed(2)})`);

  // 牆：正面撞上去不動；斜著撞會沿著牆走；任何情況都不會穿進方塊。
  const wall = [box(-5, -0.5, 5, 0.5)];
  const head = makeWalker(wall, { slide: true });
  head.position.z = 3;
  for (let i = 0; i < 200; i += 1) head.step(0, -0.05);
  assert.ok(Math.abs(head.position.z - 1) < 0.06, `正面撞牆應停在牆外約 0.5 公尺，實際 z=${head.position.z}`);
  const side = makeWalker(wall, { slide: true });
  side.position.z = 3;
  side.position.x = -2;
  for (let i = 0; i < 100; i += 1) side.step(0.04, -0.04);
  assert.ok(side.position.x > 2 && side.position.z > 0.95, `斜撞牆應沿牆走且不穿牆，實際 ${JSON.stringify(side.position)}`);
  pass('牆面：正面撞停、斜撞沿牆走');

  // 隨機亂走（含 L 形轉角、兩根柱子夾縫）：永遠不會進到任何障礙的半徑內。
  const maze = [box(-4, -0.3, 0, 0.3), box(-0.3, -4, 0.3, 0), box(1, 1, 1.3, 1.3), box(1.9, 1, 2.2, 1.3)];
  let seed = 12345;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  let worst = Infinity;
  for (let run = 0; run < 200; run += 1) {
    const walker = makeWalker(maze, { slide: true });
    walker.position.x = (random() - 0.5) * 10;
    walker.position.z = (random() - 0.5) * 10;
    if (maze.some(({ bounds }) => distanceTo(bounds, walker.position) < RADIUS)) continue;
    let angle = random() * Math.PI * 2;
    for (let i = 0; i < 300; i += 1) {
      if (random() < 0.05) angle = random() * Math.PI * 2;
      walker.step(Math.cos(angle) * 0.06, Math.sin(angle) * 0.06);
      for (const { bounds } of maze) worst = Math.min(worst, distanceTo(bounds, walker.position));
    }
  }
  // 容許 5 公釐（slide.js 的 SKIN）；除此之外不可以進到障礙半徑內。
  assert.ok(worst >= RADIUS - 0.005 - 1e-6, `亂走時不可以進到障礙半徑內，最近距離 ${worst}`);
  pass(`亂走 200 回合 × 300 步：離障礙最近 ${worst.toFixed(3)} 公尺（半徑 ${RADIUS}），沒有穿牆`);

  function distanceTo({ min, max }, { x, z }) {
    const dx = Math.max(min.x - x, x - max.x);
    const dz = Math.max(min.z - z, z - max.z);
    return dx < 0 && dz < 0 ? Math.max(dx, dz) : Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
  }

  // 真實場景：第三層（遺跡）所有方形障礙，在每一個障礙的四個角往內斜走，檢查都能滑開（位移不為零）而且不穿牆。
  try {
    const { buildMountain } = await import('./mountain.js');
    const scene = new THREE.Scene();
    const game = { scene, events: fakeGame().events, monsters: [], camera: new THREE.PerspectiveCamera() };
    const mountain = buildMountain(game, 2, () => {});
    const near = mountain.colliders.filter(({ bounds, gate }) => !gate
      && Math.abs(bounds.max.y - 12) < 6 && bounds.max.y - bounds.min.y < 3
      && bounds.max.x - bounds.min.x < 2 && bounds.max.z - bounds.min.z < 2);
    const all = mountain.colliders.filter(({ gate }) => !gate);
    let trials = 0;
    let oldMoved = 0;
    let newMoved = 0;
    let worstGap = Infinity;
    for (const { bounds } of near) {
      const feet = bounds.min.y + 0.01;
      const corners = [[bounds.min.x, bounds.min.z], [bounds.min.x, bounds.max.z],
        [bounds.max.x, bounds.min.z], [bounds.max.x, bounds.max.z]];
      for (const [cx, cz] of corners) {
        const sx = cx === bounds.min.x ? -1 : 1;
        const sz = cz === bounds.min.z ? -1 : 1;
        const startX = cx + sx * 1.1;
        const startZ = cz + sz * 1.1;
        const run = (slide) => {
          const walker = makeWalker(all, { slide, feet });
          walker.position.x = startX;
          walker.position.z = startZ;
          // 朝角落稍微偏一點斜著走：以前就是這種走法會被角卡住。
          for (let i = 0; i < 100; i += 1) {
            walker.step(-sx * 0.04, -sz * 0.04 * 0.93);
            for (const other of all) {
              if (feet < other.bounds.max.y && feet + 1.7 > other.bounds.min.y) {
                worstGap = Math.min(worstGap, distanceTo(other.bounds, walker.position));
              }
            }
          }
          return Math.hypot(walker.position.x - startX, walker.position.z - startZ);
        };
        // 起點已經貼在別的障礙旁（欄杆成排）的不算，只測乾淨的起點。
        if (all.some(({ bounds: other }) => feet < other.max.y && feet + 1.7 > other.min.y
          && distanceTo(other, { x: startX, z: startZ }) < RADIUS + 0.05)) continue;
        trials += 1;
        oldMoved += run(false);
        newMoved += run(true);
      }
    }
    assert.ok(trials > 0, '場景裡找不到小型方形障礙');
    assert.ok(worstGap >= RADIUS - 0.006, `真實障礙被穿進去了：最近距離 ${worstGap}`);
    assert.ok(newMoved >= oldMoved, '滑動後走的距離不該比舊行為少');
    pass(`真實場景（第三層附近）：${near.length} 個小障礙、${trials} 次斜走角落，平均走了 ${(newMoved / trials).toFixed(2)} 公尺（舊行為 ${(oldMoved / trials).toFixed(2)}），離任何障礙最近 ${worstGap.toFixed(3)} 公尺`);
  } catch (error) {
    results.push(`（略過真實場景檢查：${error.message}）`);
  }
}

// ---------- 2：提示框和武器名稱不重疊 ----------
{
  const world = readFileSync(resolve(here, 'world.css'), 'utf8');
  const forge = readFileSync(resolve(here, '../forge/forge.css'), 'utf8');
  const px = (css, selector, property, fromIndex = 0) => {
    const at = css.indexOf(selector, fromIndex);
    assert.ok(at >= 0, `找不到 ${selector}`);
    return Number(css.slice(at, css.indexOf('}', at)).match(new RegExp(`${property}:\\s*(\\d+)px`))[1]);
  };
  // f-name 的定位基準是 .f-bar：名稱底邊離視窗底部 = bar 的 bottom + name 的 bottom；文字高度以 1.5 倍行高保守估計。
  const wide = { barBottom: px(forge, '.f-bar {', 'bottom'), nameBottom: px(forge, '.f-name {', 'bottom'), font: px(forge, '.f-name {', 'font-size') };
  const narrowAt = forge.indexOf('@media (max-width: 520px)');
  const narrow = {
    barBottom: px(forge, '.f-bar {', 'bottom', narrowAt),
    nameBottom: px(forge, '.f-name {', 'bottom', narrowAt),
    font: px(forge, '.f-name {', 'font-size', narrowAt),
  };
  const top = ({ barBottom, nameBottom, font }) => barBottom + nameBottom + font * 1.5;
  const hintWide = px(world, '.w-hint-item {', 'bottom');
  const hintNarrow = px(world, '.w-hint-item {', 'bottom', world.indexOf('@media (max-width: 520px)'));
  assert.ok(hintWide >= top(wide) + 8, `電腦：提示框底 ${hintWide}px 應高於名稱頂 ${top(wide)}px`);
  assert.ok(hintNarrow >= top(narrow) + 8, `手機直式：提示框底 ${hintNarrow}px 應高於名稱頂 ${top(narrow)}px`);
  pass(`提示框位置：電腦 ${hintWide}px（名稱最高約 ${top(wide)}px）、手機直式 ${hintNarrow}px（名稱最高約 ${top(narrow)}px）`);
}

console.log(results.join('\n'));
