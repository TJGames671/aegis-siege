import * as THREE from 'three';

export interface BattlefieldMaterials {
  terrainMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  rockDarkMat: THREE.MeshStandardMaterial;
  waterMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  bridgeDeckMat: THREE.MeshStandardMaterial;
  bridgeSteelMat: THREE.MeshStandardMaterial;
  concreteMat: THREE.MeshStandardMaterial;
  darkArmorMat: THREE.MeshStandardMaterial;
  gunmetalMat: THREE.MeshStandardMaterial;
  titaniumMat: THREE.MeshStandardMaterial;
  cloakMat: THREE.MeshStandardMaterial;
  pineTrunkMat: THREE.MeshStandardMaterial;
  pineFoliageMat: THREE.MeshStandardMaterial;
  hazardMat: THREE.MeshStandardMaterial;
  amberEmissive: THREE.MeshStandardMaterial;
  iceBlueEmissive: THREE.MeshStandardMaterial;
  tealEmissive: THREE.MeshStandardMaterial;
  orangeEmissive: THREE.MeshStandardMaterial;
  crimsonEmissive: THREE.MeshStandardMaterial;
  emeraldEmissive: THREE.MeshStandardMaterial;
  rubbleMat: THREE.MeshStandardMaterial;
  waterUniforms: { uTime: { value: number } };
  dispose: () => void;
}

function createNoiseCanvas(
  size: number,
  drawFn: (ctx: CanvasRenderingContext2D, size: number) => void
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  drawFn(ctx, size);
  return canvas;
}

function makeTerrainTextures(maxAniso: number) {
  // Albedo: rich dark temperate highland earth, muted olive moss & slate pebbles
  const albedoCanvas = createNoiseCanvas(512, (ctx, size) => {
    ctx.fillStyle = '#1b2621';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 1 + Math.random() * 5;
      const pick = Math.random();
      if (pick < 0.35) ctx.fillStyle = 'rgba(38, 54, 42, 0.35)';
      else if (pick < 0.68) ctx.fillStyle = 'rgba(22, 30, 28, 0.42)';
      else if (pick < 0.9) ctx.fillStyle = 'rgba(48, 56, 52, 0.25)';
      else ctx.fillStyle = 'rgba(66, 62, 52, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle stratified mineral veins
    ctx.strokeStyle = 'rgba(15, 22, 20, 0.22)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      const y = Math.random() * size;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(
        size * 0.33,
        y + (Math.random() - 0.5) * 30,
        size * 0.66,
        y + (Math.random() - 0.5) * 30,
        size,
        y + (Math.random() - 0.5) * 20
      );
      ctx.stroke();
    }
  });

  const bumpCanvas = createNoiseCanvas(256, (ctx, size) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const v = Math.floor(70 + Math.random() * 120);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
  });

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.repeat.set(18, 14);
  albedoTex.anisotropy = maxAniso;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(18, 14);
  bumpTex.anisotropy = maxAniso;

  return { albedoTex, bumpTex };
}

