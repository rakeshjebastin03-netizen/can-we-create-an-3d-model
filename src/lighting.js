import * as THREE from 'three';

export const LIGHTING_PRESETS = {
  golden: {
    label: 'Golden Hour',
    skyTop: 0x162447,
    skyMid: 0x5c3c6b,
    skyHorizon: 0xf48c52,
    fogColor: 0x3b2c3d,
    fogDensity: 0.0065,
    sunColor: 0xffb36b,
    sunIntensity: 3.6,
    sunPos: [28, 11, 22],
    hemiSky: 0xffcfa3,
    hemiGround: 0x262233,
    hemiIntensity: 1.05,
    rimColor: 0x60a5fa,
    rimIntensity: 2.2,
    rimPos: [-22, 9, -18],
    exposure: 1.12,
    bloomStrength: 0.34,
    headlightBoost: 1.0,
    cabinGlow: 1.1,
    iblMode: 'golden',
  },
  daylight: {
    label: 'Crisp Daylight',
    skyTop: 0x1d6fa5,
    skyMid: 0x6cb4e8,
    skyHorizon: 0xdbeeff,
    fogColor: 0xb6d6ef,
    fogDensity: 0.0045,
    sunColor: 0xfff7e6,
    sunIntensity: 3.9,
    sunPos: [24, 28, 18],
    hemiSky: 0xc2e2ff,
    hemiGround: 0x4b5563,
    hemiIntensity: 1.25,
    rimColor: 0xbae6fd,
    rimIntensity: 1.3,
    rimPos: [-24, 12, -16],
    exposure: 1.02,
    bloomStrength: 0.18,
    headlightBoost: 0.45,
    cabinGlow: 0.35,
    iblMode: 'daylight',
  },
  twilight: {
    label: 'Twilight Neon',
    skyTop: 0x050914,
    skyMid: 0x101d3b,
    skyHorizon: 0x1e3a5f,
    fogColor: 0x0b1326,
    fogDensity: 0.0085,
    sunColor: 0x93c5fd,
    sunIntensity: 1.75,
    sunPos: [18, 16, 20],
    hemiSky: 0x38bdf8,
    hemiGround: 0x111827,
    hemiIntensity: 0.72,
    rimColor: 0xf59e0b,
    rimIntensity: 2.8,
    rimPos: [-20, 7, -15],
    exposure: 1.18,
    bloomStrength: 0.48,
    headlightBoost: 1.45,
    cabinGlow: 1.65,
    iblMode: 'twilight',
  },
  studio: {
    label: 'Showroom Studio',
    skyTop: 0x0d121b,
    skyMid: 0x172030,
    skyHorizon: 0x263348,
    fogColor: 0x121925,
    fogDensity: 0.006,
    sunColor: 0xffffff,
    sunIntensity: 3.2,
    sunPos: [16, 22, 18],
    hemiSky: 0xe2e8f0,
    hemiGround: 0x1e293b,
    hemiIntensity: 1.1,
    rimColor: 0x38bdf8,
    rimIntensity: 2.5,
    rimPos: [-22, 10, -18],
    exposure: 1.08,
    bloomStrength: 0.28,
    headlightBoost: 0.85,
    cabinGlow: 0.9,
    iblMode: 'studio',
  },
};

/**
 * Builds a high-contrast virtual softbox & sky dome and bakes it with PMREMGenerator
 * so clearcoat paint, chrome, and curved glass receive studio-grade reflections.
 */
