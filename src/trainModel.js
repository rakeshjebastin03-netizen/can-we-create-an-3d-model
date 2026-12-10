import * as THREE from 'three';
import {
  createFuselageTextures,
  createBrushedMetalTextures,
  createCarbonTextures,
  createCabinWindowTextures,
  createConcreteTextures,
  createBallastTextures,
} from './textures.js';

/**
 * Evaluates the base cross-section half-width and vertical height for a normalized
 * perimeter parameter s in [0, 1] (0 = lower skirt edge, 1 = roof crown).
 */
function sampleBaseCrossSection(s) {
  // Lower skirt (0..0.18) -> lower tumblehome (0.18..0.42) -> window belt (0.42..0.72) -> roof shoulder & crown (0.72..1.0)
  const halfWidthMax = 1.68;
  const yMin = 0.62;
  const yMax = 3.62;

  let z;
  let y;

  if (s < 0.16) {
    // Lower aero skirt tucking slightly inward toward bottom
    const u = s / 0.16;
    z = THREE.MathUtils.lerp(1.42, 1.63, Math.sin(u * Math.PI * 0.5));
    y = THREE.MathUtils.lerp(yMin, 1.05, u);
  } else if (s < 0.52) {
    // Main side wall subtly bulging to max width
    const u = (s - 0.16) / 0.36;
    z = THREE.MathUtils.lerp(1.63, halfWidthMax, Math.sin(u * Math.PI * 0.5));
    y = THREE.MathUtils.lerp(1.05, 2.38, u);
  } else {
    // Smooth shoulder & pressurized elliptical roof crown
    const u = (s - 0.52) / 0.48;
    const angle = u * Math.PI * 0.5;
    z = halfWidthMax * Math.cos(angle);
    y = 2.38 + (yMax - 2.38) * Math.sin(angle);
  }

  return { z, y };
}

/**
 * Evaluates the smooth outer aerodynamic nose profile at t in [0, 1]
 * (t = 0 joins seamlessly to the main carbody; t = 1 is the duckbill nose tip).
 */
function evaluateOuterNose(t, s) {
  const base = sampleBaseCrossSection(s);

  // Longitudinal width taper: stays fuller for duckbill wing, rounds smoothly at tip
  const wScale = Math.max(0.015, Math.pow(1 - Math.pow(t, 2.05), 0.56));

  // Duckbill belly: hugs the rails, sweeps slightly up at the very tip
  const yBottom = 0.62 + 0.25 * Math.pow(t, 3.0);

  // Iconic double-cusp roof curve: smooth drop + raised cockpit canopy blister + sleek nose bevel
  const baseTop = 3.62 - 2.66 * Math.pow(t, 1.28);
  const canopyBump = 0.21 * Math.exp(-Math.pow((t - 0.24) / 0.13, 2));
  const noseDip = -0.14 * Math.exp(-Math.pow((t - 0.55) / 0.18, 2));
  let yTop = Math.max(yBottom + 0.16, baseTop + canopyBump + noseDip);

  // Signature Shinkansen "Aero Double-Wing" sculpted fender ridges along shoulders (s ~ 0.62..0.88)
  const shoulderBell = Math.exp(-Math.pow((s - 0.72) / 0.16, 2));
  const ridgeEnvelope = Math.sin(Math.PI * THREE.MathUtils.clamp((t - 0.34) / 0.56, 0, 1));
  const fenderLift = 0.13 * shoulderBell * ridgeEnvelope;

  // Map base normalized height onto [yBottom, yTop]
  const hNorm = (base.y - 0.62) / (3.62 - 0.62);
  // Flatten cross-section subtly toward the duckbill tip
  const flattenPower = THREE.MathUtils.lerp(1.0, 0.72, Math.pow(t, 1.4));
  const mappedY = yBottom + (yTop - yBottom) * Math.pow(hNorm, flattenPower) + fenderLift;

  // Center-valley sculpt ahead of the cockpit (t ~ 0.45..0.85, near s ~ 0.92..1.0)
  const centerValley =
    -0.065 *
    Math.exp(-Math.pow((s - 1.0) / 0.12, 2)) *
    Math.sin(Math.PI * THREE.MathUtils.clamp((t - 0.38) / 0.5, 0, 1));

  return {
    z: base.z * wScale,
    y: mappedY + centerValley,
  };
}

/**
 * Evaluates the fuselage nose skin including a real recessed cockpit well
 * underneath the flush outer glass canopy.
 */
function evaluateNoseSection(t, s) {
  const outer = evaluateOuterNose(t, s);

  // Smooth cockpit tub recess under the canopy (t in [0.17, 0.36], s > 0.69)
  const tWell = THREE.MathUtils.smoothstep(t, 0.17, 0.21) * (1 - THREE.MathUtils.smoothstep(t, 0.32, 0.36));
  const sWell = THREE.MathUtils.smoothstep(s, 0.68, 0.76);
  const recess = 0.36 * tWell * sWell;

  return {
    z: outer.z * (1 - 0.08 * tWell * sWell),
    y: outer.y - recess,
  };
}