function makeBridgeDeckTexture(maxAniso: number) {
  const canvas = createNoiseCanvas(256, (ctx, size) => {
    ctx.fillStyle = '#252f3b';
    ctx.fillRect(0, 0, size, size);

    // Steel deck planks & rivets
    ctx.strokeStyle = '#18202a';
    ctx.lineWidth = 3;
    for (let x = 0; x <= size; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }

    // Center tactical dashed guide line
    ctx.fillStyle = '#d97706';
    for (let x = 10; x < size; x += 48) {
      ctx.fillRect(x, size / 2 - 4, 24, 8);
    }

    // Edge hazard curb lines
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 6, size, 6);
    ctx.fillRect(0, size - 12, size, 6);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

function makeHazardTexture(maxAniso: number) {
  const canvas = createNoiseCanvas(128, (ctx, size) => {
    ctx.fillStyle = '#1e242d';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#d97706';
    for (let i = -size; i < size * 2; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 16, 0);
      ctx.lineTo(i - 16 + size, size);
      ctx.lineTo(i - 32 + size, size);
      ctx.closePath();
      ctx.fill();
    }
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function makeConcreteTexture(maxAniso: number) {
  const canvas = createNoiseCanvas(256, (ctx, size) => {
    ctx.fillStyle = '#3c4652';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 3200; i++) {
      const v = 45 + Math.floor(Math.random() * 40);
      ctx.fillStyle = `rgba(${v},${v + 4},${v + 8},0.35)`;
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
    }
    ctx.strokeStyle = 'rgba(20,26,34,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBattlefieldMaterials(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): BattlefieldMaterials {
  const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const { albedoTex, bumpTex } = makeTerrainTextures(maxAniso);
  const bridgeDeckTex = makeBridgeDeckTexture(maxAniso);
  const hazardTex = makeHazardTexture(maxAniso);
  const concreteTex = makeConcreteTexture(maxAniso);

  const waterUniforms = { uTime: { value: 0 } };

  const terrainMat = new THREE.MeshStandardMaterial({
    map: albedoTex,
    bumpMap: bumpTex,
    bumpScale: 0.45,
    roughness: 0.92,
    metalness: 0.04,
    vertexColors: true,
  });

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x3b444f,
    bumpMap: bumpTex,
    bumpScale: 0.8,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });

  const rockDarkMat = new THREE.MeshStandardMaterial({
    color: 0x242b34,
    roughness: 0.92,
    metalness: 0.06,
    flatShading: true,
  });

  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x115278,
    roughness: 0.18,
    metalness: 0.55,
    transparent: true,
    opacity: 0.92,
    depthWrite: true,
  });

  // Animated flowing river ripples & bank foam via onBeforeCompile (uses position-derived varying)
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader =
      `uniform float uTime;\nvarying vec2 vRiverCoord;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vRiverCoord = position.xy;
         float wave = sin(position.y * 0.45 + uTime * 2.4) * 0.08
                    + cos(position.x * 0.75 - uTime * 1.7) * 0.05;
         transformed.z += wave;`
      );
    shader.fragmentShader =
      `uniform float uTime;\nvarying vec2 vRiverCoord;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float currentA = sin(vRiverCoord.y * 0.85 - uTime * 2.8 + sin(vRiverCoord.x * 0.6) * 1.5) * 0.5 + 0.5;
         float currentB = sin(vRiverCoord.y * 1.7 - uTime * 4.1 - vRiverCoord.x * 0.9) * 0.5 + 0.5;
         float edgeFoam = smoothstep(4.2, 6.4, abs(vRiverCoord.x));
         diffuseColor.rgb += vec3(0.03, 0.11, 0.17) * currentA + vec3(0.02, 0.08, 0.12) * currentB;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.52, 0.64), edgeFoam * 0.35);`
      );
  };

  const bridgeDeckMat = new THREE.MeshStandardMaterial({
    map: bridgeDeckTex,
    roughness: 0.55,
    metalness: 0.45,
  });

  const bridgeSteelMat = new THREE.MeshStandardMaterial({
    color: 0x354252,
    roughness: 0.42,
    metalness: 0.78,
  });

  const concreteMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    roughness: 0.86,
    metalness: 0.1,
  });

  const darkArmorMat = new THREE.MeshStandardMaterial({
    color: 0x1e252f,
    roughness: 0.48,
    metalness: 0.68,
  });

  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x333f4e,
    roughness: 0.34,
    metalness: 0.82,
  });

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x677587,
    roughness: 0.28,
    metalness: 0.85,
  });

  const cloakMat = new THREE.MeshStandardMaterial({
    color: 0x262c33,
    roughness: 0.9,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const pineTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1e,
    roughness: 0.95,
    metalness: 0.02,
  });

  const pineFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: true,
  });

  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.6,
    metalness: 0.35,
  });

  const amberEmissive = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.2,
  });

  const iceBlueEmissive = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.2,
  });

  const tealEmissive = new THREE.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x2dd4bf,
    emissiveIntensity: 2.1,
    roughness: 0.2,
    metalness: 0.2,
  });

  const orangeEmissive = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xf97316,
    emissiveIntensity: 2.4,
    roughness: 0.2,
    metalness: 0.2,
  });

  const crimsonEmissive = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.4,
    roughness: 0.2,
    metalness: 0.2,
  });

  const emeraldEmissive = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x34d399,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    metalness: 0.2,
  });

  const rubbleMat = new THREE.MeshStandardMaterial({
    color: 0x1c2128,
    roughness: 0.94,
    metalness: 0.12,
    flatShading: true,
  });

  const allMaterials: THREE.Material[] = [
    terrainMat,
    rockMat,
    rockDarkMat,
    waterMat,
    bridgeDeckMat,
    bridgeSteelMat,
    concreteMat,
    darkArmorMat,
    gunmetalMat,
    titaniumMat,
    cloakMat,
    pineTrunkMat,
    pineFoliageMat,
    hazardMat,
    amberEmissive,
    iceBlueEmissive,
    tealEmissive,
    orangeEmissive,
    crimsonEmissive,
    emeraldEmissive,
    rubbleMat,
  ];
  const allTextures: THREE.Texture[] = [albedoTex, bumpTex, bridgeDeckTex, hazardTex, concreteTex];

  return {
    terrainMat,
    rockMat,
    rockDarkMat,
    waterMat,
    bridgeDeckMat,
    bridgeSteelMat,
    concreteMat,
    darkArmorMat,
    gunmetalMat,
    titaniumMat,
    cloakMat,
    pineTrunkMat,
    pineFoliageMat,
    hazardMat,
    amberEmissive,
    iceBlueEmissive,
    tealEmissive,
    orangeEmissive,
    crimsonEmissive,
    emeraldEmissive,
    rubbleMat,
    waterUniforms,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
      allTextures.forEach((t) => t.dispose());
    },
  };
}
