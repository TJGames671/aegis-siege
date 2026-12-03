import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  FastForward,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Swords,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  MATCH_DURATION_SEC,
  MAX_ENERGY,
  UNIT_CATALOG,
  UNIT_ORDER,
} from '../data/gameData';
import { BattleEngine } from '../engine/battleEngine';
import { tacticalAudio } from '../lib/audio';
import { wsClient } from '../lib/wsClient';
import { createStructureMeshRig, StructureMeshRig } from '../three/buildingModels';
import { BattlefieldMaterials, createBattlefieldMaterials } from '../three/materials';
import {
  buildBattlefieldTerrain,
  groundHeightAt,
  simToWorldX,
  simToWorldZ,
  unitSupportHeightAt,
} from '../three/terrainBuilder';
import { buildCinematicWarSky } from '../three/skyBuilder';
import { createUnitMeshRig, UnitMeshRig } from '../three/unitModels';
import {
  ActiveBattleConfig,
  BattleResultSummary,
  LaneId,
  ReplayEvent,
  UnitCommandMode,
  UnitTypeId,
} from '../types/game';
import { UnitPortrait } from './UnitVisual';

interface BattleCanvasProps {
  config: ActiveBattleConfig;
  unlockedUnits: UnitTypeId[];
  isReplay?: boolean;
  replayEvents?: ReplayEvent[];
  replayDurationSec?: number;
  onComplete?: (summary: BattleResultSummary) => void;
  onExit: () => void;
}

interface HudSnapshot {
  elapsed: number;
  remaining: number;
  energy: number;
  attackerBaseHp: number;
  attackerBaseMaxHp: number;
  mainBaseHp: number;
  mainBaseMaxHp: number;
  kills: number;
  unitsLost: number;
  paused: boolean;
  order: UnitCommandMode;
  abilityCooldowns: Record<UnitTypeId, number>;
  unitCounts: Record<UnitTypeId, number>;
  battleEnded: boolean;
  replayEnded: boolean;
  winner: 'attacker' | 'defender' | null;
}

type CameraPresetId = 'overview' | 'blue_base' | 'chokes' | 'red_base';

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { pos: [-4, 50, 60], target: [0, 1, 0] },
  blue_base: { pos: [-16, 22, 32], target: [-46, 4, 0] },
  chokes: { pos: [-10, 26, 36], target: [0, 1, 0] },
  red_base: { pos: [14, 22, 32], target: [44, 4, 0] },
};

const EMPTY_REPLAY_EVENTS: ReplayEvent[] = [];