/**
 * Generates a continuous, watertight lofted BufferGeometry for either a straight body section
 * or the aerodynamic nose section, with seamless centerline normals and symmetric UVs.
 */
function buildLoftedCarShell({
  xStart,
  xEnd,
  xSegments,
  sSegments = 28,
  isNose = false,
  uStart = 0,
  uEnd = 1,
}) {
  const cols = sSegments * 2 + 1; // -Z bottom -> roof crown -> +Z bottom
  const rows = xSegments + 1;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let ix = 0; ix < rows; ix++) {
    const t = ix / xSegments;
    const x = THREE.MathUtils.lerp(xStart, xEnd, t);
    const u = THREE.MathUtils.lerp(uStart, uEnd, t);

    for (let ik = 0; ik < cols; ik++) {
      const side = ik <= sSegments ? -1 : 1;
      const s = 1 - Math.abs(ik - sSegments) / sSegments; // 0 at bottom skirt, 1 at roof crown

      const pt = isNose ? evaluateNoseSection(t, s) : sampleBaseCrossSection(s);
      const z = ik === sSegments ? 0 : side * pt.z;
      const y = pt.y;

      positions.push(x, y, z);
      uvs.push(u, s);
    }
  }

  for (let ix = 0; ix < xSegments; ix++) {
    for (let ik = 0; ik < cols - 1; ik++) {
      const a = ix * cols + ik;
      const b = (ix + 1) * cols + ik;
      const c = (ix + 1) * cols + (ik + 1);
      const d = ix * cols + (ik + 1);

      // Outward-facing CCW winding
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Close nose tip cap or rear bulkhead + flat underbody floor
  if (isNose) {
    // Small rounded nose tip cap
    const tipCenterIdx = positions.length / 3;
    const tipPt = evaluateNoseSection(1, 0.45);
    positions.push(xEnd + 0.09, tipPt.y, 0);
    uvs.push(uEnd, 0.45);

    const lastRow = xSegments * cols;
    for (let ik = 0; ik < cols - 1; ik++) {
      indices.push(lastRow + ik, lastRow + ik + 1, tipCenterIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates the sculpted flush-mounted curved cockpit windshield canopy mesh
 * directly matching evaluateNoseSection over t in [0.16, 0.37].
 */
function buildCockpitCanopyGeometry() {
  const tStart = 0.165;
  const tEnd = 0.365;
  const sMin = 0.66;
  const xStart = 8.5;
  const xEnd = 19.5;

  const tSegs = 16;
  const sSegs = 12;
  const cols = sSegs * 2 + 1;

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let it = 0; it <= tSegs; it++) {
    const uT = it / tSegs;
    const t = THREE.MathUtils.lerp(tStart, tEnd, uT);
    const x = THREE.MathUtils.lerp(xStart, xEnd, t);

    // Taper side wrap near front & rear corners of canopy
    const cornerTaper = Math.sin(uT * Math.PI);
    const localSMin = THREE.MathUtils.lerp(0.84, sMin, Math.pow(cornerTaper, 0.45));

    for (let ik = 0; ik <= sSegs * 2; ik++) {
      const side = ik <= sSegs ? -1 : 1;
      const frac = 1 - Math.abs(ik - sSegs) / sSegs; // 0 at edge, 1 at center
      const s = THREE.MathUtils.lerp(localSMin, 1.0, frac);

      const pt = evaluateOuterNose(t, s);
      // Flush canopy aligned tightly to outer aerodynamic mold line
      const offset = 0.012;
      const z = ik === sSegs ? 0 : side * (pt.z + offset * 0.5);
      const y = pt.y + offset;

      positions.push(x, y, z);
      uvs.push(uT, frac);
    }
  }

  for (let it = 0; it < tSegs; it++) {
    for (let ik = 0; ik < cols - 1; ik++) {
      const a = it * cols + ik;
      const b = (it + 1) * cols + ik;
      const c = (it + 1) * cols + (ik + 1);
      const d = it * cols + (ik + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds one detailed high-speed articulated bogie (2 axles, 4 flanged wheels, brake discs,
 * primary springs, axleboxes, and frame) centered at local (0, 0, 0) with rail top at y = 0.
 */
function createBogieAssembly(materials, wheelRegistry) {
  const bogie = new THREE.Group();
  const wheelRadius = 0.43;
  const trackHalf = 0.74;
  const axleOffsets = [-1.25, 1.25];

  // Side frames
  const frameGeo = new THREE.BoxGeometry(3.15, 0.22, 0.16);
  for (const side of [-1, 1]) {
    const sideFrame = new THREE.Mesh(frameGeo, materials.carbonDark);
    sideFrame.position.set(0, wheelRadius + 0.12, side * (trackHalf + 0.24));
    sideFrame.castShadow = true;
    sideFrame.receiveShadow = true;
    bogie.add(sideFrame);

    // Yaw damper cylinder
    const damper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.85, 12),
      materials.brushedMetal
    );
    damper.rotation.z = Math.PI * 0.5;
    damper.position.set(0, wheelRadius + 0.14, side * (trackHalf + 0.34));
    bogie.add(damper);
  }

  // Center bolster & traction motor housing
  const bolster = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.28, 1.92),
    materials.darkMetal
  );
  bolster.position.set(0, wheelRadius + 0.18, 0);
  bolster.castShadow = true;
  bogie.add(bolster);

  // Axles + wheels + brake discs + coil springs
  const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.125, 32);
  wheelGeo.rotateX(Math.PI * 0.5);

  const flangeGeo = new THREE.CylinderGeometry(wheelRadius + 0.032, wheelRadius + 0.032, 0.028, 32);
  flangeGeo.rotateX(Math.PI * 0.5);

  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, 0.14, 24);
  discGeo.rotateX(Math.PI * 0.5);

  const axleGeo = new THREE.CylinderGeometry(0.085, 0.085, trackHalf * 2 + 0.46, 16);
  axleGeo.rotateX(Math.PI * 0.5);

  const springGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.22, 12);

  for (const ax of axleOffsets) {
    const axleGroup = new THREE.Group();
    axleGroup.position.set(ax, wheelRadius, 0);

    const axle = new THREE.Mesh(axleGeo, materials.darkMetal);
    axleGroup.add(axle);

    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(wheelGeo, materials.brushedMetal);
      wheel.position.z = side * trackHalf;
      wheel.castShadow = true;
      axleGroup.add(wheel);

      const flange = new THREE.Mesh(flangeGeo, materials.brushedMetal);
      flange.position.z = side * (trackHalf - 0.068);
      axleGroup.add(flange);

      const disc = new THREE.Mesh(discGeo, materials.stainless);
      disc.position.z = side * (trackHalf - 0.02);
      axleGroup.add(disc);
    }

    bogie.add(axleGroup);
    wheelRegistry.push(axleGroup);

    // Axleboxes & primary springs
    for (const side of [-1, 1]) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.2, 0.18),
        materials.darkMetal
      );
      box.position.set(ax, wheelRadius, side * (trackHalf + 0.24));
      bogie.add(box);

      const spring = new THREE.Mesh(springGeo, materials.accentCoil);
      spring.position.set(ax, wheelRadius + 0.14, side * (trackHalf + 0.24));
      bogie.add(spring);
    }
  }

  return bogie;
}

