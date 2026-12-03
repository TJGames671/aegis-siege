import * as THREE from 'three';

export interface WarSkyRig {
  group: THREE.Group;
  update: (elapsedSec: number) => void;
  dispose: () => void;
}

export function buildCinematicWarSky(sunDirection: THREE.Vector3): WarSkyRig {
  const group = new THREE.Group();

  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDirection.clone().normalize() },
  };

  // 1. Procedural War-Torn Storm & Ember Horizon Sky Dome
  const skyGeo = new THREE.SphereGeometry(240, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          val += amp * noise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = clamp(dir.y, -0.2, 1.0);
        float horizonMask = 1.0 - smoothstep(-0.02, 0.42, elev);

        // Deep stormy twilight zenith -> slate storm mid-sky -> smoky war-ember horizon
        vec3 zenithCol = vec3(0.025, 0.045, 0.085);
        vec3 midSkyCol = vec3(0.09, 0.13, 0.20);
        vec3 coolHorizon = vec3(0.16, 0.20, 0.27);
        vec3 warEmberHorizon = vec3(0.46, 0.17, 0.08);

        float skyBand = smoothstep(0.0, 0.55, max(0.0, elev));
        vec3 sky = mix(coolHorizon, midSkyCol, smoothstep(0.0, 0.28, max(0.0, elev)));
        sky = mix(sky, zenithCol, skyBand);

        // Directional sun/citadel bombardment glow on the horizon
        float sunAlign = max(0.0, dot(dir, normalize(uSunDir)));
        float eastBias = smoothstep(-0.4, 0.9, dir.x);
        vec3 horizonGlow = mix(coolHorizon, warEmberHorizon, 0.45 + 0.55 * eastBias);
        sky = mix(sky, horizonGlow, horizonMask * 0.82);

        // Fiery breach in the storm clouds around low sun / bombardment zone
        float sunHalo = pow(sunAlign, 5.0);
        float sunCore = pow(sunAlign, 70.0);
        sky += vec3(0.75, 0.30, 0.10) * sunHalo * (0.45 + 0.55 * horizonMask);
        sky += vec3(1.15, 0.72, 0.36) * sunCore;

        // Animated volumetric storm & smoke cloud layers
        vec2 cloudUv = dir.xz / (max(0.14, abs(dir.y) + 0.18));
        float cloudA = fbm(cloudUv * 1.15 + vec2(uTime * 0.014, -uTime * 0.008));
        float cloudB = fbm(cloudUv * 2.35 + vec2(-uTime * 0.022, uTime * 0.011) + cloudA * 0.8);
        float cloudDensity = smoothstep(0.38, 0.78, cloudA * 0.65 + cloudB * 0.35);

        // Cloud undersides lit by warm ground fires & ember horizon; tops dark charcoal
        vec3 darkCloud = vec3(0.055, 0.075, 0.11);
        vec3 litCloud = mix(vec3(0.24, 0.22, 0.26), vec3(0.72, 0.30, 0.14), pow(sunAlign, 2.0) * 0.7 + horizonMask * 0.45);
        vec3 cloudCol = mix(litCloud, darkCloud, smoothstep(0.15, 0.65, elev));

        // Subtle distant artillery flash in storm clouds near horizon
        float flashWave = pow(max(0.0, sin(uTime * 1.9) * sin(uTime * 4.3 + 1.2)), 10.0);
        float flashRegion = smoothstep(0.2, 0.9, dir.x) * horizonMask;
        cloudCol += vec3(0.85, 0.42, 0.18) * flashWave * flashRegion * 0.55;

        float cloudFade = smoothstep(-0.08, 0.16, elev);
        sky = mix(sky, cloudCol, cloudDensity * 0.86 * cloudFade);

        // Subtle high-altitude stars peeking through clear zenith patches
        float starCell = hash(floor(dir.xz * 260.0 + dir.y * 190.0));
        float starMask = step(0.9965, starCell) * smoothstep(0.28, 0.75, elev) * (1.0 - cloudDensity);
        sky += vec3(0.7, 0.82, 0.95) * starMask * 0.65;

        // Ground-skirt mist blend below horizon
        float mist = smoothstep(0.04, -0.14, elev);
        sky = mix(sky, vec3(0.12, 0.10, 0.12), mist);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  group.add(skyDome);

  // 2. Distant Citadel Searchlight Cones sweeping through the smoky sky
  const beamGeo = new THREE.ConeGeometry(14, 95, 16, 1, true);
  beamGeo.rotateX(Math.PI);
  beamGeo.translate(0, 47.5, 0); // apex at bottom pivot, flares upward into clouds

  const beamMatA = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0.055,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const beamMatB = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.045,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const beamA = new THREE.Mesh(beamGeo, beamMatA);
  beamA.position.set(54, -2, -28);
  beamA.rotation.set(0.24, 0.3, 0.35);

  const beamB = new THREE.Mesh(beamGeo, beamMatB);
  beamB.position.set(58, -2, 26);
  beamB.rotation.set(-0.22, -0.4, 0.38);

  group.add(beamA, beamB);

  // 3. Drifting War Embers / Ash Particles across the valley sky
  const emberCount = 180;
  const emberPositions = new Float32Array(emberCount * 3);
  const emberSeeds = new Float32Array(emberCount);
  for (let i = 0; i < emberCount; i++) {
    emberPositions[i * 3] = (Math.random() - 0.5) * 145;
    emberPositions[i * 3 + 1] = 2 + Math.random() * 28;
    emberPositions[i * 3 + 2] = (Math.random() - 0.5) * 95;
    emberSeeds[i] = Math.random() * Math.PI * 2;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  const emberMat = new THREE.PointsMaterial({
    color: 0xfb923c,
    size: 0.48,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  group.add(embers);

  const update = (elapsedSec: number) => {
    skyUniforms.uTime.value = elapsedSec;
    beamA.rotation.z = 0.32 + Math.sin(elapsedSec * 0.45) * 0.22;
    beamA.rotation.x = 0.18 + Math.cos(elapsedSec * 0.31) * 0.16;
    beamB.rotation.z = 0.35 + Math.cos(elapsedSec * 0.38) * 0.24;
    beamB.rotation.x = -0.18 + Math.sin(elapsedSec * 0.29) * 0.15;

    const posAttr = emberGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < emberCount; i++) {
      let x = posAttr.getX(i) - 0.035;
      let y = posAttr.getY(i) + 0.018 + Math.sin(elapsedSec * 1.4 + emberSeeds[i]) * 0.008;
      const z = posAttr.getZ(i) + Math.cos(elapsedSec * 0.9 + emberSeeds[i]) * 0.01;
      if (x < -75) x = 75;
      if (y > 32) y = 2;
      posAttr.setXYZ(i, x, y, z);
    }
    posAttr.needsUpdate = true;
  };

  const dispose = () => {
    skyGeo.dispose();
    skyMat.dispose();
    beamGeo.dispose();
    beamMatA.dispose();
    beamMatB.dispose();
    emberGeo.dispose();
    emberMat.dispose();
  };

  return { group, update, dispose };
}
