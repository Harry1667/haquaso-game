// 甲：方形障礙的碰撞與滑動。純數學，不依賴場景，方便單獨檢查。

const BODY_HEIGHT = 1.7;
// 容許 5 公釐的誤差：推出障礙後的位置剛好落在半徑上，浮點誤差不該讓它被當成「又撞進去」。
const SKIN = 0.005;

// (x, z) 到方形障礙（只看水平面）的距離；在裡面時是負的（越負越深）。
export function distanceToBounds(x, z, { min, max }) {
  const dx = Math.max(min.x - x, x - max.x);
  const dz = Math.max(min.z - z, z - max.z);
  if (dx < 0 && dz < 0) return Math.max(dx, dz);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
}

// 方形障礙在 (x, z) 的外側法線，寫進 out（有 x、z 欄位的物件）。
// 在外面時從最近的點指向 (x, z)，所以角落是圓弧；在裡面時取最淺的那一面。
export function boundsNormal(x, z, { min, max }, out) {
  const outX = x - Math.min(Math.max(x, min.x), max.x);
  const outZ = z - Math.min(Math.max(z, min.z), max.z);
  const length = Math.hypot(outX, outZ);
  if (length > 1e-6) {
    out.x = outX / length;
    out.z = outZ / length;
    return out;
  }
  const gaps = [[x - min.x, -1, 0], [max.x - x, 1, 0], [z - min.z, 0, -1], [max.z - z, 0, 1]];
  const [, nx, nz] = gaps.reduce((best, gap) => (gap[0] < best[0] ? gap : best));
  out.x = nx;
  out.z = nz;
  return out;
}

// 這個障礙會不會擋到腳底高度 feet 的主角（站在障礙上方、或障礙在頭頂以上都不算；收起來的關卡門也不算）。
function relevant({ bounds, gate }, feet) {
  return !((gate && !gate.visible) || feet >= bounds.max.y || feet + BODY_HEIGHT <= bounds.min.y);
}

// 從 (fromX, fromZ) 走到 (x, z) 會撞進哪個障礙；沒有就回傳 null。
// 若出發時就已重疊，允許原地側移或往外走（只擋「更靠近」的移動）。
export function findBlocking(colliders, x, z, fromX, fromZ, feet, radius) {
  for (const collider of colliders) {
    if (!relevant(collider, feet)) continue;
    const distance = distanceToBounds(x, z, collider.bounds);
    if (distance < radius - SKIN && distance < distanceToBounds(fromX, fromZ, collider.bounds) - 1e-6) {
      return collider.bounds;
    }
  }
  return null;
}

// 整步 (dx, dz) 被方形障礙擋住時，把目標點推出障礙（沿法線推到剛好一個半徑遠），
// 等於只擋掉朝向障礙的分量、保留平行障礙的分量：貼著牆或柱角斜走會順著滑過去。
// 轉角處同時貼著兩個障礙時最多修正三輪。
// canMove(x, z) 是最後一關（地形、其他規則）：推出後的位置不能站就不動，所以不會穿牆，也不會走到不能站的地方。
// 能滑回傳位移 { x, z }，不能回傳 null（呼叫端再用別的方式處理）。
export function slideAlong(colliders, x, z, dx, dz, feet, radius, canMove, normal = { x: 0, z: 0 }) {
  let tx = x + dx;
  let tz = z + dz;
  for (let round = 0; round < 3; round += 1) {
    let pushed = false;
    for (const collider of colliders) {
      if (!relevant(collider, feet)) continue;
      const distance = distanceToBounds(tx, tz, collider.bounds);
      if (distance >= radius - SKIN) continue;
      // 出發時就已經重疊（例如重設位置）：交給呼叫端的原本規則，這裡不硬推。
      if (distanceToBounds(x, z, collider.bounds) < radius - SKIN) return null;
      boundsNormal(tx, tz, collider.bounds, normal);
      tx += normal.x * (radius - distance);
      tz += normal.z * (radius - distance);
      pushed = true;
    }
    if (!pushed) break;
  }
  const sx = tx - x;
  const sz = tz - z;
  // 幾乎沒移動（正面頂著牆）或根本沒被擋到，都交給呼叫端。
  if (Math.hypot(sx, sz) < 1e-6 || (sx === dx && sz === dz)) return null;
  return canMove(x + sx, z + sz) ? { x: sx, z: sz } : null;
}
