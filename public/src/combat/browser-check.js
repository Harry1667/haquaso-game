// 在遊戲主控台執行：await (await import('/src/combat/browser-check.js')).runCombatChecks()
// 這是可重跑的真實瀏覽器檢查入口；提交此檔不代表已在瀏覽器執行通過。
// 每一層使用獨立 iframe。停止主迴圈後人工推進 combat，刻意略過定格的實時間等待，
// 不推進 world 的主角操作，因此本檢查不驗證鍵盤輸入、翻滾動畫或山路通關。
const DT = 1 / 60;
const ROSTERS = [
  ['skeleton', 'skeleton'],
  ['flyer', 'flyer', 'skeleton'],
  ['ghost', 'ghost', 'flyer'],
  ['boss'],
];
const HEIGHTS = [0, 6, 12, 20];
const STYLE_NAMES = { smash: '敲擊', slash: '斬擊', shoot: '射擊', magic: '魔法' };
let running = false;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, message, timeout = 20000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await sleep(25);
  }
  throw new Error(message);
}

function errorText(value) {
  return value?.stack || value?.message || String(value);
}

async function withTier(tier, check) {
  const frame = document.createElement('iframe');
  frame.title = `戰鬥第 ${tier} 層自動檢查`;
  // 留在視窗內避免背景 iframe 停止第一格更新；透明且不攔截原本遊戲的點擊。
  frame.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px;border:0;opacity:.001;pointer-events:none;z-index:2147483647';
  const url = `/?dev=1${tier > 1 ? `&tier=${tier}` : ''}`;
  frame.src = url;
  const result = { tier, url, loaded: false, checks: [], errors: [] };
  let loaded = false;
  frame.addEventListener('load', () => { loaded = true; }, { once: true });
  document.body.appendChild(frame);
  let restoreConsole = null;
  try {
    await waitFor(() => loaded, `${url} 文件載入逾時`);
    const win = frame.contentWindow;
    const doc = win.document;
    // 文件載入後立即接管錯誤；更早的啟動失敗另外以 #fatal 檢查。
    win.addEventListener('error', (event) => result.errors.push(event.message || '瀏覽器執行錯誤'));
    win.addEventListener('unhandledrejection', (event) => result.errors.push(errorText(event.reason)));
    const originalError = win.console.error;
    win.console.error = (...args) => {
      result.errors.push(args.map(errorText).join(' '));
      originalError.apply(win.console, args);
    };
    restoreConsole = () => { win.console.error = originalError; };
    const fatal = () => doc.querySelector('#fatal');
    await waitFor(() => win.game || (fatal() && !fatal().hidden), `${url} 遊戲啟動逾時`);
    assert(win.game && fatal()?.hidden, `${url} 啟動失敗：${fatal()?.textContent || '找不到 game'}`);
    const game = win.game;
    await waitFor(() => game.monsters.length || !fatal().hidden, `${url} 未收到開場生怪結果`);
    assert(fatal().hidden, `${url} 首格更新失敗：${fatal().textContent}`);
    game.renderer.setAnimationLoop(null);
    const combat = await win.eval('import("/src/combat/index.js")');
    result.loaded = true;
    let cameraPosition = game.camera.position.clone();
    let cameraQuaternion = game.camera.quaternion.clone();
    const context = {
      game, win, doc, result,
      setCameraBaseline() {
        cameraPosition = game.camera.position.clone();
        cameraQuaternion = game.camera.quaternion.clone();
      },
      tick() {
        game.time += DT;
        // 甲平常每格會重設鏡頭；人工推進也重設，避免鏡頭震動累積漂移。
        game.camera.position.copy(cameraPosition);
        game.camera.quaternion.copy(cameraQuaternion);
        combat.update(DT);
        game.input.endFrame();
      },
      advance(seconds, observe = () => {}) {
        for (let i = 0; i < Math.ceil(seconds / DT); i += 1) {
          this.tick();
          observe();
        }
      },
    };
    await check(context);
    game.renderer.render(game.scene, game.camera);
    await sleep(150);
    assert(fatal().hidden, `${url} 執行中出現錯誤畫面：${fatal().textContent}`);
  } catch (error) {
    result.failedCheck = errorText(error);
  } finally {
    restoreConsole?.();
    const renderer = frame.contentWindow?.game?.renderer;
    renderer?.setAnimationLoop(null);
    renderer?.dispose();
    frame.remove();
  }
  result.passed = result.loaded && !result.failedCheck && result.errors.length === 0;
  return result;
}

