/** Starter Chrono-Core blocked Three.js program. Agents remix blocks. */

export const STARTER_THREE_NAME = "Chrono-Core";

export const STARTER_THREE_CODE = `/* @block id="vars" */
utils.block("vars", [], () => ({
  sky: "#090b10",
  fogDensity: 0.036,
  core: "#38bdf8",
  gold: "#e6b86a",
  chrome: "#151a26",
  silver: "#d8e2f0",
  keyIntensity: 2.2,
  rimA: "#38bdf8",
  rimB: "#d946ef",
}));
/* @endblock */

/* @block id="lights" */
utils.block("lights", ["vars"], (vars) => ({
  setup({ scene, THREE }) {
    scene.add(new THREE.HemisphereLight(0x8cb8ff, 0x151824, 0.55));
    const key = new THREE.DirectionalLight(0xfff5e6, vars.keyIntensity);
    key.position.set(6, 11, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key);
    const rimA = new THREE.PointLight(vars.rimA, 4.5, 18, 1.5);
    rimA.position.set(-5, 4, -4);
    scene.add(rimA);
    const rimB = new THREE.PointLight(vars.rimB, 3.5, 18, 1.5);
    rimB.position.set(5, 2.5, -5);
    scene.add(rimB);
  },
}));
/* @endblock */

/* @block id="camera" */
utils.block("camera", ["vars"], () => ({
  setup({ camera }) {
    camera.fov = 42;
    camera.near = 0.1;
    camera.far = 100;
    camera.updateProjectionMatrix();
  },
  update({ camera, t, dur }) {
    const u = dur > 0 ? t / dur : 0;
    const theta = 0.45 + u * Math.PI * 2;
    const radius = 7.4 + Math.sin(u * Math.PI * 2) * 1.1;
    camera.position.set(
      Math.sin(theta) * radius,
      2.1 + Math.sin(u * Math.PI * 2) * 0.35,
      Math.cos(theta) * radius,
    );
    camera.lookAt(0, 1.7, 0);
  },
}));
/* @endblock */

/* @block id="floor" */
utils.block("floor", ["vars"], (vars) => ({
  setup({ scene, THREE, p }) {
    scene.fog = new THREE.FogExp2(vars.sky, vars.fogDensity);
    if (p.background === "studio") {
      scene.background = new THREE.Color(vars.sky);
    }
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(12, 64),
      new THREE.MeshStandardMaterial({
        color: 0x0b0e16,
        metalness: 0.55,
        roughness: 0.32,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(18, 18, 0x263554, 0x151b2b);
    grid.position.y = 0.01;
    scene.add(grid);
  },
}));
/* @endblock */

/* @block id="hero" */
utils.block("hero", ["vars"], (vars) => {
  const refs = {};
  return {
    setup({ scene, THREE }) {
      const coreGroup = new THREE.Group();
      coreGroup.position.set(0, 1.85, 0);
      const innerCoreMat = new THREE.MeshStandardMaterial({
        color: vars.core,
        emissive: vars.core,
        emissiveIntensity: 1.6,
        metalness: 0.3,
        roughness: 0.2,
      });
      const innerCore = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.56, 1),
        innerCoreMat,
      );
      innerCore.castShadow = true;
      coreGroup.add(innerCore);
      const shellMat = new THREE.MeshPhysicalMaterial({
        color: vars.chrome,
        metalness: 0.92,
        roughness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      });
      const coreShell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.84, 0),
        shellMat,
      );
      coreShell.castShadow = true;
      coreGroup.add(coreShell);
      const rings = [];
      const ringSpecs = [
        { radius: 1.32, tube: 0.045, color: vars.gold },
        { radius: 1.68, tube: 0.055, color: vars.silver },
        { radius: 2.08, tube: 0.04, color: vars.chrome },
      ];
      for (const spec of ringSpecs) {
        const pivot = new THREE.Group();
        const mat = new THREE.MeshPhysicalMaterial({
          color: spec.color,
          metalness: 0.94,
          roughness: 0.18,
          clearcoat: 0.85,
        });
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(spec.radius, spec.tube, 20, 72),
          mat,
        );
        torus.castShadow = true;
        pivot.add(torus);
        coreGroup.add(pivot);
        rings.push(pivot);
      }
      const satellites = [];
      const satMat = new THREE.MeshPhysicalMaterial({
        color: vars.silver,
        metalness: 0.95,
        roughness: 0.18,
        clearcoat: 1,
      });
      for (let i = 0; i < 6; i++) {
        const group = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 20, 16),
          satMat,
        );
        body.castShadow = true;
        group.add(body);
        coreGroup.add(group);
        satellites.push({ group, index: i, baseAngle: (i / 6) * Math.PI * 2 });
      }
      scene.add(coreGroup);
      refs.coreGroup = coreGroup;
      refs.innerCore = innerCore;
      refs.innerCoreMat = innerCoreMat;
      refs.coreShell = coreShell;
      refs.rings = rings;
      refs.satellites = satellites;
    },
    update({ t, dur }) {
      if (!refs.coreGroup) return;
      const u = dur > 0 ? t / dur : 0;
      const tau = u * Math.PI * 2;
      refs.coreGroup.position.y =
        1.75 + Math.sin(tau) * 0.35 + Math.sin(tau * 2) * 0.08;
      const pulse = 1 + 0.14 * Math.sin(tau * 3);
      refs.innerCore.scale.setScalar(pulse);
      refs.innerCore.rotation.y = tau * 2;
      refs.innerCore.rotation.x = tau;
      refs.innerCoreMat.emissiveIntensity = 1.35 + Math.sin(tau * 4) * 0.55;
      refs.coreShell.rotation.y = -tau;
      refs.coreShell.rotation.z = Math.sin(tau) * 0.45;
      refs.rings.forEach((ring, idx) => {
        ring.rotation.set(
          tau * (1.2 + idx * 0.3),
          tau * (0.8 + idx * 0.2),
          Math.sin(tau + idx) * 0.4,
        );
      });
      refs.satellites.forEach((sat) => {
        const angle = sat.baseAngle + tau;
        const radius = 2.4 + Math.sin(tau * 2 + sat.index) * 0.35;
        sat.group.position.set(
          Math.cos(angle) * radius,
          Math.sin(tau + sat.index) * 0.4,
          Math.sin(angle) * radius,
        );
      });
    },
  };
});
/* @endblock */

utils.run(["vars", "lights", "camera", "floor", "hero"]);
`;
