import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';

import { createBulletTrainSceneObjects } from './trainModel.js';
import { createLightingRig, LIGHTING_PRESETS } from './lighting.js';

const CAMERA_PRESETS = {
  hero: {
    pos: [24.5, 5.2, 11.8],
    target: [4.5, 1.9, 0],
  },
  nose: {
    pos: [23.8, 2.55, 5.8],
    target: [13.2, 1.75, 0],
  },
  side: {
    pos: [1.5, 3.0, 24.5],
    target: [0.5, 2.0, 0],
  },
  roof: {
    pos: [-4.2, 6.9, 6.2],
    target: [-10.8, 4.15, 0],
  },
  bogie: {
    pos: [11.2, 0.92, 4.15],
    target: [7.6, 0.52, 0],
  },
  cockpit: {
    pos: [15.4, 3.7, 3.3],
    target: [11.2, 2.95, 0],
  },
};

function setLoaderProgress(pct, text) {
  const fill = document.getElementById('loader-fill');
  const status = document.getElementById('loader-status');
  if (fill) fill.style.width = `${pct}%`;
  if (status) status.textContent = text;
}

async function init() {
  const container = document.getElementById('canvas-container');
  setLoaderProgress(28, 'Initializing WebGL PBR renderer...');

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / window.innerHeight,
    0.1,
    400
  );
  camera.position.set(...CAMERA_PRESETS.hero.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 2.8;
  controls.maxDistance = 58;
  controls.maxPolarAngle = Math.PI * 0.51;
  controls.target.set(...CAMERA_PRESETS.hero.target);
  controls.update();

  // Yield briefly so loader paint updates cleanly
  await new Promise((r) => setTimeout(r, 30));
  setLoaderProgress(58, 'Sculpting aerodynamic fuselage & PBR textures...');

  const {
    trainGroup,
    trackData,
    wheelRegistry,
    headlightState,
    materials,
    textures,
  } = createBulletTrainSceneObjects();

  scene.add(trackData.envGroup);
  trainGroup.name = 'Shinkansen_X700S';
  scene.add(trainGroup);

  setLoaderProgress(82, 'Baking HDR environment & lighting rig...');
  const lightingRig = createLightingRig(scene, renderer);

  // Post-processing pipeline (RenderPass -> UnrealBloom -> ACES OutputPass)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.34,
    0.45,
    0.88
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // State
  const state = {
    speedKmh: 320,
    headlightsOn: true,
    cabinOn: true,
    autoOrbit: false,
    bloomOn: true,
    lightingKey: 'golden',
    currentPreset: LIGHTING_PRESETS.golden,
    camAnim: null,
    exporting: false,
  };

  function syncLightsAndEmissives() {
    const p = state.currentPreset;
    const hlMult = state.headlightsOn ? p.headlightBoost : 0;
    for (const spot of headlightState.spots) {
      spot.intensity = 38 * hlMult;
    }
    for (const cone of headlightState.cones) {
      cone.visible = state.headlightsOn && state.lightingKey !== 'daylight';
    }
    materials.headlightEmissive.emissiveIntensity = state.headlightsOn ? 4.5 * Math.max(0.6, hlMult) : 0.05;
    materials.drlEmissive.emissiveIntensity = state.headlightsOn ? 3.2 : 0.08;
    materials.cabinInterior.emissiveIntensity = state.cabinOn ? p.cabinGlow : 0.0;
    bloomPass.strength = state.bloomOn ? p.bloomStrength : 0.0;
  }

  function applyLighting(key) {
    state.lightingKey = key;
    state.currentPreset = lightingRig.applyPreset(key);
    syncLightsAndEmissives();

    const readout = document.getElementById('lighting-readout');
    if (readout) readout.textContent = state.currentPreset.label;
  }

  applyLighting('golden');
  setLoaderProgress(100, 'Ready');

  setTimeout(() => {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) overlay.classList.add('hidden');
  }, 220);

  // Camera smooth transition helper
  function moveCameraTo(presetKey) {
    const preset = CAMERA_PRESETS[presetKey];
    if (!preset) return;
    state.camAnim = {
      startPos: camera.position.clone(),
      endPos: new THREE.Vector3(...preset.pos),
      startTarget: controls.target.clone(),
      endTarget: new THREE.Vector3(...preset.target),
      progress: 0,
      duration: 0.9,
    };
  }

  controls.addEventListener('start', () => {
    // Cancel camera tween if user grabs the viewport
    state.camAnim = null;
  });

  // Wire UI controls
  const camButtons = document.querySelectorAll('#camera-buttons .hud-btn');
  camButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      camButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      moveCameraTo(btn.dataset.cam);
    });
  });

  const lightButtons = document.querySelectorAll('#lighting-buttons .hud-btn');
  lightButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      lightButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      applyLighting(btn.dataset.light);
    });
  });

  const speedSlider = document.getElementById('speed-slider');
  const speedReadout = document.getElementById('speed-readout');
  speedSlider?.addEventListener('input', (e) => {
    state.speedKmh = Number(e.target.value);
    if (speedReadout) {
      speedReadout.innerHTML = `${state.speedKmh} <small>km/h</small>`;
    }
  });

  const bindToggle = (id, key, onChange) => {
    const el = document.getElementById(id);
    el?.addEventListener('click', () => {
      state[key] = !state[key];
      el.classList.toggle('active', state[key]);
      onChange?.(state[key]);
    });
  };

  bindToggle('btn-headlights', 'headlightsOn', syncLightsAndEmissives);
  bindToggle('btn-cabin', 'cabinOn', syncLightsAndEmissives);
  bindToggle('btn-orbit', 'autoOrbit', (val) => {
    controls.autoRotate = val;
    controls.autoRotateSpeed = 0.85;
  });
  bindToggle('btn-bloom', 'bloomOn', syncLightsAndEmissives);

  const hudPanel = document.getElementById('hud-panel');
  const toggleHudBtn = document.getElementById('toggle-hud');
  toggleHudBtn?.addEventListener('click', () => {
    hudPanel?.classList.toggle('collapsed');
  });

  // 3D Model Export (.GLB and .OBJ)
  const exportStatusEl = document.getElementById('export-status');
  const exportButtons = [
    document.getElementById('btn-download-header'),
    document.getElementById('btn-export-glb'),
    document.getElementById('btn-export-obj'),
  ].filter(Boolean);

  function setExportBusy(busy, message) {
    state.exporting = busy;
    for (const btn of exportButtons) btn.disabled = busy;
    if (exportStatusEl && message) exportStatusEl.textContent = message;
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function withCleanTrainForExport(task) {
    const savedY = trainGroup.position.y;
    const savedRotX = trainGroup.rotation.x;
    const detachedNodes = [];

    const detach = (obj) => {
      if (obj?.parent) {
        detachedNodes.push({ obj, parent: obj.parent });
        obj.parent.remove(obj);
      }
    };

    trainGroup.position.y = 0;
    trainGroup.rotation.x = 0;
    trainGroup.updateMatrixWorld(true);

    for (const cone of headlightState.cones) {
      detach(cone);
    }
    for (const spot of headlightState.spots) {
      detach(spot);
      detach(spot.target);
    }

    try {
      return await task();
    } finally {
      for (const { obj, parent } of detachedNodes) {
        parent.add(obj);
      }
      trainGroup.position.y = savedY;
      trainGroup.rotation.x = savedRotX;
      syncLightsAndEmissives();
    }
  }

  async function exportModel(format) {
    if (state.exporting) return;
    const label = format.toUpperCase();
    setExportBusy(true, `Generating .${label} package...`);
    // Yield a frame so UI disables and status text paints
    await new Promise((r) => requestAnimationFrame(r));

    try {
      let blob;
      let filename;
      if (format === 'glb') {
        const exporter = new GLTFExporter();
        const arrayBuffer = await withCleanTrainForExport(() =>
          exporter.parseAsync(trainGroup, { binary: true, onlyVisible: true })
        );
        blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' });
        filename = 'shinkansen-x700s.glb';
      } else {
        const exporter = new OBJExporter();
        const objText = await withCleanTrainForExport(() => exporter.parse(trainGroup));
        blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
        filename = 'shinkansen-x700s.obj';
      }

      triggerBlobDownload(blob, filename);
      const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
      setExportBusy(false, `Downloaded ${filename} (${sizeMb} MB)`);
    } catch (err) {
      console.error(`Failed to export ${label}:`, err);
      setExportBusy(false, `Export failed: ${err?.message || 'Unknown error'}`);
    }
  }

  document.getElementById('btn-download-header')?.addEventListener('click', () => exportModel('glb'));
  document.getElementById('btn-export-glb')?.addEventListener('click', () => exportModel('glb'));
  document.getElementById('btn-export-obj')?.addEventListener('click', () => exportModel('obj'));

  if (new URLSearchParams(window.location.search).get('download') === 'glb') {
    setTimeout(() => exportModel('glb'), 400);
  }

  // Keyboard shortcuts
  const camKeys = ['hero', 'nose', 'side', 'roof', 'bogie', 'cockpit'];
  window.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') {
      hudPanel?.classList.toggle('collapsed');
    } else if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      const key = camKeys[idx];
      if (key) {
        camButtons.forEach((b) => b.classList.toggle('active', b.dataset.cam === key));
        moveCameraTo(key);
      }
    }
  });

  // Resize handler
  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  });

  // Animation loop
  const clock = new THREE.Clock();
  const sleeperDummy = new THREE.Object3D();
  let trackOffset = 0;
  let elapsed = 0;

  const {
    sleeperInstanced,
    sleeperSpacing,
    sleeperCount,
    trackLength,
    gantries,
    gantrySpacing,
  } = trackData;
  const gantrySpan = gantries.length * gantrySpacing;

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    // 1. Smooth camera preset transition
    if (state.camAnim) {
      state.camAnim.progress += dt / state.camAnim.duration;
      const t = Math.min(state.camAnim.progress, 1);
      // Cubic ease-in-out
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      camera.position.lerpVectors(state.camAnim.startPos, state.camAnim.endPos, ease);
      controls.target.lerpVectors(state.camAnim.startTarget, state.camAnim.endTarget, ease);
      if (t >= 1) state.camAnim = null;
    }

    // 2. High-speed motion simulation
    const mps = state.speedKmh / 3.6;
    if (mps > 0.01) {
      const dist = mps * dt;
      trackOffset += dist;

      // Rotate all bogie axles
      const wheelRot = dist / 0.43;
      for (const axle of wheelRegistry) {
        axle.rotation.z -= wheelRot;
      }

      // Scroll viaduct & ballast textures backward relative to forward (+X) motion
      const uvStep = dist / 6.0;
      textures.ballast.map.offset.x = (textures.ballast.map.offset.x + uvStep) % 1;
      textures.ballast.normalMap.offset.x = textures.ballast.map.offset.x;
      textures.concrete.map.offset.x = (textures.concrete.map.offset.x + uvStep * 0.75) % 1;
      textures.concrete.normalMap.offset.x = textures.concrete.map.offset.x;
      textures.concrete.roughnessMap.offset.x = textures.concrete.map.offset.x;
      textures.railHead.map.offset.x = (textures.railHead.map.offset.x + uvStep * 0.5) % 1;

      // Scroll instanced sleepers modulo spacing
      const modSleeper = trackOffset % sleeperSpacing;
      for (let i = 0; i < sleeperCount; i++) {
        const sx = -trackLength * 0.5 + i * sleeperSpacing - modSleeper;
        sleeperDummy.position.set(sx, -0.18, 0);
        sleeperDummy.updateMatrix();
        sleeperInstanced.setMatrixAt(i, sleeperDummy.matrix);
      }
      sleeperInstanced.instanceMatrix.needsUpdate = true;

      // Scroll overhead catenary gantry portals
      for (const gantry of gantries) {
        gantry.position.x -= dist;
        if (gantry.position.x < -gantrySpan * 0.5) {
          gantry.position.x += gantrySpan;
        }
      }

      // Subtle high-speed suspension micro-oscillation
      if (!state.exporting) {
        const speedRatio = state.speedKmh / 360;
        trainGroup.position.y = Math.sin(elapsed * 16) * 0.0028 * speedRatio;
        trainGroup.rotation.x = Math.sin(elapsed * 7.5) * 0.0012 * speedRatio;
      }
    } else if (!state.exporting) {
      trainGroup.position.y = 0;
      trainGroup.rotation.x = 0;
    }

    controls.update();
    composer.render();
  }

  animate();
}

init();