/**
 * Builds a detailed single-arm high-speed pantograph assembly with acoustic shields & insulators.
 */
function createPantographAssembly(materials) {
  const group = new THREE.Group();

  // Acoustic noise-reduction side shields (aerodynamic curved fins)
  const shieldShape = new THREE.Shape();
  shieldShape.moveTo(-1.35, 0);
  shieldShape.lineTo(-0.95, 0.44);
  shieldShape.lineTo(0.95, 0.44);
  shieldShape.lineTo(1.35, 0);
  shieldShape.closePath();

  const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });

  for (const side of [-1, 1]) {
    const shield = new THREE.Mesh(shieldGeo, materials.fuselage);
    shield.position.set(0, -0.02, side * 0.92 - 0.027);
    shield.castShadow = true;
    group.add(shield);
  }

  // Base support frame & 4 ceramic insulators
  const baseFrame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.85), materials.darkMetal);
  baseFrame.position.y = 0.08;
  group.add(baseFrame);

  const insulatorGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.14, 16);
  for (const ix of [-0.42, 0.42]) {
    for (const iz of [-0.34, 0.34]) {
      const ins = new THREE.Mesh(insulatorGeo, materials.ceramic);
      ins.position.set(ix, 0.02, iz);
      group.add(ins);
    }
  }

  // Lower articulated arm (angled backward & upward)
  const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.055, 0.075), materials.brushedMetal);
  lowerArm.position.set(-0.34, 0.4, 0);
  lowerArm.rotation.z = -0.58;
  lowerArm.castShadow = true;
  group.add(lowerArm);

  // Upper articulated arm (angled forward & upward to contact wire at y ~ 1.28 local)
  const upperArm = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.042, 0.055), materials.brushedMetal);
  upperArm.position.set(-0.32, 0.94, 0);
  upperArm.rotation.z = 0.52;
  upperArm.castShadow = true;
  group.add(upperArm);

  // Elbow joint cylinder
  const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 16), materials.darkMetal);
  elbow.rotation.x = Math.PI * 0.5;
  elbow.position.set(-0.84, 0.68, 0);
  group.add(elbow);

  // Collector head bow & twin carbon contact strips
  const headBase = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 1.38), materials.brushedMetal);
  headBase.position.set(0.18, 1.22, 0);
  headBase.castShadow = true;
  group.add(headBase);

  for (const offset of [-0.07, 0.07]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 1.15), materials.carbonDark);
    strip.position.set(0.18 + offset, 1.25, 0);
    group.add(strip);
  }

  // Curved collector horns
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.24), materials.accentGold);
    horn.position.set(0.18, 1.18, side * 0.78);
    horn.rotation.x = side * 0.35;
    group.add(horn);
  }

  return group;
}

