// 甲：自動鎖定。怪物進到範圍內就自動鎖定最近的一隻，玩家不用按 Tab。
// 鎖定本身（鏡頭、移動、腳下的圈）沿用 camera.js 與 index.js 原本那一套，這裡只決定「什麼時候設 player.lockTarget」。
// 每一格要在 cameraRig.updateControls 之後呼叫 update()（Tab 由 camera.js 先處理）。

export const AUTO_LOCK_RANGE = 9; // 這個距離內自動鎖定
const AUTO_RELEASE_RANGE = 12; // 自動鎖定的目標跑到這麼遠就解除
const GATE_QUIET_RANGE = 6; // 離還沒過的岩壁、斷崖這麼近就不自動鎖定
const UNBLOCK_RANGE = 10.5; // 手動解除過的怪要離開這麼遠，才會再被自動鎖定

export function createAutoLock(game, player, cameraRig) {
  // 玩家按 Tab 解除時在範圍內的怪：在牠離開範圍或死亡前不再自動鎖回去。
  const blocked = new Set();
  let previous = null;
  let auto = false;

  function distanceTo(monster) {
    return Math.hypot(monster.position.x - player.position.x, monster.position.z - player.position.z);
  }

  function inSameZone(monster) {
    return monster.alive && (monster.zone ? monster.zone === player.zone
      : Math.abs(monster.position.y - player.zone.center.y) < 2);
  }

  // 手上拿的是過關道具（彈跳、滑翔）時不自動鎖定：鎖定會把「往前」變成「朝怪物走」，翻牆、飛越斷崖會走歪。
  function holdingUtility() {
    const use = game.inventory?.current?.use;
    return use === 'bounce' || use === 'glide';
  }

  // 站在還沒過的岩壁、斷崖前面時不自動鎖定：玩家這時要對準機關，鏡頭和方向不能被旁邊的怪拉走。
  // （第一層的裂石不算：守在那裡的怪本來就要先打。）
  function atClosedGate() {
    return game.world.gates.some((gate, index) => index > 0 && !gate.open
      && Math.hypot(gate.position.x - player.position.x, gate.position.z - player.position.z) < GATE_QUIET_RANGE
      && Math.abs(gate.position.y - player.position.y) < 4);
  }

  // 只鎖「已經注意到主角」的怪（乙的 monster.state，只讀）：還在原地發呆或正走回原位的不鎖，
  // 玩家才能從旁邊走過去。沒有 state 欄位的怪（例如測試用的假怪）只看距離。
  function engaged(monster) {
    return monster.state === undefined || (monster.state !== 'idle' && monster.state !== 'return');
  }

  function nearest() {
    let best = null;
    let bestDistance = AUTO_LOCK_RANGE;
    for (const monster of game.monsters ?? []) {
      if (!inSameZone(monster) || blocked.has(monster) || !engaged(monster)) continue;
      const distance = distanceTo(monster);
      if (distance <= bestDistance) {
        best = monster;
        bestDistance = distance;
      }
    }
    return best;
  }

  function update() {
    for (const monster of blocked) {
      if (!inSameZone(monster) || distanceTo(monster) > UNBLOCK_RANGE) blocked.delete(monster);
    }
    const current = player.lockTarget;
    if (game.input.pressed('Tab')) {
      if (previous && !current) {
        // 玩家手動解除：範圍內的怪全部記下來，不跟玩家搶。
        for (const monster of game.monsters ?? []) {
          if (inSameZone(monster) && distanceTo(monster) <= AUTO_LOCK_RANGE) blocked.add(monster);
        }
        blocked.add(previous);
      } else if (current) {
        // 玩家手動鎖定或切換目標：之後照他的意思，不因為距離自動解除。
        auto = false;
        blocked.clear();
      }
      previous = current;
      return;
    }
    if (!current) auto = false;
    if (current && auto && (distanceTo(current) > AUTO_RELEASE_RANGE || holdingUtility())) {
      cameraRig.clearLock();
      auto = false;
    }
    if (!player.lockTarget && player.alive && player.grounded && !game.paused && !holdingUtility() && !atClosedGate()) {
      const target = nearest();
      if (target) {
        player.lockTarget = target;
        auto = true;
        game.events.emit('lock:auto', { monster: target });
      }
    }
    previous = player.lockTarget;
  }

  return {
    update,
    get auto() { return auto; },
    get blocked() { return blocked; },
  };
}