function buildProceduralEnvironmentMap(renderer, preset) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Base gradient sphere
  const sphereGeo = new THREE.SphereGeometry(50, 32, 24);
  const sphereMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTop: { value: new THREE.Color(preset.skyTop) },
      uMid: { value: new THREE.Color(preset.skyMid) },
      uBot: { value: new THREE.Color(preset.skyHorizon) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uBot;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        vec3 col = mix(uBot, uMid, smoothstep(-0.15, 0.25, h));
        col = mix(col, uTop, smoothstep(0.25, 0.85, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(sphereGeo, sphereMat));

  // Automotive/aerospace overhead longitudinal softbox ribbons for sleek specular streaks
  const addSoftbox = (w, h, pos, rot, colorHex, intensity) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    envScene.add(mesh);
  };

  if (preset.iblMode === 'studio') {
    addSoftbox(44, 5.5, [0, 18, 9], [Math.PI * 0.42, 0, 0], 0xffffff, 5.5);
    addSoftbox(44, 4.5, [0, 18, -9], [-Math.PI * 0.42, 0, 0], 0xdbeafe, 4.5);
    addSoftbox(36, 2.8, [0, 4, 24], [0, 0, 0], 0x93c5fd, 2.4);
    addSoftbox(14, 6.0, [24, 9, 0], [0, -Math.PI * 0.5, 0], 0xfef3c7, 3.8);
  } else if (preset.iblMode === 'golden') {
    addSoftbox(48, 5.0, [0, 20, 6], [Math.PI * 0.45, 0, 0], 0xffe4c4, 3.2);
    addSoftbox(26, 8.0, [24, 5, 16], [0, -Math.PI * 0.35, 0], 0xff9f43, 6.5);
    addSoftbox(34, 4.0, [-18, 12, -18], [0, Math.PI * 0.25, 0], 0x60a5fa, 2.2);
  } else if (preset.iblMode === 'twilight') {
    addSoftbox(42, 3.2, [0, 17, 10], [Math.PI * 0.4, 0, 0], 0x38bdf8, 3.6);
    addSoftbox(42, 2.4, [0, 15, -10], [-Math.PI * 0.4, 0, 0], 0xf59e0b, 2.8);
    addSoftbox(30, 1.5, [0, 2.5, 22], [0, 0, 0], 0x0ea5e9, 2.2);
  } else {
    // Daylight sky + bright sun disc + soft cloud ribbons
    addSoftbox(48, 8.0, [0, 22, 4], [Math.PI * 0.48, 0, 0], 0xffffff, 4.2);
    addSoftbox(12, 12.0, [20, 24, 15], [Math.PI * 0.25, -Math.PI * 0.25, 0], 0xfff8e7, 8.0);
  }

  const renderTarget = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  sphereGeo.dispose();
  sphereMat.dispose();

  return renderTarget;
}

/**
 * Creates the visible sky dome, directional sun/key light, fill hemisphere light,
 * rim light, and tracks environment map lifecycle.
 */
export function createLightingRig(scene, renderer) {
  const skyGeo = new THREE.SphereGeometry(240, 32, 24);
  const skyUniforms = {
    uTop: { value: new THREE.Color(0x162447) },
    uMid: { value: new THREE.Color(0x5c3c6b) },
    uHorizon: { value: new THREE.Color(0xf48c52) },
    uSunDir: { value: new THREE.Vector3(1, 0.4, 0.7).normalize() },
    uSunColor: { value: new THREE.Color(0xffb36b) },
    uSunGlow: { value: 0.65 },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.04, 0.24, h));
        col = mix(col, uTop, smoothstep(0.24, 0.85, h));
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmt, 24.0) * 0.55 * uSunGlow;
        col += uSunColor * pow(sunAmt, 280.0) * 1.4 * uSunGlow;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Key directional light (Sun / Studio Key)
  const sunLight = new THREE.DirectionalLight(0xffb36b, 3.6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 95;
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 14;
  sunLight.shadow.camera.bottom = -10;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);

  // Hemisphere sky/ground bounce fill
  const hemiLight = new THREE.HemisphereLight(0xffcfa3, 0x262233, 1.05);
  scene.add(hemiLight);

  // Cool rim / kicker light to carve out nose contour & roof silhouette
  const rimLight = new THREE.DirectionalLight(0x60a5fa, 2.2);
  scene.add(rimLight);

  // Subtle under-bogie track bounce light so wheels & brake discs stay legible
  const underFill = new THREE.PointLight(0xf59e0b, 3.0, 26, 1.5);
  underFill.position.set(6, 0.3, 3.2);
  scene.add(underFill);

  const fog = new THREE.FogExp2(0x3b2c3d, 0.0065);
  scene.fog = fog;

  let currentEnvTarget = null;

  function applyPreset(key) {
    const p = LIGHTING_PRESETS[key] || LIGHTING_PRESETS.golden;

    skyUniforms.uTop.value.setHex(p.skyTop);
    skyUniforms.uMid.value.setHex(p.skyMid);
    skyUniforms.uHorizon.value.setHex(p.skyHorizon);
    skyUniforms.uSunColor.value.setHex(p.sunColor);
    skyUniforms.uSunDir.value.set(...p.sunPos).normalize();
    skyUniforms.uSunGlow.value = key === 'studio' ? 0.12 : key === 'twilight' ? 0.3 : 0.85;

    fog.color.setHex(p.fogColor);
    fog.density = p.fogDensity;

    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    sunLight.position.set(...p.sunPos);

    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;

    rimLight.color.setHex(p.rimColor);
    rimLight.intensity = p.rimIntensity;
    rimLight.position.set(...p.rimPos);

    underFill.intensity = key === 'twilight' ? 5.5 : 2.2;

    renderer.toneMappingExposure = p.exposure;

    if (currentEnvTarget) {
      currentEnvTarget.dispose();
    }
    currentEnvTarget = buildProceduralEnvironmentMap(renderer, p);
    scene.environment = currentEnvTarget.texture;

    return p;
  }

  return {
    applyPreset,
    sunLight,
    hemiLight,
    rimLight,
  };
}