/**
 * Adds a row of flush recessed passenger windows + illuminated cabin strip behind them.
 */
function addPassengerWindows(parent, xPositions, materials, cabinLightsOut) {
  const winW = 0.72;
  const winH = 0.44;
  const yCenter = 2.02;
  const zSkin = 1.675;

  const frameGeo = new THREE.BoxGeometry(winW + 0.08, winH + 0.08, 0.042);
  const glassGeo = new THREE.PlaneGeometry(winW, winH);
  const interiorGeo = new THREE.PlaneGeometry(winW - 0.02, winH - 0.02);

  for (const x of xPositions) {
    for (const side of [-1, 1]) {
      const frame = new THREE.Mesh(frameGeo, materials.windowFrame);
      frame.position.set(x, yCenter, side * (zSkin - 0.002));
      frame.rotation.y = side === 1 ? 0 : Math.PI;
      parent.add(frame);

      const interior = new THREE.Mesh(interiorGeo, materials.cabinInterior);
      interior.position.set(x, yCenter, side * (zSkin + 0.021));
      interior.rotation.y = side === 1 ? 0 : Math.PI;
      parent.add(interior);
      cabinLightsOut.push(interior);

      const glass = new THREE.Mesh(glassGeo, materials.tintedGlass);
      glass.position.set(x, yCenter, side * (zSkin + 0.029));
      glass.rotation.y = side === 1 ? 0 : Math.PI;
      parent.add(glass);
    }
  }
}

/**
 * Adds passenger boarding doors with window porthole, seam & LED indicator.
 */
function addPassengerDoors(parent, xPositions, materials) {
  const doorW = 0.94;
  const doorH = 1.98;
  const yCenter = 1.72;
  const zSkin = 1.675;

  const doorFrameGeo = new THREE.BoxGeometry(doorW, doorH, 0.032);
  const doorGlassGeo = new THREE.PlaneGeometry(0.42, 0.52);
  const ledGeo = new THREE.BoxGeometry(0.12, 0.03, 0.02);

  for (const x of xPositions) {
    for (const side of [-1, 1]) {
      const doorPanel = new THREE.Mesh(doorFrameGeo, materials.doorPanel);
      doorPanel.position.set(x, yCenter, side * (zSkin + 0.004));
      parent.add(doorPanel);

      const doorWin = new THREE.Mesh(doorGlassGeo, materials.tintedGlass);
      doorWin.position.set(x, yCenter + 0.34, side * (zSkin + 0.023));
      doorWin.rotation.y = side === 1 ? 0 : Math.PI;
      parent.add(doorWin);

      const led = new THREE.Mesh(ledGeo, materials.doorLed);
      led.position.set(x, yCenter + 0.82, side * (zSkin + 0.024));
      parent.add(led);
    }
  }
}

/**
 * Adds aerodynamic recessed LED matrix headlights + DRL blades + SpotLights + volumetric light cones.
 */
