// 乙：特效。粒子、地面光圈、鏡頭震動、打擊停頓、屬性顏色。
import * as THREE from 'three';

const MAX_PARTICLES = 640;
export const FX_LIMITS = Object.freeze({ particles: MAX_PARTICLES, rings: 24, trails: 12 });

let game;
let points;
let posAttr;
let colAttr;
let next = 0;
// 每顆粒子的狀態（用陣列存，避免每格產生新物件）
const vel = new Float32Array(MAX_PARTICLES * 3);
const base = new Float32Array(MAX_PARTICLES * 3); // 原本的顏色，淡出時乘上剩餘壽命
const life = new Float32Array(MAX_PARTICLES);
const maxLife = new Float32Array(MAX_PARTICLES);
const gravity = new Float32Array(MAX_PARTICLES);
const shapes = new Float32Array(MAX_PARTICLES);
const sizes = new Float32Array(MAX_PARTICLES);
const angles = new Float32Array(MAX_PARTICLES);
const fades = new Float32Array(MAX_PARTICLES);
const rings = []; // { mesh, t, life, from, to }
const trails = [];
let nextRing = 0, nextTrail = 0;
const trailPoint = new THREE.Vector3();
const scratchColor = new THREE.Color();
const TRAIL_OPTIONS = { count: 2, speed: 0.5, up: 0.4, grav: 0, lifeTime: 0.3 };
let spawnDirty = false; // 形狀、大小只在粒子生成或覆寫時改變
let trauma = 0; // 鏡頭震動的強度，會自己慢慢變小
let forgeOpen = false;
let stopTimer = null;

// 形狀編號供同一批次的粒子著色器使用；每種元素各有主色、副色與移動方式。
function profile(key, primary, secondary, shape, match) {
  return Object.freeze({ key, primary: new THREE.Color(primary), secondary: new THREE.Color(secondary), shape, match });
}
export const ELEMENTS = Object.freeze([
  profile('火', 0xff5a1f, 0xffdc69, 1, /火|炎|焰|熱|爆|fire|flame/i),
  profile('水', 0x359aff, 0xc0f5ff, 2, /水|海|潮|water/i),
  profile('雷', 0xffdc3d, 0xf9f1ff, 3, /雷|電|thunder|lightning|electric/i),
  profile('風', 0x93ffd0, 0xe8fff5, 4, /風|氣|wind|air/i),
  profile('草', 0x62d64a, 0xd7f582, 5, /草|木|花|葉|植|grass|plant|wood/i),
  profile('鋼', 0xc8d9ed, 0xffffff, 6, /鋼|鐵|金屬|銀|steel|metal|iron/i),
  profile('冰', 0x8bdfff, 0xe8fbff, 7, /冰|雪|霜|凍|ice|frost/i),
  profile('毒', 0x9be33a, 0x7a3fd0, 8, /毒|poison|toxic/i),
  profile('酸', 0xd6f03a, 0xfaffb0, 2, /酸|蝕|acid/i),
  profile('暗', 0x6a3fc4, 0x1d1238, 8, /暗|影|夜|dark|shadow/i),
  profile('光', 0xfff3a8, 0xffffff, 3, /光|閃耀|聖|light|holy/i),
  profile('音', 0xff8fd0, 0xfff0fa, 4, /音|聲|響|sound|sonic/i),
  profile('土', 0xb98a52, 0xe6cfa0, 6, /土|岩|石|沙|砂|earth|rock|sand/i),
  profile('時', 0x4fd8c8, 0xe0fffa, 4, /時間|時空|鐘|錶|time/i),
  profile('黏', 0xff9ec4, 0xfff0c8, 2, /甜|糖|黏|膠|蜜|sweet|sticky/i),
  profile('星', 0x7f8cff, 0xfff6c0, 8, /星|宇宙|隕|銀河|star|cosmic/i),
  profile('幸運', 0xffc928, 0xfff4b8, 6, /幸運|好運|財|錢|幣|luck|fortune/i),
  profile('愛', 0xff6f9c, 0xffd8e6, 8, /愛|療|癒|暖心|love|heal/i),
  profile('輕巧', 0x9fe4ff, 0xffffff, 4, /輕|巧|swift|nimble/i),
  profile('魔法', 0xb879ff, 0xffb7ef, 8, /魔|咒|magic/i),
]);
const GENERIC = profile('通用', 0xffffff, 0xe4eaff, 0, /$^/);
const BARE = profile('無', 0xfff4d6, 0xfff4d6, 0, /$^/);
export function elementProfile(element) {
  const text = String(element || '');
  if (!text || text === '無') return BARE;
  // 精確名稱優先；複合屬性採表中第一個符合的關鍵字。
  return ELEMENTS.find((entry) => entry.key === text) || ELEMENTS.find((entry) => entry.match.test(text)) || GENERIC;
}
export function elementColor(element) { return elementProfile(element).primary; }
export function elementBurst(at, element, options) {
  const entry = elementProfile(element);
  burst(at, entry.primary, options, entry);
}