// Reusable math objects (zero GC in render loop)
const _projVec = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function formatClock(sec: number): string {
  const clamped = Math.max(0, Math.ceil(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const BattleCanvas: React.FC<BattleCanvasProps> = ({
  config,
  unlockedUnits,
  isReplay = false,
  replayEvents = EMPTY_REPLAY_EVENTS,
  replayDurationSec = 0,
  onComplete,
  onExit,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<BattleEngine | null>(null);
  const pausedRef = useRef(false);
  const speedRef = useRef(1);
  const completedRef = useRef(false);
  const selectedLaneRef = useRef<LaneId>('center');
  const finalizeMatchRef = useRef<(engine: BattleEngine) => void>(() => {});
  const camTransitionRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
  });

  const isMutualPvp =
    typeof config.isMutualAttack === 'boolean'
      ? config.isMutualAttack
      : config.mode === 'pvp_private' || (config.mode === 'pvp_online' && !config.isAsyncRaid);
  const effectiveDuration = Math.max(10, replayDurationSec || 60);

  const [selectedLane, setSelectedLane] = useState<LaneId>('center');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('overview');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [muted, setMuted] = useState(tacticalAudio.muted);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);
  const [paused, setPaused] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [opponentLeft, setOpponentLeft] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>({
    elapsed: 0,
    remaining: MATCH_DURATION_SEC,
    energy: 5,
    attackerBaseHp: config.attackerMainBaseHp || 2400,
    attackerBaseMaxHp: config.attackerMainBaseHp || 2400,
    mainBaseHp: config.mainBaseHp,
    mainBaseMaxHp: config.mainBaseHp,
    kills: 0,
    unitsLost: 0,
    paused: false,
    order: 'attack',
    abilityCooldowns: {
      vanguard: 0,
      aegis: 0,
      spectre: 0,
      pyroclast: 0,
      valkyrie: 0,
      titan: 0,
    },
    unitCounts: {
      vanguard: 0,
      aegis: 0,
      spectre: 0,
      pyroclast: 0,
      valkyrie: 0,
      titan: 0,
    },
    battleEnded: false,
    replayEnded: false,
    winner: null,
  });

  useEffect(() => {
    selectedLaneRef.current = selectedLane;
  }, [selectedLane]);

  const selectCameraPreset = useCallback((preset: CameraPresetId) => {
    setCameraPreset(preset);
    const p = CAMERA_PRESETS[preset];
    camTransitionRef.current.pos.set(...p.pos);
    camTransitionRef.current.target.set(...p.target);
    camTransitionRef.current.active = true;
  }, []);

  const finalizeMatch = useCallback(
    (engine: BattleEngine) => {
      if (completedRef.current || isReplay || !onComplete || !engine.winner) return;
      completedRef.current = true;
      const playerWon = engine.winner === config.playerRole;
      const goldEarned = playerWon
        ? config.rewardGold
        : Math.max(35, Math.round(config.rewardGold * 0.28));
      const resourcesEarned = playerWon
        ? config.rewardResources
        : Math.max(25, Math.round(config.rewardResources * 0.32));

      onComplete({
        mode: config.mode,
        playerRole: config.playerRole,
        winner: engine.winner,
        kills: engine.kills,
        unitsLost: engine.unitsLost,
        structuresDestroyed: engine.structuresDestroyed,
        timeElapsedSec: engine.elapsed,
        goldEarned,
        resourcesEarned,
        attackerUid: config.playerRole === 'attacker' ? 'self' : config.opponentUid,
        attackerName: config.playerRole === 'attacker' ? 'You' : config.opponentName,
        defenderUid: config.playerRole === 'defender' ? 'self' : config.opponentUid,
        defenderName: config.playerRole === 'defender' ? 'You' : config.opponentName,
        replaySeed: config.replaySeed,
        defenderLayout: config.defenderLayout,
        attackerLayout: config.attackerLayout,
        isMutualAttack: engine.isMutualAttack,
        events: engine.events,
        opponentUid: config.opponentUid,
      });
    },
    [config, isReplay, onComplete]
  );

  useEffect(() => {
    finalizeMatchRef.current = finalizeMatch;
  }, [finalizeMatch]);

  // Initialize deterministic BattleEngine & WebSocket sync
  useEffect(() => {
    completedRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    setOpponentLeft(false);
    const engine = new BattleEngine(config, {
      isReplay,
      replayEvents,
    });
    engineRef.current = engine;

    let unsubWs = () => {};
    if (!isReplay && config.roomCode) {
      unsubWs = wsClient.subscribe((msg) => {
        if (!engineRef.current) return;
        if (msg.type === 'battle:opponent_left') {
          setOpponentLeft(true);
          return;
        }
        const side = msg.side === 'defender' ? 'defender' : 'attacker';
        const senderUid = typeof msg.senderUid === 'string' ? msg.senderUid : '';
        if (senderUid && config.selfUid) {
          if (senderUid === config.selfUid) return;
        } else if (side === config.playerRole) {
          return;
        }

        if (msg.type === 'battle:spawn') {
          const unitId = msg.unitId as UnitTypeId;
          const lane = (msg.lane as LaneId) || 'center';
          const level = Number(msg.level || 1);
          const spawned = engineRef.current.spawnUnit(side, unitId, lane, {
            skipEnergy: false,
            record: true,
            levelOverride: level,
          });
          if (!spawned) {
            engineRef.current.spawnUnit(side, unitId, lane, {
              skipEnergy: true,
              record: true,
              levelOverride: level,
            });
          }
        } else if (msg.type === 'battle:order') {
          const order = (msg.order as UnitCommandMode) || 'attack';
          engineRef.current.setSideOrder(side, order, { record: true });
        } else if (msg.type === 'battle:ability') {
          const unitId = msg.unitId as UnitTypeId;
          engineRef.current.triggerUnitAbility(side, unitId, { record: true });
        }
      });
    }

    return () => {
      unsubWs();
    };
  }, [config, isReplay, replayEvents]);

  const handleSpawn = useCallback(
    (unitId: UnitTypeId, laneOverride?: LaneId) => {
      if (isReplay || pausedRef.current) return;
      const engine = engineRef.current;
      if (!engine || engine.winner) return;
      if (!unlockedUnits.includes(unitId)) return;

      const lane = laneOverride || selectedLane;
      const ok = engine.spawnUnit(config.playerRole, unitId, lane);
      if (ok && config.roomCode) {
        const level =
          config.playerRole === 'attacker'
            ? config.attackerUnitLevels[unitId] || 1
            : config.defenderUnitLevels[unitId] || 1;
        wsClient.send({
          type: 'battle:spawn',
          roomCode: config.roomCode,
          senderUid: config.selfUid,
          side: config.playerRole,
          unitId,
          lane,
          level,
          t: engine.elapsed,
        });
      }
    },
    [config, isReplay, selectedLane, unlockedUnits]
  );

  const handleOrder = useCallback(
    (order: UnitCommandMode) => {
      if (isReplay || pausedRef.current) return;
      const engine = engineRef.current;
      if (!engine || engine.winner) return;
      engine.setSideOrder(config.playerRole, order);
      setHud((prev) => ({ ...prev, order }));
      if (config.roomCode) {
        wsClient.send({
          type: 'battle:order',
          roomCode: config.roomCode,
          senderUid: config.selfUid,
          side: config.playerRole,
          order,
          t: engine.elapsed,
        });
      }
    },
    [config.playerRole, config.roomCode, config.selfUid, isReplay]
  );

  const handleAbility = useCallback(
    (unitId: UnitTypeId) => {
      if (isReplay || pausedRef.current) return;
      const engine = engineRef.current;
      if (!engine || engine.winner) return;
      const ok = engine.triggerUnitAbility(config.playerRole, unitId);
      if (ok && config.roomCode) {
        wsClient.send({
          type: 'battle:ability',
          roomCode: config.roomCode,
          senderUid: config.selfUid,
          side: config.playerRole,
          unitId,
          t: engine.elapsed,
        });
      }
    },
    [config.playerRole, config.roomCode, config.selfUid, isReplay]
  );

  const togglePause = useCallback(() => {
    if (!isReplay && config.mode !== 'bot') return;
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  }, [config.mode, isReplay]);

  const toggleMute = useCallback(() => {
    tacticalAudio.muted = !tacticalAudio.muted;
    setMuted(tacticalAudio.muted);
  }, []);

  const handleScrub = useCallback(
    (targetSec: number) => {
      if (!isReplay) return;
      const rebuilt = BattleEngine.createReplayAtTime(config, replayEvents, targetSec);
      engineRef.current = rebuilt;
    },
    [config, isReplay, replayEvents]
  );

  const handleRestartReplay = useCallback(() => {
    if (!isReplay) return;
    handleScrub(0);
    pausedRef.current = false;
    setPaused(false);
  }, [handleScrub, isReplay]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        onExit();
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        togglePause();
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        toggleMute();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
        return;
      }
      if (isReplay) return;
      if (e.key === 'q' || e.key === 'Q') setSelectedLane('north');
      if (e.key === 'w' || e.key === 'W') setSelectedLane('center');
      if (e.key === 'e' || e.key === 'E') setSelectedLane('south');

      if (e.key === 'z' || e.key === 'Z') handleOrder('hold');
      if (e.key === 'x' || e.key === 'X') handleOrder('attack');
      if (e.key === 'c' || e.key === 'C') handleOrder('retreat');

      const num = Number(e.key);
      if (num >= 1 && num <= 6) {
        const unitId = UNIT_ORDER[num - 1];
        if (!unitId) return;
        if (e.shiftKey) {
          handleAbility(unitId);
        } else {
          handleSpawn(unitId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAbility, handleOrder, handleSpawn, isReplay, onExit, toggleMute, togglePause]);

  // Isolated Three.js WebGL 3D Scene & 60fps Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161419);
    scene.fog = new THREE.FogExp2(0x1e191d, 0.0042);

    // Studio IBL environment map
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 600);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minPolarAngle = Math.PI * 0.14;
    controls.minDistance = 24;
    controls.maxDistance = 120;
    controls.panSpeed = 0.85;
    controls.update();

    controls.addEventListener('start', () => {
      camTransitionRef.current.active = false;
    });

    // Cinematic War Valley 3-Point Lighting Rig (Ember Key Sun + Storm Sky Hemisphere + Steel Rim)
    const hemi = new THREE.HemisphereLight(0x7496bf, 0x352219, 0.86);
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xffbe7a, 2.25);
    sunLight.position.set(52, 42, -36);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 200;
    const d = 74;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x5c96d6, 0.78);
    rimLight.position.set(-54, 30, 42);
    scene.add(rimLight);

    // Procedural War-Theme Sky Dome, Searchlights & Embers
    const warSky = buildCinematicWarSky(sunLight.position.clone().normalize());
    scene.add(warSky.group);

    // Materials & Terrain
    const mats: BattlefieldMaterials = createBattlefieldMaterials(renderer, isSoftwareGl);
    const { group: terrainGroup, laneGuides } = buildBattlefieldTerrain(mats);
    scene.add(terrainGroup);

    // Optional Bloom Post-Processing on Hardware GPU
    let composer: EffectComposer | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.34,
        0.35,
        0.88
      );
      composer.addPass(bloom);
    }

    // Dynamic Entity Pools & Maps
    const structRigs = new Map<string, StructureMeshRig>();
    const unitRigs = new Map<number, UnitMeshRig>();
    const projectileMeshes: THREE.Mesh[] = [];
    const particleMeshes: THREE.Mesh[] = [];
    const shockwaveMeshes: THREE.Mesh[] = [];

    const projGeo = new THREE.SphereGeometry(0.24, 6, 6);
    projGeo.scale(2.2, 0.8, 0.8);
    const partGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    const shockGeo = new THREE.RingGeometry(0.76, 1.0, 28);
    shockGeo.rotateX(-Math.PI / 2);

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const origMatMap = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();

    const syncFlash = (meshes: THREE.Mesh[], active: boolean) => {
      for (const m of meshes) {
        if (active) {
          if (!origMatMap.has(m)) origMatMap.set(m, m.material);
          m.material = flashMat;
        } else if (origMatMap.has(m)) {
          m.material = origMatMap.get(m)!;
          origMatMap.delete(m);
        }
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
      if (overlayCanvasRef.current) {
        overlayCanvasRef.current.width = w;
        overlayCanvasRef.current.height = h;
      }
    };
    window.addEventListener('resize', onResize);
    onResize();

    let frameId = 0;
    let lastTime = performance.now();
    let hudAccumulator = 0;
    let totalTime = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      totalTime += rawDt;

      mats.waterUniforms.uTime.value = totalTime;
      warSky.update(totalTime);

      const engine = engineRef.current;
      if (engine) {
        const replayDone = isReplay && (engine.winner !== null || engine.elapsed >= effectiveDuration);
        if (!pausedRef.current && !engine.winner && !replayDone) {
          const mult = isReplay ? speedRef.current : 1;
          for (let i = 0; i < mult; i++) {
            engine.step(rawDt);
          }
          if (engine.winner && !isReplay) {
            finalizeMatchRef.current(engine);
          }
        }

        // Update lane highlight guide opacity
        (['north', 'center', 'south'] as LaneId[]).forEach((lid) => {
          const m = laneGuides[lid].material as THREE.MeshBasicMaterial;
          const targetOp = !isReplay && selectedLaneRef.current === lid ? 0.09 : 0.0;
          m.opacity = THREE.MathUtils.damp(m.opacity, targetOp, 10, rawDt);
          m.color.setHex(config.playerRole === 'attacker' ? 0x38bdf8 : 0xef4444);
        });

        // Smoothly damp camera preset transitions
        if (camTransitionRef.current.active) {
          _targetCamPos.copy(camTransitionRef.current.pos);
          _targetLook.copy(camTransitionRef.current.target);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 5, rawDt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 5, rawDt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 5, rawDt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 5, rawDt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 5, rawDt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 5, rawDt);
          if (camera.position.distanceTo(_targetCamPos) < 0.25) {
            camTransitionRef.current.active = false;
          }
        }

        // Apply subtle decaying camera shake
        if (engine.shakeIntensity > 0.2) {
          camera.position.x += (Math.random() - 0.5) * engine.shakeIntensity * 0.06;
          camera.position.y += (Math.random() - 0.5) * engine.shakeIntensity * 0.06;
        }
        controls.update();

        // Sync Structures (rebuild only if engine reset via replay scrub)
        const activeStructIds = new Set<string>();
        for (const s of engine.structures) {
          activeStructIds.add(s.id);
          let rig = structRigs.get(s.id);
          if (!rig) {
            rig = createStructureMeshRig(s, mats);
            const wx = simToWorldX(s.x);
            const wz = simToWorldZ(s.y);
            rig.root.position.set(wx, unitSupportHeightAt(wx, wz), wz);
            scene.add(rig.root);
            structRigs.set(s.id, rig);
          }

          rig.intactGroup.visible = !s.destroyed;
          rig.rubbleGroup.visible = s.destroyed;
          syncFlash(rig.hitFlashMeshes, s.hitFlash > 0.2);

          if (rig.radarDish) {
            rig.radarDish.rotation.y = totalTime * 0.85;
          }
          if (rig.turretHead && !s.destroyed) {
            rig.turretHead.rotation.y = -s.aimAngle;
          }
          if (rig.barrelGroup && !s.destroyed) {
            rig.barrelGroup.position.x = -s.recoil * 0.35;
          }
        }
        for (const [id, rig] of structRigs.entries()) {
          if (!activeStructIds.has(id)) {
            scene.remove(rig.root);
            structRigs.delete(id);
          }
        }

        // Sync Units
        const activeUnitIds = new Set<number>();
        for (const u of engine.units) {
          activeUnitIds.add(u.id);
          let rig = unitRigs.get(u.id);
          if (!rig) {
            rig = createUnitMeshRig(u.unitId, u.side, mats);
            scene.add(rig.root);
            unitRigs.set(u.id, rig);
          }

          const wx = simToWorldX(u.x);
          const wz = simToWorldZ(u.y);
          const wy = u.isFlying ? groundHeightAt(wx, wz) : unitSupportHeightAt(wx, wz);

          rig.root.position.set(wx, wy, wz);
          rig.body.rotation.y = -u.facing;
          syncFlash(rig.hitFlashMeshes, u.hitFlash > 0.2);

          if (rig.shieldDome) {
            rig.shieldDome.visible = u.shieldTimer > 0 && u.shieldHp > 0;
            if (rig.shieldDome.visible) {
              rig.shieldDome.rotation.y = totalTime * 1.4;
            }
          }

          // Tint grounded stance ring by order/overdrive/stun state
          const ringMat = rig.teamRing.material as THREE.MeshBasicMaterial;
          const unitOrder = u.side === 'attacker' ? engine.attackerOrder : engine.defenderOrder;
          if (u.stunTimer > 0) {
            ringMat.color.setHex(0x2dd4bf);
          } else if (u.overdriveTimer > 0) {
            ringMat.color.setHex(0x7dd3fc);
          } else if (u.side === config.playerRole && unitOrder === 'hold') {
            ringMat.color.setHex(0xf59e0b);
          } else if (u.side === config.playerRole && unitOrder === 'retreat') {
            ringMat.color.setHex(0x34d399);
          } else {
            ringMat.color.setHex(u.side === 'attacker' ? 0x38bdf8 : 0xef4444);
          }

          // Procedural gait / hover / weapon recoil animations
          const isMoving = Math.hypot(u.vx, u.vy) > 3;
          if (u.isFlying) {
            rig.body.position.y = Math.sin(totalTime * 5 + u.id) * 0.25;
            rig.body.rotation.z = Math.sin(totalTime * 3 + u.id) * 0.08;
          } else if (rig.leftLeg && rig.rightLeg) {
            const swing = isMoving ? Math.sin(totalTime * (u.speed * 0.16) + u.id) * 0.45 : 0;
            rig.leftLeg.rotation.z = swing;
            rig.rightLeg.rotation.z = -swing;
            rig.body.position.y = isMoving ? Math.abs(Math.cos(totalTime * (u.speed * 0.16))) * 0.08 : 0;
          }
          if (rig.weaponPivot && !u.isFlying) {
            const restX =
              u.unitId === 'vanguard'
                ? 0.32
                : u.unitId === 'aegis'
                  ? 0.15
                  : u.unitId === 'spectre'
                    ? 0.25
                    : u.unitId === 'pyroclast'
                      ? 0.35
                      : 0;
            rig.weaponPivot.position.x = restX - u.recoil * 0.18;
          }
        }
        for (const [uid, rig] of unitRigs.entries()) {
          if (!activeUnitIds.has(uid)) {
            scene.remove(rig.root);
            unitRigs.delete(uid);
          }
        }

        // Sync 3D Projectiles
        while (projectileMeshes.length < engine.projectiles.length) {
          const pm = new THREE.Mesh(
            projGeo,
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          );
          scene.add(pm);
          projectileMeshes.push(pm);
        }
        projectileMeshes.forEach((pm, idx) => {
          const p = engine.projectiles[idx];
          if (!p) {
            pm.visible = false;
            return;
          }
          pm.visible = true;
          const wx = simToWorldX(p.x);
          const wz = simToWorldZ(p.y);
          const wy = unitSupportHeightAt(wx, wz) + 2.0;
          pm.position.set(wx, wy, wz);
          const angle = Math.atan2(p.ty - p.startY, p.tx - p.startX);
          pm.rotation.y = -angle;
          pm.scale.setScalar(p.heavy ? 1.7 : 1.0);
          (pm.material as THREE.MeshBasicMaterial).color.set(p.color);
        });

        // Sync 3D Particles
        while (particleMeshes.length < engine.particles.length) {
          const ptMesh = new THREE.Mesh(
            partGeo,
            new THREE.MeshBasicMaterial({ color: 0xf59e0b })
          );
          scene.add(ptMesh);
          particleMeshes.push(ptMesh);
        }
        particleMeshes.forEach((ptMesh, idx) => {
          const pt = engine.particles[idx];
          if (!pt) {
            ptMesh.visible = false;
            return;
          }
          ptMesh.visible = true;
          const wx = simToWorldX(pt.x);
          const wz = simToWorldZ(pt.y);
          const lifeFrac = Math.max(0.1, pt.life / pt.maxLife);
          ptMesh.position.set(
            wx,
            unitSupportHeightAt(wx, wz) + 1.1 + (1 - lifeFrac) * 2.2,
            wz
          );
          ptMesh.scale.setScalar(pt.size * 0.35 * lifeFrac);
          (ptMesh.material as THREE.MeshBasicMaterial).color.set(pt.color);
        });

        // Sync 3D Ability & Explosion Shockwave Rings
        while (shockwaveMeshes.length < engine.shockwaves.length) {
          const swMesh = new THREE.Mesh(
            shockGeo,
            new THREE.MeshBasicMaterial({
              color: 0x38bdf8,
              transparent: true,
              opacity: 0.7,
              side: THREE.DoubleSide,
              depthWrite: false,
            })
          );
          scene.add(swMesh);
          shockwaveMeshes.push(swMesh);
        }
        shockwaveMeshes.forEach((swMesh, idx) => {
          const sw = engine.shockwaves[idx];
          if (!sw) {
            swMesh.visible = false;
            return;
          }
          swMesh.visible = true;
          const progress = 1 - sw.life / sw.maxLife;
          const wx = simToWorldX(sw.x);
          const wz = simToWorldZ(sw.y);
          swMesh.position.set(wx, unitSupportHeightAt(wx, wz) + 0.35, wz);
          const radiusWorld = Math.max(0.4, sw.maxRadius * 0.1 * progress);
          swMesh.scale.setScalar(radiusWorld);
          const mat = swMesh.material as THREE.MeshBasicMaterial;
          mat.color.set(sw.color);
          mat.opacity = Math.max(0, 0.85 * (1 - progress));
        });

        // Render 3D Scene
        if (composer && !isSoftwareGl) composer.render();
        else renderer.render(scene, camera);

        // Render Projected Health Bars & Floating Damage Numbers on 2D Overlay Canvas
        const overlay = overlayCanvasRef.current;
        if (overlay) {
          const octx = overlay.getContext('2d');
          if (octx) {
            const ow = overlay.width;
            const oh = overlay.height;
            octx.clearRect(0, 0, ow, oh);

            // Structure Health Bars (Blue Team vs Red Team vs Neutral)
            for (const s of engine.structures) {
              if (s.destroyed) continue;
              const wx = simToWorldX(s.x);
              const wz = simToWorldZ(s.y);
              const wy =
                unitSupportHeightAt(wx, wz) +
                (s.kind === 'main_base'
                  ? 9.4
                  : s.kind === 'fort'
                    ? 6.6
                    : s.kind === 'obstacle'
                      ? 4.8
                      : 4.2);
              _projVec.set(wx, wy, wz).project(camera);
              if (_projVec.z > 1) continue;
              const sx = ((_projVec.x + 1) / 2) * ow;
              const sy = (-(_projVec.y - 1) / 2) * oh;

              const bw = s.kind === 'main_base' ? 84 : s.kind === 'fort' ? 66 : 46;
              const bh = s.kind === 'main_base' ? 6 : 4.5;
              const pct = Math.max(0, Math.min(1, s.hp / Math.max(1, s.maxHp)));

              octx.fillStyle = 'rgba(9, 13, 18, 0.88)';
              octx.fillRect(sx - bw / 2 - 1, sy - 1, bw + 2, bh + 2);
              octx.fillStyle =
                s.side === 'neutral'
                  ? '#F59E0B'
                  : s.side === 'attacker'
                    ? '#38BDF8'
                    : '#EF4444';
              octx.fillRect(sx - bw / 2, sy, bw * pct, bh);
            }

            // Unit Health Bars
            for (const u of engine.units) {
              const wx = simToWorldX(u.x);
              const wz = simToWorldZ(u.y);
              const wy =
                (u.isFlying ? groundHeightAt(wx, wz) + 4.3 : unitSupportHeightAt(wx, wz)) +
                (u.unitId === 'titan' ? 4.4 : u.unitId === 'aegis' ? 3.2 : 2.5);
              _projVec.set(wx, wy, wz).project(camera);
              if (_projVec.z > 1) continue;
              const sx = ((_projVec.x + 1) / 2) * ow;
              const sy = (-(_projVec.y - 1) / 2) * oh;

              const bw = u.unitId === 'titan' ? 40 : 26;
              const bh = 3.5;
              const pct = Math.max(0, Math.min(1, u.hp / Math.max(1, u.maxHp)));

              octx.fillStyle = 'rgba(9, 13, 18, 0.82)';
              octx.fillRect(sx - bw / 2 - 0.5, sy - 0.5, bw + 1, bh + 1);
              octx.fillStyle = u.side === 'attacker' ? '#38BDF8' : '#EF4444';
              octx.fillRect(sx - bw / 2, sy, bw * pct, bh);

              if (u.shieldHp > 0) {
                const sPct = Math.min(1, u.shieldHp / 260);
                octx.fillStyle = '#FBBF24';
                octx.fillRect(sx - bw / 2, sy - 4, bw * sPct, 2.5);
              }
            }

            // Floating Damage Numbers
            octx.font = '600 12px "JetBrains Mono", monospace';
            octx.textAlign = 'center';
            for (const ft of engine.floatingTexts) {
              const wx = simToWorldX(ft.x);
              const wz = simToWorldZ(ft.y);
              const wy = unitSupportHeightAt(wx, wz) + 3.2 + (0.75 - ft.life) * 2.5;
              _projVec.set(wx, wy, wz).project(camera);
              if (_projVec.z > 1) continue;
              const sx = ((_projVec.x + 1) / 2) * ow;
              const sy = (-(_projVec.y - 1) / 2) * oh;
              octx.globalAlpha = Math.min(1, ft.life * 1.6);
              octx.fillStyle = ft.color;
              octx.fillText(ft.text, sx, sy);
            }
            octx.globalAlpha = 1;
          }
        }

        // Throttled HUD state sync (~10Hz)
        hudAccumulator += rawDt;
        const replayDoneNow = isReplay && (engine.winner !== null || engine.elapsed >= effectiveDuration);
        if (hudAccumulator >= 0.1 || engine.winner || replayDoneNow) {
          hudAccumulator = 0;
          const defBase = engine.structures.find((s) => s.id === 'defender_main_base');
          const attBase = engine.structures.find(
            (s) => s.id === 'attacker_main_base' || s.id === 'attacker_fort'
          );
          const counts: Record<UnitTypeId, number> = {
            vanguard: 0,
            aegis: 0,
            spectre: 0,
            pyroclast: 0,
            valkyrie: 0,
            titan: 0,
          };
          for (const u of engine.units) {
            if (u.side === config.playerRole && u.hp > 0) {
              counts[u.unitId]++;
            }
          }
          const cds =
            config.playerRole === 'attacker'
              ? engine.attackerAbilityCooldowns
              : engine.defenderAbilityCooldowns;

          setHud({
            elapsed: engine.elapsed,
            remaining: Math.max(0, MATCH_DURATION_SEC - engine.elapsed),
            energy:
              config.playerRole === 'attacker' ? engine.attackerEnergy : engine.defenderEnergy,
            attackerBaseHp: attBase ? Math.max(0, Math.round(attBase.hp)) : 0,
            attackerBaseMaxHp: attBase ? attBase.maxHp : config.attackerMainBaseHp || 2400,
            mainBaseHp: defBase ? Math.max(0, Math.round(defBase.hp)) : 0,
            mainBaseMaxHp: defBase ? defBase.maxHp : config.mainBaseHp,
            kills: engine.kills,
            unitsLost: engine.unitsLost,
            paused: pausedRef.current,
            order:
              config.playerRole === 'attacker' ? engine.attackerOrder : engine.defenderOrder,
            abilityCooldowns: { ...cds },
            unitCounts: counts,
            battleEnded: engine.winner !== null,
            replayEnded: replayDoneNow,
            winner: engine.winner,
          });
        }
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry?.dispose();
          const m = obj.material;
          if (Array.isArray(m)) {
            m.forEach((mat) => {
              if (mat instanceof THREE.MeshBasicMaterial) mat.dispose();
            });
          } else if (m instanceof THREE.MeshBasicMaterial) {
            m.dispose();
          }
        }
      });
      controls.dispose();
      if (composer) composer.dispose();
      warSky.dispose();
      envTex.dispose();
      mats.dispose();
      projGeo.dispose();
      partGeo.dispose();
      shockGeo.dispose();
      flashMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [config, effectiveDuration, isReplay]);

  return (
    <div className="fixed inset-0 bg-[#070B10] select-none overflow-hidden touch-none">
      {/* Full-Viewport Isolated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full touch-none" />

      {/* 2D Projected Health Bar & Floating Damage Overlay (Zero backdrop-filter) */}
      <canvas
        ref={overlayCanvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-10"
      />

      {webglLost && (
        <div className="absolute inset-0 z-30 bg-[#090D12]/95 flex flex-col items-center justify-center p-6 text-center">
          <h3 className="font-display text-2xl font-bold text-amber-400">
            3D Tactical Viewport Paused
          </h3>
          <p className="mt-2 text-sm text-slate-300 max-w-md">
            Graphics context was interrupted. Restore or exit to Command Center.
          </p>
        </div>
      )}

      {/* Top Perimeter HUD (Pointer-events-none wrapper, solid/rgba surfaces only) */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 z-20 px-4 pt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-4 bg-[#0D131C]/92 border border-slate-800 rounded-lg px-3.5 py-2">
          <div>
            <div className="text-[11px] text-slate-400">
              {isMutualPvp
                ? config.playerRole === 'attacker'
                  ? 'You · Blue Team'
                  : 'You · Red Team'
                : 'Attacker'}
            </div>
            <div
              className={`text-sm font-semibold truncate max-w-[140px] ${
                isMutualPvp && config.playerRole === 'defender' ? 'text-rose-400' : 'text-sky-300'
              }`}
            >
              {isMutualPvp ? 'Your Forces' : config.playerRole === 'attacker' ? 'Your Forces' : config.opponentName}
            </div>
          </div>
          <div className="h-6 w-px bg-slate-800" />
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className="text-slate-300">
              Kills <strong className="text-amber-400">{hud.kills}</strong>
            </span>
            <span className="text-slate-300">
              Lost <strong className="text-rose-400">{hud.unitsLost}</strong>
            </span>
          </div>
        </div>

        {/* Center Siege Clock & Citadel Health (Dual Blue vs Red in Mutual PvP) */}
        <div className="pointer-events-auto flex items-center gap-4 bg-[#0D131C]/92 border border-slate-800 rounded-lg px-4 py-2">
          {isMutualPvp && (
            <>
              <div className="w-32 sm:w-40">
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-sky-400 font-semibold truncate">
                    {config.playerRole === 'attacker' ? 'Blue (You)' : 'Blue Base'}
                  </span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {hud.attackerBaseHp}
                  </span>
                </div>
                <div className="h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-sky-400 transition-[width] duration-100"
                    style={{
                      width: `${Math.max(0, Math.min(100, (hud.attackerBaseHp / Math.max(1, hud.attackerBaseMaxHp)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
              <div className="h-7 w-px bg-slate-800" />
            </>
          )}

          <div className="text-center">
            <div className="text-[10px] text-slate-400">
              {isReplay ? 'Replay Time' : 'Siege Clock'}
            </div>
            <div
              className={`text-xl font-mono font-bold tabular-nums leading-tight ${
                !isReplay && hud.remaining <= 60 ? 'text-rose-400' : 'text-slate-100'
              }`}
            >
              {isReplay ? formatClock(hud.elapsed) : formatClock(hud.remaining)}
            </div>
          </div>

          <div className="h-7 w-px bg-slate-800" />

          <div className={isMutualPvp ? 'w-32 sm:w-40' : 'w-40 sm:w-52'}>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-rose-400 font-semibold truncate">
                {isMutualPvp
                  ? config.playerRole === 'defender'
                    ? 'Red (You)'
                    : 'Red Base'
                  : 'Command Citadel'}
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {isMutualPvp ? hud.mainBaseHp : `${hud.mainBaseHp} / ${hud.mainBaseMaxHp}`}
              </span>
            </div>
            <div className="h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
              <div
                className="h-full bg-rose-500 transition-[width] duration-100"
                style={{
                  width: `${Math.max(0, Math.min(100, (hud.mainBaseHp / Math.max(1, hud.mainBaseMaxHp)) * 100))}%`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Right Controls: Camera Presets + Pause + Mute + Exit */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-[#0D131C]/92 border border-slate-800 rounded-lg px-2 py-1.5">
          <div className="hidden md:flex items-center gap-1 pr-1.5 border-r border-slate-800">
            {(
              [
                { id: 'overview', label: 'Valley' },
                { id: 'blue_base', label: 'Blue Base' },
                { id: 'chokes', label: 'Bridges' },
                { id: 'red_base', label: 'Red Base' },
              ] as { id: CameraPresetId; label: string }[]
            ).map((cam) => (
              <button
                key={cam.id}
                onClick={() => selectCameraPreset(cam.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  cameraPreset === cam.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>
          {(isReplay || config.mode === 'bot') && !hud.battleEnded && !hud.replayEnded && (
            <button
              onClick={togglePause}
              title={hud.paused ? 'Resume' : 'Pause'}
              className="p-2 rounded-md hover:bg-slate-800 text-slate-200 transition-colors cursor-pointer"
            >
              {hud.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
          )}
          <button
            onClick={toggleMute}
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-2 rounded-md hover:bg-slate-800 text-slate-200 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            onClick={() => {
              if (config.roomCode) {
                wsClient.send({ type: 'battle:leave', roomCode: config.roomCode });
              }
              onExit();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isReplay || hud.battleEnded
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isReplay ? 'Exit Replay' : hud.battleEnded ? 'Exit Battle' : 'Retreat'}</span>
          </button>
        </div>
      </div>

      {!isReplay && opponentLeft && !hud.battleEnded && (
        <div className="pointer-events-auto absolute top-20 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 bg-[#111720]/95 border border-amber-500/60 rounded-lg px-4 py-2 text-xs text-amber-200">
          <span>Opponent left the battlefield. You can finish destroying their Citadel or exit now.</span>
          <button
            onClick={() => {
              if (config.roomCode) {
                wsClient.send({ type: 'battle:leave', roomCode: config.roomCode });
              }
              onExit();
            }}
            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold cursor-pointer whitespace-nowrap"
          >
            Exit Battle
          </button>
        </div>
      )}

      {isReplay && hud.replayEnded && (
        <div className="pointer-events-auto absolute top-24 left-1/2 -translate-x-1/2 z-20 bg-[#0D131C]/95 border border-amber-500/60 rounded-xl px-6 py-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="text-center sm:text-left">
            <div className="text-xs font-mono text-amber-400">Replay Ended</div>
            <div className="text-base font-display font-bold text-slate-100">
              {hud.winner === 'attacker'
                ? isMutualPvp
                  ? 'Blue Team Victory'
                  : 'Attacker Victory'
                : hud.winner === 'defender'
                  ? isMutualPvp
                    ? 'Red Team Victory'
                    : 'Defender Held Citadel'
                  : 'Playback Complete'}
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleRestartReplay}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Watch Again</span>
            </button>
            <button
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit Replay</span>
            </button>
          </div>
        </div>
      )}

      {hud.paused && !hud.replayEnded && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="bg-[#0D131C]/92 border border-slate-700 px-6 py-3 rounded-lg text-lg font-display font-bold text-amber-400">
            SIMULATION PAUSED
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(1040px,96vw)] transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%+16px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center mb-1.5">
          <button
            onClick={() => setDockCollapsed((c) => !c)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#0D131C]/92 border border-slate-800 text-[11px] font-medium text-slate-300 hover:text-slate-100 cursor-pointer"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Show Controls (H)</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Hide Controls (H)</span>
              </>
            )}
          </button>
        </div>

        {isReplay ? (
          <div className="bg-[#0C1119]/95 border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3">
            <button
              onClick={hud.replayEnded ? handleRestartReplay : togglePause}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {hud.replayEnded ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  <span>Replay</span>
                </>
              ) : hud.paused ? (
                <>
                  <Play className="w-4 h-4" />
                  <span>Play</span>
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4" />
                  <span>Pause</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                const next = replaySpeed === 1 ? 2 : replaySpeed === 2 ? 4 : 1;
                speedRef.current = next;
                setReplaySpeed(next);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>{replaySpeed}x</span>
            </button>

            <div className="flex-1 min-w-[160px] flex items-center gap-3">
              <span className="text-xs font-mono text-slate-400 tabular-nums w-12">
                {formatClock(hud.elapsed)}
              </span>
              <input
                type="range"
                min={0}
                max={effectiveDuration}
                step={0.5}
                value={Math.min(effectiveDuration, hud.elapsed)}
                onChange={(e) => handleScrub(Number(e.target.value))}
                className="flex-1 accent-amber-500 cursor-pointer"
              />
              <span className="text-xs font-mono text-slate-400 tabular-nums w-12 text-right">
                {formatClock(effectiveDuration)}
              </span>
            </div>

            <button
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit Replay</span>
            </button>
          </div>
        ) : (
          <div className="bg-[#0C1119]/95 border border-slate-800 rounded-xl px-4 py-2.5 space-y-2.5">
            {/* Tactical Row: Fort Stance Orders (Hold Fort / Attack / Retreat) + Active Unit Abilities */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
              <div className="flex items-center gap-1 p-1 bg-[#141B25] border border-slate-800 rounded-lg">
                {(
                  [
                    {
                      id: 'hold',
                      label: 'Hold Fort (Z)',
                      icon: Shield,
                      activeCls: 'bg-amber-500 text-slate-950 font-semibold',
                    },
                    {
                      id: 'attack',
                      label: 'Attack (X)',
                      icon: Swords,
                      activeCls: 'bg-sky-400 text-slate-950 font-semibold',
                    },
                    {
                      id: 'retreat',
                      label: 'Retreat (C)',
                      icon: CornerDownLeft,
                      activeCls: 'bg-emerald-400 text-slate-950 font-semibold',
                    },
                  ] as {
                    id: UnitCommandMode;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                    activeCls: string;
                  }[]
                ).map((ord) => {
                  const Icon = ord.icon;
                  return (
                    <button
                      key={ord.id}
                      onClick={() => handleOrder(ord.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        hud.order === ord.id
                          ? ord.activeCls
                          : 'text-slate-300 hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{ord.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                <span className="text-[11px] font-mono text-slate-400 mr-1 whitespace-nowrap">
                  Abilities (Shift+1-6):
                </span>
                {UNIT_ORDER.map((unitId, idx) => {
                  if (!unlockedUnits.includes(unitId)) return null;
                  const cfg = UNIT_CATALOG[unitId];
                  const activeCount = hud.unitCounts[unitId] || 0;
                  const cd = hud.abilityCooldowns[unitId] || 0;
                  const ready = activeCount > 0 && cd <= 0;

                  return (
                    <button
                      key={unitId}
                      onClick={() => handleAbility(unitId)}
                      disabled={!ready}
                      title={`${cfg.ability.name} — ${cfg.ability.summary}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        ready
                          ? 'bg-[#16202e] border-sky-400/70 hover:border-amber-400 text-slate-100 cursor-pointer'
                          : 'bg-[#10161F] border-slate-800/80 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Zap
                        className="w-3 h-3 shrink-0"
                        style={{ color: ready ? cfg.ability.color : '#64748B' }}
                      />
                      <span>{cfg.ability.name.split(' ')[0]}</span>
                      <span className="font-mono tabular-nums text-[10px]">
                        {cd > 0
                          ? `${Math.ceil(cd)}s`
                          : activeCount > 0
                            ? `×${activeCount}`
                            : `[S+${idx + 1}]`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Deployment Row: Energy + Lane Selector + Unit Cards */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <div className="w-40">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-400 font-medium">Energy</span>
                    <span className="font-mono font-semibold text-amber-400 tabular-nums">
                      {hud.energy.toFixed(1)} / {MAX_ENERGY}
                    </span>
                  </div>
                  <div className="grid grid-cols-10 gap-0.5">
                    {Array.from({ length: MAX_ENERGY }).map((_, idx) => {
                      const filled = hud.energy >= idx + 1;
                      const partial = !filled && hud.energy > idx;
                      return (
                        <div
                          key={idx}
                          className={`h-2 rounded-xs ${
                            filled
                              ? 'bg-amber-400'
                              : partial
                                ? 'bg-amber-500/40'
                                : 'bg-slate-800'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#141B25] border border-slate-800 rounded-lg">
                  {(['north', 'center', 'south'] as LaneId[]).map((lane, i) => (
                    <button
                      key={lane}
                      onClick={() => setSelectedLane(lane)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                        selectedLane === lane
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {lane} ({['Q', 'W', 'E'][i]})
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto">
                {UNIT_ORDER.map((unitId, idx) => {
                  const cfg = UNIT_CATALOG[unitId];
                  const isUnlocked = unlockedUnits.includes(unitId);
                  const canAfford = hud.energy >= cfg.energyCost;
                  const disabled = !isUnlocked || !canAfford;

                  return (
                    <button
                      key={unitId}
                      onClick={() => handleSpawn(unitId)}
                      disabled={disabled}
                      title={`${cfg.name} (${cfg.energyCost} Energy) - ${cfg.strengths}`}
                      className={`relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors whitespace-nowrap shrink-0 ${
                        disabled
                          ? 'bg-[#10161F] border-slate-800/70 opacity-45 cursor-not-allowed'
                          : 'bg-[#151D28] border-slate-700 hover:border-amber-400 cursor-pointer'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-md overflow-hidden border border-slate-700/80 shrink-0 bg-[#0B1017]">
                        <UnitPortrait unitId={unitId} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 leading-tight">
                          {cfg.name.split(' ')[0]}
                        </div>
                        <div className="text-[11px] font-mono text-amber-400 tabular-nums">
                          {isUnlocked ? `${cfg.energyCost}E · [${idx + 1}]` : 'Locked'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Expand Toggle when Collapsed */}
      {dockCollapsed && (
        <button
          onClick={() => setDockCollapsed(false)}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#0D131C]/92 border border-slate-800 text-xs font-medium text-slate-200 hover:border-amber-400 cursor-pointer"
        >
          <ChevronUp className="w-3.5 h-3.5" />
          <span>Show Controls (H)</span>
        </button>
      )}
    </div>
  );
};