async function checkZone(context) {
  const { game, result } = context;
  const { tier } = result;
  const zone = game.world.zones[tier - 1];
  const monsters = [...game.monsters];
  assert(game.player.zone === zone, `tier${tier} 主角不在指定平台`);
  assert(monsters.map((m) => m.type).sort().join() === [...ROSTERS[tier - 1]].sort().join(), `tier${tier} 怪物種類或數量錯誤`);
  for (const m of monsters) {
    assert(m.zone === zone && m.position.y === HEIGHTS[tier - 1], `${m.id} 的 zone 或腳底高度錯誤`);
    assert(zone.spawns.some((s) => Math.hypot(m.home.x - s.x, m.home.z - s.z) < 0.001), `${m.id} 未使用 zone.spawns`);
  }
  // 重複事件不可生出第二批；測試高層起跑時，即使補送前層事件也不生前層怪。
  game.events.emit('zone:entered', { zone });
  for (let i = 0; i < tier - 1; i += 1) game.events.emit('zone:entered', { zone: game.world.zones[i] });
  await sleep(30);
  assert(game.monsters.length === monsters.length && game.monsters.every((m, i) => m === monsters[i]), '進層事件造成重複或前層生怪');
  context.advance(0.5);
  for (const m of monsters) {
    assert(m.position.y === zone.center.y, `${m.id} 更新後未留在本層高度`);
    assert(Math.hypot(m.position.x - zone.center.x, m.position.z - zone.center.z) <= zone.radius + 0.001, `${m.id} 超出本層半徑`);
  }
  result.checks.push('本層配置、出生點、高度、活動半徑、重複事件與跳層起跑');
  result.monsters = monsters.map((m) => ({ type: m.type, zone: m.zone.id, y: m.position.y }));
}

function checkOtherZone(context) {
  const { game, result } = context;
  const player = game.player;
  const originalZone = player.zone;
  const originalPosition = player.position.clone();
  const target = game.monsters[0];
  const oldHp = player.hp;
  const monsterHp = target.hp;
  player.zone = game.world.zones.find((zone) => zone !== originalZone);
  player.position.copy(target.position).add({ x: 0, y: 0, z: 1 });
  const facing = target.position.clone().sub(player.position).setY(0).normalize();
  for (const attackStyle of ['smash', 'magic']) {
    game.events.emit('player:attack', {
      weapon: { ...game.inventory.current, id: 'combat-check-other-zone', attackStyle, attack: 10, imageUrl: '', durability: 999 },
      origin: player.position.clone(), facing: facing.clone(),
    });
  }
  context.advance(3);
  assert(target.hp === monsterHp, '主角仍能打到其他層怪物');
  assert(player.hp === oldHp, '怪物仍會傷害已離層的主角');
  assert(game.monsters.every((m) => m.state === 'idle' || m.state === 'return'), '離層後怪物未停止追擊／攻擊');
  player.zone = originalZone;
  player.position.copy(originalPosition);
  result.checks.push('離層停止追擊與攻擊、近戰及遠程跨層隔離');
}

function checkBossAttacks(context, boss) {
  const { game, result } = context;
  game.player.hp = 10000;
  game.player.position.copy(boss.position).add({ x: 0, y: 0, z: 6 });
  const windups = {};
  const seen = new Set();
  let windup = null;
  let sawBombs = false;
  let sawWave = false;
  let jumpHp = null;
  let jumpedWave = false;
  context.advance(18, () => {
    const state = boss.boss;
    if (state.phase === 'windup' && !windup) {
      windup = { attack: state.attack, start: game.time };
      assert(state.telegraphs.length === (state.attack === 'bombs' ? 3 : 1), `${state.attack} 預告數量錯誤`);
      assert(state.telegraphs.every((m) => Math.abs(m.position.y - (boss.position.y + 0.065)) < 0.001), `${state.attack} 預告未貼在山頂`);
    }
    if (state.phase === 'active' && windup) {
      const duration = game.time - windup.start;
      assert(duration >= 0.8, `${windup.attack} 前搖不足 0.8 秒`);
      windups[windup.attack] = Number(duration.toFixed(3));
      seen.add(windup.attack);
      windup = null;
      if (state.attack === 'bombs') sawBombs = state.bombs.length === 3;
      if (state.attack === 'shockwave') {
        sawWave = state.wave.mesh.position.y > boss.position.y;
        game.player.position.y = boss.position.y + 1;
        game.player.grounded = false;
        jumpHp = game.player.hp;
      }
    }
    if (state.wave?.hit && jumpHp !== null) {
      assert(game.player.hp === jumpHp, '跳過震波時仍然扣血');
      jumpedWave = true;
      jumpHp = null;
    }
    if (!state.wave && jumpedWave) {
      game.player.position.y = boss.position.y;
      game.player.grounded = true;
    }
  });
  assert(['slap', 'bombs', 'shockwave'].every((name) => seen.has(name)), '未看到完整三種魔王攻擊');
  assert(boss.boss.history.slice(0, 3).join() === 'slap,bombs,shockwave', '魔王攻擊未依序輪替');
  assert(sawBombs && sawWave && jumpedWave, '熔渣彈、震波或跳躍避傷未通過');
  result.windups = windups;
  result.checks.push('魔王三招輪替、前搖至少 0.8 秒、預告高度、三顆彈體、跳過震波');
}