function addHeadlightsAndCockpit(leadGroup, materials, headlightState) {
  // Cockpit interior visible beneath curved glass canopy (t ~ 0.24..0.29)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 1.05), materials.carbonDark);
  dash.position.set(11.2, 3.04, 0);
  dash.rotation.z = -0.22;
  leadGroup.add(dash);

  const hudScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.48, 0.13),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
  );
  hudScreen.position.set(11.42, 3.16, 0);
  hudScreen.rotation.y = Math.PI * 0.5;
  hudScreen.rotation.x = 0.24;
  leadGroup.add(hudScreen);

  // Twin windshield wipers flush on outer canopy curve
  const wiperPt = evaluateOuterNose(0.30, 0.92);
  for (const zOff of [-0.26, 0.26]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.018, 0.022), materials.carbonDark);
    wiper.position.set(8.5 + 0.30 * 11, wiperPt.y + 0.018, zOff);
    wiper.rotation.z = -0.34;
    leadGroup.add(wiper);
  }

  // Left and Right recessed LED headlight clusters anchored directly to the sculpted fender ridge
  const hlT = 0.56;
  const hlS = 0.72;
  const hlPos = evaluateOuterNose(hlT, hlS);
  const hlX = 8.5 + hlT * 11.0;

  const podBaseGeo = new THREE.BoxGeometry(0.95, 0.14, 0.28);
  const projectorGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.06, 16);
  projectorGeo.rotateZ(Math.PI * 0.5);

  const drlGeo = new THREE.BoxGeometry(0.78, 0.024, 0.04);

  // Soft additive light cone geometry for dramatic twilight/golden hour look
  const coneGeo = new THREE.ConeGeometry(1.75, 16.0, 24, 1, true);
  coneGeo.translate(0, -8.0, 0);
  coneGeo.rotateZ(Math.PI * 0.5);

  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xe6f4ff,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  for (const side of [-1, 1]) {
    const pod = new THREE.Group();
    pod.position.set(hlX, hlPos.y - 0.01, side * (hlPos.z - 0.02));
    pod.rotation.z = -0.26;
    pod.rotation.y = side * -0.24;

    const housing = new THREE.Mesh(podBaseGeo, materials.carbonDark);
    pod.add(housing);

    // 4 crisp LED projector dots
    for (let i = 0; i < 4; i++) {
      const led = new THREE.Mesh(projectorGeo, materials.headlightEmissive);
      led.position.set(0.18 - i * 0.13, 0.055, side * 0.02);
      pod.add(led);
    }

    // Swept DRL light blade
    const drl = new THREE.Mesh(drlGeo, materials.drlEmissive);
    drl.position.set(0.02, 0.085, side * 0.075);
    pod.add(drl);

    // Volumetric beam cone
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0.32, 0.05, 0);
    pod.add(cone);
    headlightState.cones.push(cone);

    leadGroup.add(pod);

    // Real Three.js SpotLight casting illumination onto the viaduct track ahead
    const spot = new THREE.SpotLight(0xf0f8ff, 38, 70, Math.PI * 0.16, 0.55, 1.4);
    spot.position.set(hlX + 0.4, hlPos.y + 0.04, side * hlPos.z);
    spot.target.position.set(38, 0.15, side * 0.35);
    leadGroup.add(spot);
    leadGroup.add(spot.target);
    headlightState.spots.push(spot);
  }
}

/**
 * Builds the elevated high-speed concrete viaduct, ballast bed, instanced sleepers,
 * continuous polished rails, and looping 25kV catenary gantries.
 */