// 畫一張中間亮、邊緣透明的圓形貼圖（粒子和魔法球共用）
let glowTexture = null;
export function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

export function initFx(g) {
  game = g;
  const geo = new THREE.BufferGeometry();
  posAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3).fill(-1000), 3);
  colAttr = new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setAttribute('shape', new THREE.BufferAttribute(shapes, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('angle', new THREE.BufferAttribute(angles, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('fade', new THREE.BufferAttribute(fades, 1).setUsage(THREE.DynamicDrawUsage));
  points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { pointScale: { value: 400 } },
      vertexShader: `attribute vec3 color; attribute float shape; attribute float size; attribute float angle; attribute float fade;
        uniform float pointScale; varying vec3 tint; varying float kind; varying float turn; varying float alpha;
        void main(){tint=color;kind=shape;turn=angle;alpha=fade;vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;gl_PointSize=clamp(size*pointScale/max(1.,-p.z),1.,72.);}`,
      fragmentShader: `varying vec3 tint; varying float kind; varying float turn; varying float alpha;
        void main(){vec2 q=(gl_PointCoord-.5)*2.;q=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*q;
        float r=length(q);float a=1.-smoothstep(.15,1.,r);
        if(kind>.5&&kind<1.5){a=1.-smoothstep(.25,.7,length(q*vec2(2.,.8)));}
        else if(kind<2.5&&kind>1.5){a=1.-smoothstep(.45,.65,length(vec2(q.x*(1.4+q.y*.5),q.y)));}
        else if(kind<3.5&&kind>2.5){float zig=abs(fract((q.y+1.)*1.5)*2.-1.)*.6-.3;a=(1.-smoothstep(.07,.16,abs(q.x-zig)))*step(abs(q.y),.92);}
        else if(kind<4.5&&kind>3.5){a=(1.-smoothstep(.06,.15,abs(r-.72)))*smoothstep(-.5,.1,q.x);}
        else if(kind<5.5&&kind>4.5){a=1.-smoothstep(.45,.6,abs(q.x)*1.5+q.y*q.y);}
        else if(kind<6.5&&kind>5.5){a=(1.-smoothstep(.06,.16,abs(q.x)))*(1.-smoothstep(.6,.95,abs(q.y)));}
        else if(kind<7.5&&kind>6.5){a=1.-smoothstep(.65,.82,abs(q.x)*1.4+abs(q.y));}
        else if(kind>7.5){float star=.48+.27*cos(5.*atan(q.y,q.x));a=1.-smoothstep(star,star+.09,r);}
        gl_FragColor=vec4(tint,a*alpha);
        #include <colorspace_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 10;
  game.scene.add(points);
  const ringGeometry = new THREE.RingGeometry(0.82, 1, 40);
  for (let i = 0; i < FX_LIMITS.rings; i += 1) {
    const mesh = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    mesh.visible = false; mesh.renderOrder = 11; game.scene.add(mesh);
    rings.push({ mesh, t: 0, life: 0, from: 0, to: 0, opacity: 0 });
  }
  const arcGeometry = new THREE.RingGeometry(0.82, 1, 28, 1, 0, Math.PI * 0.6);
  for (let i = 0; i < FX_LIMITS.trails; i += 1) {
    const mesh = new THREE.Mesh(arcGeometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    mesh.visible = false; mesh.renderOrder = 10; game.scene.add(mesh);
    trails.push({ mesh, origin: new THREE.Vector3(), age: 1, yaw: 0, element: '', next: 0, smash: false });
  }
  game.events.on('player:attack', ({ weapon, origin, facing }) => {
    if (weapon.id === 'fist' || !weapon.element || weapon.element === '無' || !['smash', 'slash'].includes(weapon.attackStyle)) return;
    const trail = trails[nextTrail]; nextTrail = (nextTrail + 1) % trails.length;
    trail.origin.copy(origin); trail.yaw = Math.atan2(facing.x, facing.z); trail.element = weapon.element;
    trail.smash = weapon.attackStyle === 'smash'; trail.age = 0; trail.next = 0;
    trail.mesh.material.color.copy(elementColor(weapon.element)); trail.mesh.visible = true;
  });
  game.events.on('forge:open', () => {
    forgeOpen = true;
  });
  game.events.on('forge:close', () => {
    forgeOpen = false;
  });
}

// 從某一點噴出一團粒子
export function burst(at, color, { count = 18, speed = 4, up = 1.5, spread = 1, grav = 9, lifeTime = 0.55, dir = null } = {}, element = null) {
  const c = color instanceof THREE.Color ? color : scratchColor.set(color);
  for (let n = 0; n < Math.min(count, MAX_PARTICLES); n += 1) {
    spawnDirty = true;
    const i = next;
    next = (next + 1) % MAX_PARTICLES;
    // 隨機方向；有給 dir 的話偏向那個方向（被彈開的火花用）
    let x = Math.random() * 2 - 1;
    let y = Math.random() * 2 - 1;
    let z = Math.random() * 2 - 1;
    const len = Math.hypot(x, y, z) || 1;
    x /= len;
    y /= len;
    z /= len;
    if (dir) {
      x = dir.x + x * spread;
      y = dir.y + y * spread;
      z = dir.z + z * spread;
    }
    const s = speed * (0.4 + Math.random() * 0.8);
    vel[i * 3] = x * s;
    vel[i * 3 + 1] = y * s + up;
    vel[i * 3 + 2] = z * s;
    posAttr.setXYZ(i, at.x, at.y, at.z);
    // 顏色稍微亂一點，看起來比較自然
    const k = 0.75 + Math.random() * 0.4;
    const tint = element && n % 3 === 0 ? element.secondary : c;
    base[i * 3] = tint.r * k;
    base[i * 3 + 1] = tint.g * k;
    base[i * 3 + 2] = tint.b * k;
    maxLife[i] = lifeTime * (0.6 + Math.random() * 0.8);
    life[i] = maxLife[i];
    gravity[i] = grav;
    shapes[i] = element?.shape || 0;
    sizes[i] = shapes[i] === 3 || shapes[i] === 4 ? 0.75 : shapes[i] ? 0.38 : 0.28;
    angles[i] = Math.random() * Math.PI * 2;
    fades[i] = 1;
    if (shapes[i] === 1) { vel[i * 3] *= 0.35; vel[i * 3 + 2] *= 0.35; vel[i * 3 + 1] = Math.abs(y * s) * 0.4 + 1.5; gravity[i] = -0.7; angles[i] = 0; }
    if (shapes[i] === 4 || shapes[i] === 5 || shapes[i] === 8) gravity[i] *= 0.12;
  }
}

// 地上或空中一圈往外擴散的光環
export function ring(at, color, { from = 0.3, to = 2.2, lifeTime = 0.35, flat = true, opacity = 0.9 } = {}) {
  const r = rings[nextRing]; nextRing = (nextRing + 1) % rings.length;
  const mesh = r.mesh;
  mesh.visible = true; mesh.material.color.set(color); mesh.material.opacity = opacity;
  mesh.rotation.set(0, 0, 0);
  mesh.position.copy(at);
  if (flat) mesh.rotation.x = -Math.PI / 2;
  else mesh.lookAt(game.camera.position);
  mesh.scale.setScalar(from);
  mesh.renderOrder = 11;
  r.t = 0; r.life = lifeTime; r.from = from; r.to = to; r.opacity = opacity;
}

// 鏡頭震動。amount 大約 0.2（輕）到 0.6（重）
export function shake(amount) {
  trauma = Math.min(1, Math.max(trauma, amount));
}

// 打擊停頓：讓整個遊戲停一下下。用 game.paused（鍛造台開著時不動它）。
// 已經在停頓中又叫一次（例如打中弱點同時打死），就延長到比較晚結束的那個。
let stopUntil = 0;
export function hitstop(seconds) {
  if (forgeOpen) return;
  const now = performance.now();
  const stoppedByUs = stopUntil > now;
  if (game.paused && !stoppedByUs) return; // 別人暫停的（例如鍛造台），不要碰
  const until = Math.max(stopUntil, now + seconds * 1000);
  if (until === stopUntil) return;
  stopUntil = until;
  game.paused = true;
  clearTimeout(stopTimer);
  stopTimer = setTimeout(() => {
    stopUntil = 0;
    // 停頓期間如果玩家打開了鍛造台，就不要幫它解除暫停
    if (!forgeOpen) game.paused = false;
  }, until - now);
}

export function updateFx(dt) {
  points.material.uniforms.pointScale.value = (typeof innerHeight === 'number' ? innerHeight : 800) * Math.min(game.renderer?.getPixelRatio?.() || 1, 2) * 0.5;
  // 每條揮擊重複使用原點、弧形與噴點；固定時間間隔，不依幀數增加粒子。
  for (const trail of trails) {
    if (trail.age >= 0.24) continue;
    trail.age += dt;
    const t = Math.min(1, trail.age / 0.24), yaw = trail.yaw + (t - 0.5) * 2.4;
    trail.mesh.position.copy(trail.origin); trail.mesh.position.y += 1;
    trail.mesh.rotation.set(-Math.PI / 2, 0, yaw - Math.PI * 0.8);
    trail.mesh.scale.setScalar(2.2); trail.mesh.material.opacity = (1 - t) * 0.65;
    trailPoint.set(trail.origin.x + Math.sin(yaw) * 2, trail.origin.y + (trail.smash ? 1.9 - t * 1.6 : 1), trail.origin.z + Math.cos(yaw) * 2);
    if (trail.age >= trail.next) { trail.next = trail.age + 0.025; elementBurst(trailPoint, trail.element, TRAIL_OPTIONS); }
    if (t >= 1) trail.mesh.visible = false;
  }
  // 閒置時不重傳粒子資料；到期那一格仍須傳送透明與藏起的位置。
  let particlesChanged = spawnDirty;
  let anglesChanged = spawnDirty;
  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    if (life[i] <= 0) continue;
    particlesChanged = true;
    life[i] -= dt;
    if (life[i] <= 0) {
      posAttr.setXYZ(i, 0, -1000, 0);
      colAttr.setXYZ(i, 0, 0, 0);
      fades[i] = 0;
      continue;
    }
    vel[i * 3 + 1] -= gravity[i] * dt;
    if (shapes[i] === 4 || shapes[i] === 5) {
      const x = vel[i * 3], z = vel[i * 3 + 2];
      vel[i * 3] -= z * dt * 2; vel[i * 3 + 2] += x * dt * 2;
    }
    if (shapes[i] > 1 && dt !== 0) {
      angles[i] += dt * (shapes[i] === 3 ? 12 : 2.5);
      anglesChanged = true;
    }
    // 一點空氣阻力
    const drag = 1 - Math.min(1, 2.2 * dt);
    vel[i * 3] *= drag;
    vel[i * 3 + 2] *= drag;
    const x = posAttr.getX(i) + vel[i * 3] * dt;
    const z = posAttr.getZ(i) + vel[i * 3 + 2] * dt;
    let y = posAttr.getY(i) + vel[i * 3 + 1] * dt;
    const ground = game.world.groundHeight(x, z);
    if (Number.isFinite(ground) && y < ground + 0.03) {
      // 碰到所在平台或石階的地面彈一下；懸崖外繼續掉落
      y = ground + 0.03;
      vel[i * 3 + 1] *= -0.35;
    }
    posAttr.setXYZ(i, x, y, z);
    const k = life[i] / maxLife[i];
    fades[i] = k;
    colAttr.setXYZ(i, base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k);
  }
  if (particlesChanged) {
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    points.geometry.attributes.fade.needsUpdate = true;
  }
  if (spawnDirty) {
    points.geometry.attributes.shape.needsUpdate = true;
    points.geometry.attributes.size.needsUpdate = true;
  }
  if (anglesChanged) points.geometry.attributes.angle.needsUpdate = true;
  spawnDirty = false;

  // 光環
  for (let i = rings.length - 1; i >= 0; i -= 1) {
    const r = rings[i];
    if (!r.mesh.visible) continue;
    r.t += dt;
    const k = Math.min(1, r.t / r.life);
    r.mesh.scale.setScalar(r.from + (r.to - r.from) * (1 - (1 - k) * (1 - k)));
    r.mesh.material.opacity = r.opacity * (1 - k);
    if (k >= 1) {
      r.mesh.visible = false;
    }
  }

  // 鏡頭震動：甲每一格都會重新設定鏡頭位置，所以這裡直接加上偏移就好，不會累積
  if (trauma > 0) {
    const s = trauma * trauma * 0.35;
    game.camera.position.x += (Math.random() * 2 - 1) * s;
    game.camera.position.y += (Math.random() * 2 - 1) * s;
    game.camera.position.z += (Math.random() * 2 - 1) * s;
    trauma = Math.max(0, trauma - dt * 2.2);
  }
}