function makeAttack(context, boss) {
  const { game } = context;
  const hits = [];
  game.events.on('monster:hit', (event) => { if (event.monster === boss) hits.push(event); });
  return (attackStyle, attack, use = 'weapon') => {
    const before = hits.length;
    const hp = boss.hp;
    const weak = boss.weak;
    const weapon = { ...game.inventory.current, id: 'combat-check-weapon', attackStyle, attack, use, imageUrl: '', durability: 999 };
    game.player.position.copy(boss.position).add({ x: 0, y: 0, z: 4.3 });
    game.player.lockTarget = boss;
    game.events.emit('player:attack', {
      weapon, origin: game.player.position.clone(), facing: boss.position.clone().sub(game.player.position).normalize(),
    });
    for (let i = 0; hits.length === before && i < 120; i += 1) context.tick();
    assert(hits.length === before + 1, `${attackStyle} 未恰好命中魔王一次`);
    const hit = hits.at(-1);
    const multiplier = attackStyle === weak ? 2 : 0.5;
    assert(hit.multiplier === multiplier && hit.damage === Math.max(1, Math.round(attack * multiplier)), `${attackStyle} 傷害或倍率錯誤`);
    assert(boss.hp === Math.max(0, hp - hit.damage), `${attackStyle} 實際扣血錯誤`);
    context.tick();
    return hit;
  };
}

