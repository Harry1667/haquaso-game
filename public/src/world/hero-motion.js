import * as THREE from 'three';

// ───────────── 主角的程序化動作（疊在原本動畫上）─────────────
// 原本的動畫身體很直。這裡在每次動畫更新之後，替脊椎和胸口再疊一層旋轉：
// 跑步時身體前傾、隨步伐扭腰和左右搖擺；滑翔時整個壓低；攻擊時先往後蓄力、
// 出招時往前壓；待機時有呼吸。頭會反向補償，視線不會跟著身體亂晃。
// 旋轉是在「模型空間」算的（+z 是前方、+x 是左手邊），再換成骨頭自己的座標。

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const ATTACK_NAMES = ['attack_smash', 'attack_slash', 'attack_shoot', 'attack_magic', 'attack_bow'];
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function addHeroMotion(model, mixer, actions) {
  const bone = (name) => {
    const found = model.getObjectByName(name);
    if (!found?.isBone) throw new Error(`主角模型缺少骨頭：${name}`);
    return found;
  };
  const spine = bone('spine');
  const chest = bone('chest');
  const head = bone('head');
  // 右上臂（鍛造儀式的「伸手抓住、高舉過頭」用）。舊模型沒有這根骨頭也不要壞
  const upperArm = model.getObjectByName('upperarmr');
  // grab：0 到 1，鍛造過場在收下武器時寫入（model.userData.heroPose.grab），平常是 0
  const state = { lean: 0, twist: 0, roll: 0, time: 0, grab: 0 };
  model.userData.heroPose = state;
  const tmpA = new THREE.Quaternion();
  const tmpB = new THREE.Quaternion();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();

  // 這根骨頭的「父層」在模型空間的旋轉（一路把祖先的旋轉乘起來）
  function parentRotation(target, joint) {
    target.identity();
    for (let node = joint.parent; node && node !== model; node = node.parent) target.premultiply(node.quaternion);
    return target;
  }
  // 在模型空間多轉一個角度：新的局部旋轉 = P⁻¹ · R · P · 原本的局部旋轉
  function twist(joint, lean, yaw, roll) {
    if (!lean && !yaw && !roll) return;
    const parent = parentRotation(tmpA, joint);
    rotation.setFromAxisAngle(AXIS_Y, yaw)
      .multiply(tmpB.setFromAxisAngle(AXIS_X, lean))
      .multiply(tmpB.setFromAxisAngle(AXIS_Z, roll));
    const inverse = tmpB.copy(parent).invert();
    joint.quaternion.premultiply(parent).premultiply(rotation).premultiply(inverse);
    joint.quaternion.normalize();
  }
  void euler;

  const weightOf = (name) => actions.get(name)?.action.getEffectiveWeight() ?? 0;
  const progressOf = (name) => {
    const { action } = actions.get(name);
    return clamp01(action.time / action.getClip().duration);
  };

  // 動畫沒控制到的骨頭不會被重設，疊上去的旋轉會一幀一幀累積、人會一直轉。
  // 所以每次更新前，先把三根骨頭還原成「還沒疊加」的旋轉；有被動畫控制的骨頭會被動畫蓋掉，不受影響。
  const joints = [spine, chest, head, ...(upperArm?.isBone ? [upperArm] : [])];
  const clean = joints.map((joint) => joint.quaternion.clone());
  const update = mixer.update.bind(mixer);
  mixer.update = (dt) => {
    joints.forEach((joint, i) => joint.quaternion.copy(clean[i]));
    update(dt);
    joints.forEach((joint, i) => clean[i].copy(joint.quaternion));
    state.time += dt;
    const run = weightOf('run');
    const glide = Math.min(1, weightOf('glide') + weightOf('fly'));
    const fall = weightOf('fall');
    const idle = weightOf('idle');
    let lean = 0.17 * run + 0.3 * glide + 0.07 * fall;
    let yaw = 0;
    let roll = 0;
    if (run > 0.01) {
      const phase = progressOf('run') * Math.PI * 2;
      yaw += Math.sin(phase) * 0.15 * run;
      roll += Math.cos(phase) * 0.045 * run;
      lean += Math.sin(phase * 2) * 0.02 * run;
    }
    // 攻擊：命中點以前往後蓄力並扭開，命中之後往前壓、扭過去，再慢慢回正
    for (const name of ATTACK_NAMES) {
      const w = weightOf(name);
      if (w < 0.01) continue;
      const hit = actions.get(name).hitFraction ?? 0.5;
      const prog = progressOf(name);
      const t1 = clamp01(prog / hit);
      const t2 = clamp01((prog - hit) / (1 - hit));
      const strike = Math.sin(Math.PI * Math.min(t2 * 2, 1));
      lean += w * (-0.14 * t1 * (1 - t2) + 0.22 * strike * (1 - t2));
      yaw += w * (-0.38 * t1 + 0.62 * Math.min(t2 * 2, 1)) * (1 - t2);
    }
    // 待機的呼吸：胸口慢慢一起一伏
    lean += Math.sin(state.time * 1.7) * 0.012 * idle;
    roll += Math.sin(state.time * 0.9) * 0.008 * idle;
    // 平滑一下，切換動作時不會突然跳
    const k = 1 - Math.exp(-dt * 12);
    state.lean += (lean - state.lean) * k;
    state.twist += (yaw - state.twist) * k;
    state.roll += (roll - state.roll) * k;
    twist(spine, state.lean * 0.4, state.twist * 0.35, state.roll * 0.4);
    twist(chest, state.lean * 0.6, state.twist * 0.65, state.roll * 0.6);
    // 頭反向補償：抬頭看前面，不跟著身體往前栽
    twist(head, -state.lean * 0.55, -state.twist * 0.5, -state.roll * 0.5);
    // 收下武器：右臂往前上方舉過頭、略往外張，胸口微微後仰、抬頭看手。
    // 上臂也在每幀還原的名單裡，所以 grab 回到 0 就完全恢復，不會累積
    const grab = clamp01(state.grab);
    if (grab > 0.001) {
      twist(chest, -0.14 * grab, 0, 0);
      twist(head, -0.22 * grab, 0, 0);
      if (upperArm?.isBone) twist(upperArm, -2.65 * grab, 0, -0.32 * grab);
    }
  };
}
