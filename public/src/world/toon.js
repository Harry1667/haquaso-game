import * as THREE from 'three';

// 四階明暗（原本三階）：暗部、半影、受光、高光，層次更細
const TOON_BANDS = [104, 158, 214, 255];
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

// 全場景共用的「邊緣光」設定，由 mountain-art.js 的環境更新依白天／黃昏改顏色與強度
export const toonLight = {
  rimColor: { value: new THREE.Color(0xfff0cf) },
  rimStrength: { value: 0.3 },
  warmShadow: { value: new THREE.Color(0x7a5a9a) },
};

export function toonMaterial(parameters) {
  const material = new THREE.MeshToonMaterial({ gradientMap, ...parameters });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = toonLight.rimColor;
    shader.uniforms.rimStrength = toonLight.rimStrength;
    shader.uniforms.warmShadow = toonLight.warmShadow;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nuniform float rimStrength;\nuniform vec3 warmShadow;\nvoid main() {')
      .replace('#include <opaque_fragment>', `
        // 暗部染上一點冷紫色，不要死黑；輪廓邊緣再補一圈暖色邊緣光，物體更立體
        float lum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight += warmShadow * 0.09 * (1.0 - smoothstep(0.0, 0.55, lum)) * diffuseColor.rgb;
        float rimTerm = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.2);
        outgoingLight += rimColor * rimTerm * rimStrength * (0.35 + 0.65 * smoothstep(0.1, 0.7, lum));
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'toon-rim-v1';
  return material;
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