async function checkBoss(context) {
  const { game, doc, result } = context;
  const boss = game.monsters[0];
  assert(boss.type === 'boss' && boss.maxHp === 260 && boss.hp === 260 && boss.weak === 'smash', '魔王初始設定錯誤');
  checkBossAttacks(context, boss);
  checkOtherZone(context);
  game.player.hp = 10000;
  game.camera.position.copy(boss.position).add({ x: 10, y: 7, z: 10 });
  game.camera.lookAt(boss.position.clone().add({ x: 0, y: 2, z: 0 }));
  game.camera.updateMatrixWorld();
  context.setCameraBaseline();
  const attack = makeAttack(context, boss);
  for (const style of ['slash', 'shoot', 'magic', 'smash']) attack(style, 4);
  const phases = [];
  for (const [targetHp, weak] of [[195, 'slash'], [130, 'shoot'], [65, 'magic']]) {
    const colors = boss.model.materials.map((m) => m.userData.baseEmissive?.color.getHex()).join();
    while (boss.hp > targetHp) {
      const gap = boss.hp - targetHp;
      if (gap === 1) attack(boss.weak === 'smash' ? 'slash' : 'smash', 2);
      else attack(boss.weak, Math.min(10, Math.floor(gap / 2)));
    }
    assert(boss.hp === targetHp && boss.weak === weak, `血量 ${targetHp} 的弱點未變成 ${weak}`);
    assert(boss.model.materials.map((m) => m.userData.baseEmissive?.color.getHex()).join() !== colors, `血量 ${targetHp} 時裂縫顏色未變`);
    assert(boss.label.weakTag.textContent.includes(STYLE_NAMES[weak]), '魔王名牌未更新弱點');
    assert(doc.querySelector('.c-boss-announcement')?.textContent.includes(STYLE_NAMES[weak]), '缺少換弱點大字提示');
    phases.push({ hp: boss.hp, weak: boss.weak });
  }
  const toolHit = attack('smash', 1, 'glide');
  assert(toolHit.damage === 1, '道具攻擊未遵循 rules.js 最低 1 點傷害');
  // 故意加入已用壞且不在背包中的鍛造紀錄，確認圖鑑讀的是 forged。
  game.inventory.forged.push({
    id: 'combat-check-broken', name: '測試〈神兵〉', item: '舊湯匙', kind: '戰錘', element: '火', use: 'weapon',
    durability: 0, imageUrl: game.inventory.forged[0]?.imageUrl || '',
  });
  let deaths = 0;
  let wins = 0;
  game.events.on('monster:died', ({ monster }) => { if (monster === boss) deaths += 1; });
  game.events.on('game:won', () => { wins += 1; });
  while (boss.alive) attack('magic', Math.min(10, Math.ceil(boss.hp / 2)));
  assert(deaths === 1 && wins === 0 && boss.kill, '魔王死亡應先開始擊殺特效，再發勝利事件');
  context.advance(6);
  assert(boss.gone && wins === 1 && deaths === 1, '魔王消失後未恰好發出一次勝利事件');
  const end = doc.querySelector('#hud-combat .c-won');
  assert(end?.querySelector('h1').textContent === '你的神兵圖鑑', '未出現神兵圖鑑');
  const cards = [...end.querySelectorAll('.c-forged-card')];
  assert(cards.length === game.inventory.forged.length, '圖鑑未收錄全部鍛造紀錄');
  const uses = { weapon: '武器', glide: '滑翔道具', bounce: '彈跳道具' };
  cards.forEach((card, i) => {
    const weapon = game.inventory.forged[i];
    assert(card.querySelector('h2').textContent === weapon.name, '圖鑑名稱未正確顯示');
    assert(card.textContent.includes(weapon.kind) && card.textContent.includes(weapon.element), '圖鑑種類或屬性缺漏');
    assert(card.textContent.includes(uses[weapon.use] || '武器'), '圖鑑用途缺漏');
    assert(card.querySelector('.c-forged-origin').textContent.includes(weapon.item?.trim() ? weapon.item : '未記錄'), '圖鑑原物品或空值處理錯誤');
    if (weapon.imageUrl) assert(card.querySelector('img')?.getAttribute('src') === weapon.imageUrl, '圖鑑圖片網址不符');
  });
  assert(end.querySelector('.c-stats').textContent.includes(`鍛造了 ${cards.length} 樣`)
    && end.querySelector('.c-stats').textContent.includes('打倒 1 隻怪')
    && end.querySelector('.c-stats').textContent.includes('花了'), '圖鑑統計缺漏');
  assert(end.querySelector('button').textContent === '再玩一次', '圖鑑缺少重玩按鈕');
  context.advance(1);
  assert(wins === 1 && doc.querySelectorAll('.c-won').length === 1, '勝利事件或圖鑑重複出現');
  result.phases = phases;
  result.forgedCards = cards.length;
  result.checks.push('260 血量、四種傷害倍率、195／130／65 換弱點與裂縫／名牌／提示、道具傷害');
  result.checks.push('魔王擊殺特效後勝利、一次性事件、完整神兵圖鑑與統計');
}

async function checkLoss(context) {
  const { game, doc, result } = context;
  let lost = 0;
  let won = 0;
  game.events.on('game:lost', () => { lost += 1; });
  game.events.on('game:won', () => { won += 1; });
  game.player.takeDamage(game.player.hp);
  context.advance(2);
  await waitFor(() => doc.querySelector('.c-lost'), '主角死亡後未出現失敗畫面', 4000);
  const end = doc.querySelector('#hud-combat .c-lost');
  assert(!game.player.alive && lost === 1 && won === 0, '失敗事件或主角死亡狀態錯誤');
  assert(end.querySelector('button').textContent === '再試一次' && end.querySelectorAll('.c-row').length === game.monsters.length, '失敗畫面未保留重試與怪物弱點');
  result.checks.push('主角死亡、一次失敗事件、失敗畫面與重試按鈕');
}

export async function runCombatChecks() {
  assert(!running, '戰鬥檢查已在執行，請等待上一輪完成');
  running = true;
  const result = { executedInBrowser: true, manualCombatStepping: true, passed: false, tiers: [] };
  try {
    for (let tier = 1; tier <= 4; tier += 1) {
      console.info(`正在檢查戰鬥第 ${tier} 層…`);
      result.tiers.push(await withTier(tier, async (context) => {
        await checkZone(context);
        if (tier === 4) await checkBoss(context);
        else {
          checkOtherZone(context);
          if (tier === 1) await checkLoss(context);
        }
      }));
    }
    result.passed = result.tiers.length === 4 && result.tiers.every((tier) => tier.passed);
    console.log('戰鬥瀏覽器檢查結果（人工推進 combat，非按鍵端到端測試）', result);
    return result;
  } finally {
    running = false;
  }
}