function createViaductAndCatenary(materials) {
  const envGroup = new THREE.Group();
  const trackLength = 140;

  // Concrete viaduct deck slab
  const deckGeo = new THREE.BoxGeometry(trackLength, 0.9, 6.8);
  const deck = new THREE.Mesh(deckGeo, materials.concrete);
  deck.position.set(0, -0.78, 0);
  deck.receiveShadow = true;
  envGroup.add(deck);

  // Under-viaduct concrete piers every 28m
  const pierGeo = new THREE.BoxGeometry(2.6, 8.0, 3.6);
  for (let x = -56; x <= 56; x += 28) {
    const pier = new THREE.Mesh(pierGeo, materials.concrete);
    pier.position.set(x, -5.2, 0);
    pier.receiveShadow = true;
    envGroup.add(pier);
  }

  // Acoustic parapet walls along viaduct edges
  const wallGeo = new THREE.BoxGeometry(trackLength, 0.85, 0.24);
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo, materials.concrete);
    wall.position.set(0, 0.08, side * 3.28);
    wall.receiveShadow = true;
    wall.castShadow = true;
    envGroup.add(wall);

    // Brushed steel guardrail pipe on top of parapet
    const railPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, trackLength, 10),
      materials.brushedMetal
    );
    railPipe.rotation.z = Math.PI * 0.5;
    railPipe.position.set(0, 0.62, side * 3.28);
    envGroup.add(railPipe);
  }

  // Ballast bed
  const ballastGeo = new THREE.BoxGeometry(trackLength, 0.2, 3.5);
  const ballast = new THREE.Mesh(ballastGeo, materials.ballast);
  ballast.position.set(0, -0.23, 0);
  ballast.receiveShadow = true;
  envGroup.add(ballast);

  // Continuous steel rails (bright polished rail crown + darker rail web)
  const railHeadGeo = new THREE.BoxGeometry(trackLength, 0.045, 0.072);
  const railWebGeo = new THREE.BoxGeometry(trackLength, 0.11, 0.042);
  const railFootGeo = new THREE.BoxGeometry(trackLength, 0.025, 0.12);

  for (const side of [-1, 1]) {
    const z = side * 0.74;
    const head = new THREE.Mesh(railHeadGeo, materials.railHead);
    head.position.set(0, -0.022, z);
    head.receiveShadow = true;
    envGroup.add(head);

    const web = new THREE.Mesh(railWebGeo, materials.railWeb);
    web.position.set(0, -0.088, z);
    envGroup.add(web);

    const foot = new THREE.Mesh(railFootGeo, materials.railWeb);
    foot.position.set(0, -0.145, z);
    envGroup.add(foot);
  }

  // Instanced concrete sleepers (scrolled cleanly in animation loop)
  const sleeperSpacing = 0.68;
  const sleeperCount = Math.floor(trackLength / sleeperSpacing);
  const sleeperGeo = new THREE.BoxGeometry(0.24, 0.13, 2.35);
  const sleeperInstanced = new THREE.InstancedMesh(sleeperGeo, materials.concreteSleeper, sleeperCount);
  sleeperInstanced.receiveShadow = true;
  sleeperInstanced.castShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < sleeperCount; i++) {
    dummy.position.set(-trackLength * 0.5 + i * sleeperSpacing, -0.18, 0);
    dummy.updateMatrix();
    sleeperInstanced.setMatrixAt(i, dummy.matrix);
  }
  envGroup.add(sleeperInstanced);

  // Overhead 25kV Catenary Contact Wire + Messenger Wire (stationary continuous wires)
  const wireRadius = 0.012;
  const wireGeo = new THREE.CylinderGeometry(wireRadius, wireRadius, trackLength, 8);
  wireGeo.rotateZ(Math.PI * 0.5);

  const contactWire = new THREE.Mesh(wireGeo, materials.copperWire);
  contactWire.position.set(0, 4.92, 0);
  envGroup.add(contactWire);

  const messengerWire = new THREE.Mesh(wireGeo, materials.brushedMetal);
  messengerWire.position.set(0, 5.75, 0);
  envGroup.add(messengerWire);

  // Scrolling Overhead Catenary Gantry Portals
  const gantrySpacing = 24;
  const gantryCount = 6;
  const gantries = [];

  for (let i = 0; i < gantryCount; i++) {
    const gantry = new THREE.Group();
    const gx = -60 + i * gantrySpacing;
    gantry.position.set(gx, 0, 0);

    // Side steel H-masts on viaduct parapet
    for (const side of [-1, 1]) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.2, 6.65, 0.22), materials.galvanized);
      mast.position.set(0, 2.95, side * 3.12);
      mast.castShadow = true;
      gantry.add(mast);
    }

    // Overhead cross-beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 6.45), materials.galvanized);
    beam.position.set(0, 6.18, 0);
    beam.castShadow = true;
    gantry.add(beam);

    // Dropper insulator & registration arm
    const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 10), materials.ceramic);
    drop.position.set(0, 5.9, 0);
    gantry.add(drop);

    const regArm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 1.4), materials.brushedMetal);
    regArm.position.set(0, 5.25, 0.5);
    regArm.rotation.x = 0.35;
    gantry.add(regArm);

    envGroup.add(gantry);
    gantries.push(gantry);
  }

  return {
    envGroup,
    sleeperInstanced,
    sleeperSpacing,
    sleeperCount,
    trackLength,
    gantries,
    gantrySpacing,
  };
}

/**
 * Creates the full multi-car Bullet Train assembly, PBR material suite, and track environment.
 */
