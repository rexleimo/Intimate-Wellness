import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { StudyAnatomy } from './organ-study-anatomy.ts';
import type { OrganModule } from './organ-study-catalog.ts';
import { advanceOrganPhase, createOrganMotion, defaultOrganParameters, type OrganMotion, type OrganParameters } from './organ-study-motion.ts';

export type OrganViewState = { parameters: OrganParameters; playing: boolean; selected: string; hidden: string[];
  isolated: boolean; context: boolean; outline: boolean; xray: boolean; cutaway: boolean; flow: boolean };

export function openOrganViewport(host: HTMLDivElement, module: OrganModule, anatomy: StudyAnatomy,
  report: (motion: OrganMotion) => void, select: (id: string) => void, interrupted: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setClearColor('#12161b');
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.localClippingEnabled = true;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(34, 1, 0.001, 10);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = true;
  const mainCenter = anatomy.bounds.getCenter(new T.Vector3());
  const size = anatomy.bounds.getSize(new T.Vector3());
  scene.add(new T.HemisphereLight(0xf4f7ff, 0x60718a, 1.6));
  const key = new T.DirectionalLight(0xffeee5, 2.8); key.position.set(-1, 2, 3);
  const rim = new T.DirectionalLight(0xb9ddff, 2); rim.position.set(2, 1, -1);
  scene.add(key, rim);
  const section = new T.Plane(new T.Vector3(0, 0, -1), mainCenter.z);
  let state: OrganViewState = { parameters: defaultOrganParameters(module), playing: false, selected: anatomy.meshes[0].group.id,
    hidden: [], isolated: false, context: true, outline: module === 'abdomen', xray: true, cutaway: false, flow: true };
  const motionAt = createOrganMotion(module);
  let phase = 0, motion = motionAt(phase, state.parameters);
  let token = 0, last: number | undefined, lastReport = 0, disposed = false, lost = false;
  let cameraMove: { from: T.Vector3; to: T.Vector3; targetFrom: T.Vector3; targetTo: T.Vector3; started: number } | undefined;
  let view: 'front' | 'side' | 'oblique' = 'oblique';
  const objects = anatomy.meshes.map(({ geometry, group }) => {
    const base = anatomy.groups.get(group.id)!.getCenter(new T.Vector3());
    geometry.translate(-base.x, -base.y, -base.z);
    const load = { value: 0 }, cycle = { value: 0 };
    const material = new T.MeshStandardMaterial({ color: group.color, roughness: 0.63, side: T.DoubleSide,
      transparent: true, opacity: 0.7, depthWrite: false });
    material.forceSinglePass = true;
    material.customProgramCacheKey = () => `organ-study:${module}:${group.id}`;
    material.onBeforeCompile = shader => {
      shader.uniforms.studyLoad = load; shader.uniforms.studyCycle = cycle;
      shader.vertexShader = 'uniform float studyLoad; uniform float studyCycle;\n' + shader.vertexShader;
      let deformation = '';
      if (module === 'uterus' && ['uterus', 'cervix', 'vagina'].includes(group.id)) {
        const scale = group.id === 'cervix' ? 0.28 : group.id === 'uterus' ? 0.13 : 0.06;
        deformation = `transformed.x *= 1.0 + studyLoad * ${scale}; transformed.z *= 1.0 + studyLoad * ${scale};`;
      } else if (module === 'heart' && !group.context) {
        deformation = 'transformed *= vec3(1.0-studyLoad*0.11,1.0-studyLoad*0.055,1.0-studyLoad*0.11);';
      } else if (module === 'abdomen' && group.id === 'small-bowel') {
        deformation = 'transformed += normal * sin(studyCycle * 6.2831853 + position.y * 70.0) * studyLoad * 0.0012;';
      }
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + deformation);
    };
    const mesh = new T.Mesh(geometry, material); mesh.position.copy(base); mesh.frustumCulled = false;
    mesh.userData.organ = group.id; scene.add(mesh);
    return { mesh, group, base, load, cycle };
  });
  const skin = anatomy.skin ? new T.Mesh(anatomy.skin, new T.MeshBasicMaterial({ color: '#afbdd0', wireframe: true,
    transparent: true, opacity: 0.035, depthWrite: false })) : undefined;
  if (skin) scene.add(skin);
  let diaphragm: T.Mesh<T.SphereGeometry, T.MeshStandardMaterial> | undefined;
  if (module === 'abdomen') {
    diaphragm = new T.Mesh(new T.SphereGeometry(size.x * 0.48, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2),
      new T.MeshStandardMaterial({ color: '#9ccfdf', transparent: true, opacity: 0.19, side: T.DoubleSide, depthWrite: false, wireframe: true }));
    diaphragm.scale.set(1, 0.25, 0.72);
    scene.add(diaphragm);
  }
  const flow = new T.Group(); scene.add(flow);
  const flowBounds = anatomy.bounds.clone();
  const streams: { curve: T.CatmullRomCurve3; beads: T.Mesh[] }[] = [];
  if (module === 'heart') {
    const center = (id: string) => anatomy.groups.get(id)!.getCenter(new T.Vector3());
    const ra = center('ra'), rv = center('rv'), la = center('la'), lv = center('lv');
    const blue = [ra.clone().add(new T.Vector3(-0.015, 0.06, 0.015)), ra, rv,
      rv.clone().add(new T.Vector3(-0.01, 0.065, 0.02)), ra.clone().add(new T.Vector3(-0.045, 0.06, 0))];
    const red = [la.clone().add(new T.Vector3(0.055, 0.025, 0)), la, lv,
      lv.clone().add(new T.Vector3(-0.025, 0.075, 0.015)), lv.clone().add(new T.Vector3(0.025, 0.09, 0))];
    const beadGeometry = new T.SphereGeometry(0.0024, 8, 6);
    for (const [points, color] of [[blue, '#83d7ff'], [red, '#ff9fa8']] as const) {
      for (const point of points) flowBounds.expandByPoint(point);
      const curve = new T.CatmullRomCurve3(points);
      const line = new T.Line(new T.BufferGeometry().setFromPoints(curve.getPoints(80)),
        new T.LineBasicMaterial({ color, transparent: true, opacity: 0.4, depthTest: false }));
      line.renderOrder = 8; flow.add(line);
      const beadMaterial = new T.MeshBasicMaterial({ color, depthTest: false });
      const beads = Array.from({ length: 10 }, () => {
        const mesh = new T.Mesh(beadGeometry, beadMaterial); mesh.renderOrder = 9; flow.add(mesh); return mesh;
      });
      streams.push({ curve, beads });
    }
  }

  function paint() {
    if (disposed || lost) return;
    for (const item of objects) {
      const { mesh, group, base, load, cycle } = item;
      mesh.visible = !state.hidden.includes(group.id) && (!group.context || state.context) && (!state.isolated || group.id === state.selected);
      const selected = state.selected === group.id;
      mesh.material.opacity = group.context ? 0.23 : state.xray ? selected ? 0.82 : 0.46 : 1;
      mesh.material.depthWrite = !state.xray && !group.context;
      mesh.material.emissive.set(selected ? '#4b302c' : '#000000');
      const clipped = state.cutaway && !group.context && !['valves', 'ovaries', 'tubes'].includes(group.id);
      if (mesh.material.clippingPlanes?.length !== (clipped ? 1 : 0)) {
        mesh.material.clippingPlanes = clipped ? [section] : []; mesh.material.needsUpdate = true;
      }
      mesh.position.copy(base);
      cycle.value = phase;
      if (module === 'uterus') {
        load.value = group.id === 'cervix' ? motion.cervix : motion.cavity;
        if (['uterus', 'cervix', 'vagina'].includes(group.id)) mesh.position.z += motion.cavity * 0.002;
      } else if (module === 'heart') {
        load.value = ['ra', 'la'].includes(group.id) ? (phase >= 0.1 && phase < 0.2 ? Math.sin((phase - 0.1) / 0.1 * Math.PI) * state.parameters.amplitude : 0) : motion.contraction;
      } else {
        const weight = ['liver', 'gallbladder', 'spleen'].includes(group.id) ? 1 : group.id === 'kidneys' ? 0.45 : 0.25;
        mesh.position.y -= motion.breath * 0.016 * weight;
        load.value = state.parameters.amplitude;
      }
    }
    if (skin) skin.visible = state.outline && !state.isolated;
    if (diaphragm) {
      diaphragm.visible = state.context && !state.isolated;
      diaphragm.position.set(mainCenter.x, anatomy.bounds.max.y - motion.breath * 0.016, mainCenter.z);
    }
    flow.visible = state.flow && !state.isolated;
    for (const { curve, beads } of streams) beads.forEach((mesh, index) => mesh.position.copy(curve.getPointAt((phase + index / beads.length) % 1)));
    renderer.render(scene, camera);
  }
  function schedule() { if (!token && !document.hidden && (state.playing || cameraMove) && !disposed && !lost) token = requestAnimationFrame(tick); }
  function tick(now: number) {
    token = 0;
    const dt = last === undefined ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    if (state.playing) {
      phase = advanceOrganPhase(phase, dt, state.parameters.rate);
      motion = motionAt(phase, state.parameters, dt);
    }
    if (cameraMove) {
      const progress = Math.max(0, Math.min(1, (now - cameraMove.started) / 450)), eased = 1 - (1 - progress) ** 3;
      camera.position.lerpVectors(cameraMove.from, cameraMove.to, eased);
      controls.target.lerpVectors(cameraMove.targetFrom, cameraMove.targetTo, eased);
      camera.lookAt(controls.target); camera.updateMatrixWorld();
      if (progress === 1) { cameraMove = undefined; controls.update(); }
    }
    paint();
    if (now - lastReport >= 125) { report(motion); lastReport = now; }
    schedule();
  }
  function fit(box = anatomy.bounds, reset = true, animate = false) {
    const fitted = module === 'heart' && box === anatomy.bounds && state.flow && !state.isolated ? flowBounds : box;
    const center = fitted.getCenter(new T.Vector3()), extent = fitted.getSize(new T.Vector3());
    const direction = reset ? view === 'front' ? new T.Vector3(0, 0.03, 1) : view === 'side' ? new T.Vector3(1, 0.05, 0.06) : new T.Vector3(0.45, 0.14, 1).normalize() : camera.position.clone().sub(controls.target).normalize();
    direction.normalize();
    const right = new T.Vector3().crossVectors(camera.up, direction).normalize();
    const up = new T.Vector3().crossVectors(direction, right).normalize();
    let halfWidth = 0, halfHeight = 0, depth = 0;
    for (const x of [fitted.min.x, fitted.max.x]) for (const y of [fitted.min.y, fitted.max.y]) for (const z of [fitted.min.z, fitted.max.z]) {
      const offset = new T.Vector3(x, y, z).sub(center);
      halfWidth = Math.max(halfWidth, Math.abs(offset.dot(right)));
      halfHeight = Math.max(halfHeight, Math.abs(offset.dot(up)));
      depth = Math.max(depth, Math.abs(offset.dot(direction)));
    }
    const distance = Math.max(halfHeight, halfWidth / camera.aspect) / Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * 1.18 + depth;
    controls.minDistance = Math.max(0.03, extent.length() * 0.25); controls.maxDistance = 4;
    const destination = center.clone().addScaledVector(direction, Math.max(0.12, distance));
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cameraMove = { from: camera.position.clone(), to: destination, targetFrom: controls.target.clone(), targetTo: center, started: performance.now() };
      schedule();
    } else {
      cameraMove = undefined; controls.target.copy(center); camera.position.copy(destination);
      camera.lookAt(center); camera.updateMatrixWorld(); controls.update(); paint();
    }
  }
  const observer = new ResizeObserver(() => {
    if (disposed || lost || !host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight; camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight); fit(anatomy.bounds, false);
  });
  observer.observe(host);
  controls.addEventListener('change', paint);
  const stopCameraMove = () => { cameraMove = undefined; };
  controls.addEventListener('start', stopCameraMove);
  const raycaster = new T.Raycaster(), pointer = new T.Vector2();
  let down = { x: 0, y: 0 };
  const pointerDown = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY }; };
  const pointerUp = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(objects.filter(item => item.mesh.visible).map(item => item.mesh))[0];
    if (hit) select(hit.object.userData.organ as string);
  };
  renderer.domElement.addEventListener('pointerdown', pointerDown);
  renderer.domElement.addEventListener('pointerup', pointerUp);
  const visibility = () => { cancelAnimationFrame(token); token = 0; last = undefined; schedule(); };
  document.addEventListener('visibilitychange', visibility);
  const contextLost = (event: Event) => { event.preventDefault(); lost = true; cancelAnimationFrame(token); token = 0; interrupted(); };
  renderer.domElement.addEventListener('webglcontextlost', contextLost);
  fit();
  return {
    update(next: OrganViewState) {
      if (disposed || lost) return;
      const parametersChanged = state.parameters !== next.parameters;
      const stopping = state.playing && !next.playing;
      state = next;
      if (parametersChanged) { motion = motionAt(phase, state.parameters); report(motion); }
      if (!state.playing) { cancelAnimationFrame(token); token = 0; last = undefined; }
      if (stopping) report(motion);
      paint(); schedule();
    },
    seek(next: number) {
      phase = Math.max(0, Math.min(1, next)); state = { ...state, playing: false };
      cancelAnimationFrame(token); token = 0; last = undefined; cameraMove = undefined;
      motion = motionAt(phase, state.parameters); report(motion); paint();
    },
    view(next: typeof view) { view = next; fit(anatomy.bounds, true, true); },
    locate(id: string) { const box = anatomy.groups.get(id); if (box) fit(box, true, true); },
    dispose() {
      disposed = true; cancelAnimationFrame(token); observer.disconnect(); controls.dispose();
      document.removeEventListener('visibilitychange', visibility);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      renderer.domElement.removeEventListener('pointerdown', pointerDown); renderer.domElement.removeEventListener('pointerup', pointerUp);
      const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>();
      scene.traverse(object => { if (object instanceof T.Mesh || object instanceof T.Line) {
        geometries.add(object.geometry); for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      } });
      geometries.forEach(item => item.dispose()); materials.forEach(item => item.dispose());
      controls.removeEventListener('change', paint); controls.removeEventListener('start', stopCameraMove);
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
