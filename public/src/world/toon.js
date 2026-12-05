import * as THREE from 'three';

const TOON_BANDS = [115, 187, 255];
const gradientMap = new THREE.DataTexture(Uint8Array.from(TOON_BANDS), TOON_BANDS.length, 1, THREE.RedFormat);
gradientMap.magFilter = THREE.NearestFilter;
gradientMap.minFilter = THREE.NearestFilter;
gradientMap.needsUpdate = true;

const TOON_PROPERTIES = [
  'color', 'map', 'lightMap', 'lightMapIntensity', 'aoMap', 'aoMapIntensity',
  'emissive', 'emissiveIntensity', 'emissiveMap', 'bumpMap', 'bumpScale',
  'normalMap', 'normalMapType', 'normalScale', 'displacementMap', 'displacementScale',
  'displacementBias', 'alphaMap', 'wireframe', 'wireframeLinewidth', 'fog',
];

export function toonMaterial(parameters) {
  return new THREE.MeshToonMaterial({ gradientMap, ...parameters });
}

export function applyToonMaterial(object) {
  const materials = new Map();
  function convert(source) {
    if (source.isMeshToonMaterial) return source;
    if (!materials.has(source)) {
      const toon = toonMaterial();
      // 先保留透明、裁切與深度設定，再複製卡通材質支援的顏色和貼圖。
      THREE.Material.prototype.copy.call(toon, source);
      for (const key of TOON_PROPERTIES) {
        if (source[key] !== undefined) toon.setValues({ [key]: source[key] });
      }
      materials.set(source, toon);
    }
    return materials.get(source);
  }

  object.traverse((part) => {
    if (!part.isMesh) return;
    part.material = Array.isArray(part.material) ? part.material.map(convert) : convert(part.material);
  });
  return object;
}