export function createBulletTrainSceneObjects() {
  const fuselageTex = createFuselageTextures();
  const brushedTex = createBrushedMetalTextures(2, 2);
  const carbonTex = createCarbonTextures(6, 6);
  const cabinTex = createCabinWindowTextures();
  const concreteTex = createConcreteTextures(16, 2);
  const ballastTex = createBallastTextures(26, 2);

  const materials = {
    // Signature metallic pearl clearcoat fuselage
    fuselage: new THREE.MeshPhysicalMaterial({
      map: fuselageTex.map,
      roughnessMap: fuselageTex.roughnessMap,
      metalnessMap: fuselageTex.metalnessMap,
      normalMap: fuselageTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.34,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.35,
    }),
    // Tinted flush glass canopy & passenger windows
    tintedGlass: new THREE.MeshPhysicalMaterial({
      color: 0x091322,
      roughness: 0.06,
      metalness: 0.15,
      transmission: 0.38,
      transparent: true,
      opacity: 0.82,
      ior: 1.52,
      reflectivity: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.8,
    }),
    windowFrame: new THREE.MeshStandardMaterial({
      color: 0x101722,
      roughness: 0.32,
      metalness: 0.65,
    }),
    doorPanel: new THREE.MeshPhysicalMaterial({
      color: 0xe6edf5,
      roughness: 0.24,
      metalness: 0.35,
      clearcoat: 0.85,
      clearcoatRoughness: 0.09,
    }),
    doorLed: new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
    cabinInterior: new THREE.MeshStandardMaterial({
      map: cabinTex.map,
      emissiveMap: cabinTex.emissiveMap,
      emissive: new THREE.Color(0xffd699),
      emissiveIntensity: 1.15,
      roughness: 0.7,
    }),
    carbonDark: new THREE.MeshStandardMaterial({
      map: carbonTex.map,
      roughnessMap: carbonTex.roughnessMap,
      normalMap: carbonTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.55,
      metalness: 0.35,
    }),
    brushedMetal: new THREE.MeshStandardMaterial({
      map: brushedTex.map,
      roughnessMap: brushedTex.roughnessMap,
      normalMap: brushedTex.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.32,
      metalness: 0.92,
      envMapIntensity: 1.3,
    }),
    stainless: new THREE.MeshStandardMaterial({
      color: 0xd9e1ec,
      roughness: 0.22,
      metalness: 0.95,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x1b222e,
      roughness: 0.48,
      metalness: 0.78,
    }),
    ceramic: new THREE.MeshPhysicalMaterial({
      color: 0xeef3f8,
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 0.9,
    }),
    accentCoil: new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.3,
      metalness: 0.7,
    }),
    accentGold: new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.28,
      metalness: 0.85,
    }),
    headlightEmissive: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xdbeafe,
      emissiveIntensity: 4.5,
      roughness: 0.1,
    }),
    drlEmissive: new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 3.2,
      roughness: 0.1,
    }),
    tailLightEmissive: new THREE.MeshStandardMaterial({
      color: 0xff2233,
      emissive: 0xff1122,
      emissiveIntensity: 3.2,
      roughness: 0.15,
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      roughnessMap: concreteTex.roughnessMap,
      normalMap: concreteTex.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.88,
      metalness: 0.05,
    }),
    concreteSleeper: new THREE.MeshStandardMaterial({
      color: 0x7b828b,
      roughness: 0.9,
      metalness: 0.04,
    }),
    ballast: new THREE.MeshStandardMaterial({
      map: ballastTex.map,
      normalMap: ballastTex.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.95,
      metalness: 0.02,
    }),
    railHead: new THREE.MeshStandardMaterial({
      map: brushedTex.map,
      roughnessMap: brushedTex.roughnessMap,
      color: 0xdde4ee,
      roughness: 0.2,
      metalness: 0.96,
      envMapIntensity: 1.5,
    }),
    railWeb: new THREE.MeshStandardMaterial({
      color: 0x4b382c,
      roughness: 0.78,
      metalness: 0.55,
    }),
    galvanized: new THREE.MeshStandardMaterial({
      color: 0x8f9aa6,
      roughness: 0.45,
      metalness: 0.75,
    }),
    copperWire: new THREE.MeshStandardMaterial({
      color: 0xb87333,
      roughness: 0.35,
      metalness: 0.9,
    }),
  };

  const trainGroup = new THREE.Group();
  const wheelRegistry = [];
  const cabinLights = [];
  const headlightState = { spots: [], cones: [] };

  // === CAR 1: LEAD AERODYNAMIC CAR (x = -1.5 to +19.5) ===
  const leadCar = new THREE.Group();

  // Main body section of Lead Car (x = -1.5 to 8.5)
  const leadBodyGeo = buildLoftedCarShell({
    xStart: -1.5,
    xEnd: 8.5,
    xSegments: 10,
    sSegments: 28,
    isNose: false,
    uStart: 0.0,
    uEnd: 0.55,
  });
  const leadBodyMesh = new THREE.Mesh(leadBodyGeo, materials.fuselage);
  leadBodyMesh.castShadow = true;
  leadBodyMesh.receiveShadow = true;
  leadCar.add(leadBodyMesh);

  // Sculpted Double-Cusp Nose Cone (x = 8.5 to 19.5)
  const noseGeo = buildLoftedCarShell({
    xStart: 8.5,
    xEnd: 19.5,
    xSegments: 36,
    sSegments: 28,
    isNose: true,
    uStart: 0.55,
    uEnd: 1.0,
  });
  const noseMesh = new THREE.Mesh(noseGeo, materials.fuselage);
  noseMesh.castShadow = true;
  noseMesh.receiveShadow = true;
  leadCar.add(noseMesh);

  // Underbody belly floor plate for Lead Car
  const leadUnderFloor = new THREE.Mesh(
    new THREE.BoxGeometry(10.0, 0.16, 2.7),
    materials.carbonDark
  );
  leadUnderFloor.position.set(3.5, 0.7, 0);
  leadCar.add(leadUnderFloor);

  // Flush curved cockpit windshield canopy
  const canopyGeo = buildCockpitCanopyGeometry();
  const canopyMesh = new THREE.Mesh(canopyGeo, materials.tintedGlass);
  canopyMesh.castShadow = true;
  leadCar.add(canopyMesh);

  // Headlights, DRLs & Cockpit interior
  addHeadlightsAndCockpit(leadCar, materials, headlightState);

  // Lead Car Passenger Windows & Boarding Door
  addPassengerWindows(leadCar, [1.2, 2.35, 3.5, 4.65, 5.8, 6.95, 8.05], materials, cabinLights);
  addPassengerDoors(leadCar, [-0.45], materials);

  // Lead Car Bogies (under main body & nose shoulder)
  const bogieFront = createBogieAssembly(materials, wheelRegistry);
  bogieFront.position.set(7.6, 0, 0);
  leadCar.add(bogieFront);

  const bogieRear1 = createBogieAssembly(materials, wheelRegistry);
  bogieRear1.position.set(0.8, 0, 0);
  leadCar.add(bogieRear1);

  trainGroup.add(leadCar);

  // === ARTICULATED INTER-CAR GANGWAY BELLOWS (x = -2.2 to -1.5) ===
  const gangwayGeo = buildLoftedCarShell({
    xStart: -2.25,
    xEnd: -1.45,
    xSegments: 6,
    sSegments: 22,
    isNose: false,
    uStart: 0.1,
    uEnd: 0.2,
  });
  const gangway = new THREE.Mesh(gangwayGeo, materials.carbonDark);
  gangway.scale.set(1, 0.985, 0.975);
  gangway.castShadow = true;
  trainGroup.add(gangway);

  // === CAR 2: PASSENGER COACH + PANTOGRAPH (x = -19.5 to -2.2) ===
  const coachCar = new THREE.Group();

  const coachBodyGeo = buildLoftedCarShell({
    xStart: -19.5,
    xEnd: -2.2,
    xSegments: 16,
    sSegments: 28,
    isNose: false,
    uStart: 0.0,
    uEnd: 0.95,
  });
  const coachMesh = new THREE.Mesh(coachBodyGeo, materials.fuselage);
  coachMesh.castShadow = true;
  coachMesh.receiveShadow = true;
  coachCar.add(coachMesh);

  const coachUnderFloor = new THREE.Mesh(
    new THREE.BoxGeometry(17.2, 0.16, 2.7),
    materials.carbonDark
  );
  coachUnderFloor.position.set(-10.85, 0.7, 0);
  coachCar.add(coachUnderFloor);

  // Rear end bulkhead & tail marker lights at x = -19.5
  const rearBulkhead = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 2.7, 2.9),
    materials.carbonDark
  );
  rearBulkhead.position.set(-19.45, 2.05, 0);
  coachCar.add(rearBulkhead);

  for (const side of [-1, 1]) {
    const tailLamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.14, 0.28),
      materials.tailLightEmissive
    );
    tailLamp.position.set(-19.52, 1.55, side * 1.15);
    coachCar.add(tailLamp);
  }

  // Coach Windows & Doors
  const coachWindows = [];
  for (let wx = -17.3; wx <= -4.4; wx += 1.15) {
    coachWindows.push(wx);
  }
  addPassengerWindows(coachCar, coachWindows, materials, cabinLights);
  addPassengerDoors(coachCar, [-18.55, -3.15], materials);

  // Roof HVAC streamlined pods
  for (const hx of [-15.2, -6.5]) {
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.18, 1.35), materials.doorPanel);
    hvac.position.set(hx, 3.63, 0);
    hvac.castShadow = true;
    coachCar.add(hvac);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.03, 0.92), materials.carbonDark);
    grille.position.set(hx, 3.72, 0);
    coachCar.add(grille);
  }

  // High-Speed Single-Arm Pantograph on Car 2 roof
  const pantograph = createPantographAssembly(materials);
  pantograph.position.set(-10.8, 3.65, 0);
  coachCar.add(pantograph);

  // High-voltage roof busbar cable running along roof crown
  const busbar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 11.5, 8),
    materials.copperWire
  );
  busbar.rotation.z = Math.PI * 0.5;
  busbar.position.set(-10.8, 3.67, 0.42);
  coachCar.add(busbar);

  // Coach Bogies
  const bogieCoachFront = createBogieAssembly(materials, wheelRegistry);
  bogieCoachFront.position.set(-4.8, 0, 0);
  coachCar.add(bogieCoachFront);

  const bogieCoachRear = createBogieAssembly(materials, wheelRegistry);
  bogieCoachRear.position.set(-16.8, 0, 0);
  coachCar.add(bogieCoachRear);

  trainGroup.add(coachCar);

  // === VIADUCT, TRACK & CATENARY ===
  const trackData = createViaductAndCatenary(materials);

  return {
    trainGroup,
    trackData,
    wheelRegistry,
    cabinLights,
    headlightState,
    materials,
    textures: {
      ballast: ballastTex,
      concrete: concreteTex,
      railHead: brushedTex,
    },
  };
}
