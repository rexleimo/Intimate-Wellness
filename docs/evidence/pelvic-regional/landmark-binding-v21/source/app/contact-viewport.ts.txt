import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { bindContactPart, measureContactPart } from './contact-deformation.ts';
import { entranceDirection, profileRadius } from './contact-profile.ts';
import { createMoldView, type Mold } from './pelvic-mold.ts';
import { createXrayMoldOverlay } from './pelvic-xray-material.ts';
import { createAbdomenView } from './pelvic-abdomen-view.ts';
import type { ContactAnatomy, ContactFrame, ContactFraming } from './contact-types.ts';
import type { StudyLanguage } from './pelvic-i18n.ts';
import { createPelvicPathView } from './contact-pelvic-path.ts';

type View = { frame: ContactFrame; mold: Mold; entryAngle: number; xray: boolean; context: boolean; cutaway: boolean; framing: ContactFraming; path: boolean; showAbdomen: boolean; abdomenScale: number; selected: string | null; language: StudyLanguage };
export function openContactViewport(host: HTMLDivElement, anatomy: ContactAnatomy, onInterrupted: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setClearColor('#12161b'); renderer.outputColorSpace = T.SRGBColorSpace; renderer.localClippingEnabled = true;
  const deviceScale = Math.min(devicePixelRatio, 1.5); renderer.setPixelRatio(deviceScale);
  renderer.domElement.setAttribute('aria-hidden', 'true'); host.appendChild(renderer.domElement);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(35, 1, 0.001, 20);
  const controls = new OrbitControls(camera, renderer.domElement); controls.enablePan = false;
  scene.add(new T.HemisphereLight(0xf0f7ff, 0x61728a, 1.45));
  const key = new T.DirectionalLight(0xfff0e8, 3); key.position.set(-0.5, 1.5, 2);
  const rim = new T.DirectionalLight(0xb9ddff, 2); rim.position.set(1, 0.6, -1); scene.add(key, rim);
  const width = T.MathUtils.ceilPowerOfTwo(anatomy.stations.length), data = new Float32Array(width * 4);
  anatomy.stations.forEach((station, index) => { data[index * 4 + 2] = station.radius; });
  const field = new T.DataTexture(data, width, 1, T.RGBAFormat, T.FloatType); field.needsUpdate = true;
  const anatomyPoints: T.Vector3[] = [];
  const walls = anatomy.parts.map(part => {
    const binding = bindContactPart(part, anatomy), geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(part.points.flat(), 3)); geometry.setIndex(part.faces.flat()); geometry.computeVertexNormals();
    geometry.setAttribute('contactIndex', new T.BufferAttribute(binding.indices, 1));
    geometry.setAttribute('contactDirection', new T.BufferAttribute(binding.directions, 3));
    geometry.setAttribute('contactDistance', new T.BufferAttribute(binding.distances, 1));
    geometry.setAttribute('contactCoupling', new T.BufferAttribute(binding.coupling, 1));
    const material = new T.MeshStandardMaterial({ color: part.color, side: T.DoubleSide, transparent: true, opacity: part.context ? 0.18 : 0.65, roughness: 0.7 });
    material.forceSinglePass = true;
    material.onBeforeCompile = shader => {
      if (anatomy.pelvic) return;
      shader.uniforms.contactField = { value: field }; shader.uniforms.contactWidth = { value: width };
      shader.vertexShader = `attribute float contactIndex; attribute vec3 contactDirection;
        attribute float contactDistance; attribute float contactCoupling;
        uniform sampler2D contactField; uniform float contactWidth; varying float contactShift;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float index = floor(contactIndex);
        vec4 a = texture2D(contactField, vec2((index+0.5)/contactWidth,0.5));
        vec4 b = texture2D(contactField, vec2((index+1.5)/contactWidth,0.5));
        vec4 sampleField = mix(a,b,fract(contactIndex));
        float areaChange = max(0.0,pow(sampleField.z+sampleField.x,2.0)-pow(sampleField.z,2.0));
        contactShift = sqrt(contactDistance*contactDistance+contactCoupling*areaChange)-contactDistance;
        if(contactCoupling==1.0 && sampleField.y>0.0) contactShift=max(contactShift,sampleField.y-contactDistance);
        transformed += contactDirection*contactShift;`);
      shader.fragmentShader = 'varying float contactShift;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.0,0.65,0.34),min(0.65,contactShift/0.012));`);
    };
    material.customProgramCacheKey = () => anatomy.pelvic ? 'pelvic-elastic-surface-v1' : 'contact-annular-deformation-v2';
    const mesh = new T.Mesh(geometry, material); mesh.frustumCulled = false; mesh.userData.contactPart = part.id; scene.add(mesh);
    if (!part.context || ['ovaries', 'tubes'].includes(part.id)) for (const point of part.points) anatomyPoints.push(new T.Vector3(...point));
    return { part, mesh, binding, base: new Float32Array(part.points.flat()) };
  });
  const entry = anatomy.stations[0];
  const entrance = anatomy.pelvic ? new T.LineLoop(new T.BufferGeometry().setFromPoints(Array.from({ length: 12 }, () => new T.Vector3())),
    new T.LineBasicMaterial({ color: '#e8bc85', transparent: true, opacity: 0.75, depthTest: false })) :
    new T.Mesh(new T.TorusGeometry(entry.radius, 0.0004, 6, 64), new T.MeshBasicMaterial({ color: '#e8bc85', transparent: true, opacity: 0.9, depthTest: false }));
  entrance.userData.contactEntrance = true;
  if (!anatomy.pelvic) { entrance.position.set(...entry.point); entrance.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), new T.Vector3(...entry.tangent)); }
  entrance.renderOrder = 10; scene.add(entrance);
  for (const station of anatomy.stations) anatomyPoints.push(new T.Vector3(...station.point));
  const anatomyBounds = new T.Box3().setFromPoints(anatomyPoints);
  const center = anatomyBounds.getCenter(new T.Vector3()), section = new T.Plane(new T.Vector3(0, 0, -1), center.z);
  const abdomen = anatomy.abdomen ? createAbdomenView(anatomy.abdomen) : undefined;
  if (abdomen) { abdomen.group.userData.contactAbdomen = true; scene.add(abdomen.group); }
  const pathGroup = new T.Group(); scene.add(pathGroup);
  const routeLine = new T.Line(new T.BufferGeometry().setFromPoints(anatomy.stations.map(station => new T.Vector3(...station.point))),
    new T.LineDashedMaterial({ color: anatomy.pelvic ? '#8bdbd8' : '#a6bdcc', dashSize: 0.004, gapSize: 0.003, transparent: true, opacity: 0.6, depthTest: false }));
  routeLine.computeLineDistances(); routeLine.renderOrder = 5; pathGroup.add(routeLine);
  routeLine.userData.contactPath = anatomy.pelvic ? 'vaginal-vault' : 'bowel';
  const pelvicPath = createPelvicPathView(anatomy);
  if (pelvicPath) pathGroup.add(pelvicPath.group);
  const axisGeometry = new T.BufferGeometry(), axisMaterial = new T.LineBasicMaterial({ color: '#7be7ed', depthTest: false, transparent: true, opacity: 0.9 });
  const axisLine = new T.Line(axisGeometry, axisMaterial); axisLine.renderOrder = 6; axisLine.frustumCulled = false; pathGroup.add(axisLine);
  const contactsGeometry = new T.BufferGeometry(), contactsMaterial = new T.LineBasicMaterial({ color: '#ffc184', depthTest: false, transparent: true, opacity: 0.6 });
  const contactPositions = new T.BufferAttribute(new Float32Array(anatomy.stations.length * 40 * 3), 3).setUsage(T.DynamicDrawUsage);
  contactsGeometry.setAttribute('position', contactPositions); contactsGeometry.setDrawRange(0, 0);
  const contactLines = new T.LineSegments(contactsGeometry, contactsMaterial); contactLines.renderOrder = 6; contactLines.frustumCulled = false; pathGroup.add(contactLines);
  contactLines.userData.contactSections = true;
  const tip = new T.Mesh(new T.SphereGeometry(0.0014, 10, 8), new T.MeshBasicMaterial({ color: '#7be7ed', depthTest: false }));
  tip.renderOrder = 7; pathGroup.add(tip);
  let current: View | undefined, shownMold: Mold | undefined, model: ReturnType<typeof createMoldView> | undefined;
  let overlay: ReturnType<typeof createXrayMoldOverlay> | undefined, previousField: Float32Array | undefined, previousPose: Float32Array | undefined;
  let previousSurface: ContactFrame['surfacePoints'];
  let scales = new Float32Array(), lost = false, disposed = false, resetToken = 0, viewWidth = 0, viewHeight = 0;
  let angle: 'oblique' | 'front' | 'side' = 'oblique';
  function draw() {
    if (disposed || lost) return;
    pelvicPath?.layout(camera, viewWidth || host.clientWidth, viewHeight || host.clientHeight);
    renderer.render(scene, camera);
  }
  function fit(animate = false) {
    let points = anatomyPoints.slice();
    const addSection = (point: T.Vector3, radius: number) => {
      for (const axis of [new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1)]) {
        points.push(point.clone().addScaledVector(axis, radius), point.clone().addScaledVector(axis, -radius));
      }
    };
    if (current) {
      const { frame, mold, entryAngle, framing } = current;
      const direction = new T.Vector3(...entranceDirection(anatomy.stations, entryAngle));
      if (framing === 'contact') {
        points = [];
        if (anatomy.pelvic) {
          const wall = walls.find(item => item.part.elasticWall)!;
          const positions = wall.mesh.geometry.getAttribute('position');
          for (let index = 0; index < positions.count; index++) addSection(new T.Vector3().fromBufferAttribute(positions, index), 0.003);
        } else {
          const near = Math.max(0, frame.advance - 0.06), far = Math.max(0.08, frame.advance + 0.045);
          anatomy.stations.forEach((station, index) => {
            if (station.arc >= near && station.arc <= far) addSection(new T.Vector3(...station.point), station.radius + frame.field[index * 4] + 0.006);
          });
        }
      }
      if (framing === 'prop') {
        const positions = model!.mesh.geometry.getAttribute('position');
        for (let i = 0; i < positions.count; i++) points.push(new T.Vector3().fromBufferAttribute(positions, i));
        addSection(new T.Vector3(...entry.point).addScaledVector(direction, -mold.length - 0.018), mold.rings[0].radius);
      } else if (frame.advance < 0.1) {
        // Keep the entrance and a visible external shaft in anatomical and contact views.
        const outside = Math.min(mold.length + 0.018, framing === 'contact' ? 0.055 : 0.085);
        addSection(new T.Vector3(...entry.point).addScaledVector(direction, -outside), profileRadius(mold, Math.max(0, mold.length - outside)));
      }
      if (abdomen && current.showAbdomen && framing !== 'contact') {
        abdomen.group.traverse(object => {
          if (!(object instanceof T.Mesh)) return;
          const positions = object.geometry.getAttribute('position');
          for (let i = 0; i < positions.count; i++) points.push(new T.Vector3().fromBufferAttribute(positions, i));
        });
      }
    }
    const bounds = new T.Box3().setFromPoints(points);
    const target = bounds.getCenter(new T.Vector3());
    const anterior = anatomy.module === 'bowel' ? -1 : 1;
    const direction = (angle === 'front' ? new T.Vector3(0, 0.04, anterior) : angle === 'side' ? new T.Vector3(1, 0.04, 0.06 * anterior) : new T.Vector3(0.55, 0.18, anterior)).normalize();
    const right = new T.Vector3().crossVectors(camera.up, direction).normalize(), up = new T.Vector3().crossVectors(direction, right).normalize();
    const tangent = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
    let distance = 0;
    for (const point of points) {
      const offset = point.clone().sub(target), depth = offset.dot(direction);
      distance = Math.max(distance, depth + Math.abs(offset.dot(right)) * 1.12 / (tangent * camera.aspect), depth + Math.abs(offset.dot(up)) * 1.12 / tangent);
    }
    const destination = target.clone().addScaledVector(direction, Math.max(0.12, distance));
    cancelAnimationFrame(resetToken);
    const origin = camera.position.clone(), originalTarget = controls.target.clone(), started = performance.now();
    const pose = (progress: number) => {
      camera.position.lerpVectors(origin, destination, progress); controls.target.lerpVectors(originalTarget, target, progress);
      camera.lookAt(controls.target); camera.updateMatrixWorld(); draw();
    };
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { pose(1); controls.update(); return; }
    const tick = (now: number) => {
      if (disposed || lost) return;
      const progress = Math.min(1, (now - started) / 450); pose(1 - (1 - progress) ** 3);
      if (progress < 1) resetToken = requestAnimationFrame(tick); else controls.update();
    };
    resetToken = requestAnimationFrame(tick);
  }
  const observer = new ResizeObserver(() => {
    if (disposed || lost || !host.clientWidth || !host.clientHeight || (viewWidth === host.clientWidth && viewHeight === host.clientHeight)) return;
    viewWidth = host.clientWidth; viewHeight = host.clientHeight;
    renderer.setSize(viewWidth, viewHeight); camera.aspect = viewWidth / viewHeight; camera.updateProjectionMatrix(); fit();
  }); observer.observe(host);
  const cancelReset = () => cancelAnimationFrame(resetToken);
  controls.addEventListener('change', draw); controls.addEventListener('start', cancelReset);
  const contextLost = (event: Event) => { event.preventDefault(); lost = true; cancelReset(); onInterrupted(); };
  renderer.domElement.addEventListener('webglcontextlost', contextLost); fit();
  return {
    update(next: View) {
      if (lost || disposed) return;
      const reframing = current?.framing !== next.framing || current?.entryAngle !== next.entryAngle || current?.showAbdomen !== next.showAbdomen || current?.abdomenScale !== next.abdomenScale || shownMold !== next.mold;
      current = next;
      pelvicPath?.update(next.frame, next.language);
      if (next.frame.channelCenters) {
        const positions = routeLine.geometry.getAttribute('position') as T.BufferAttribute;
        const centers = next.frame.channelCenters, last = centers.length / 3 - 1;
        anatomy.stations.forEach((_station, index) => {
          const coordinate = index / (anatomy.stations.length - 1) * last, before = Math.min(last - 1, Math.floor(coordinate)), fraction = coordinate - before;
          positions.setXYZ(index, ...[0, 1, 2].map(axis => centers[before * 3 + axis] * (1 - fraction) + centers[(before + 1) * 3 + axis] * fraction) as [number, number, number]);
        });
        positions.needsUpdate = true; routeLine.computeLineDistances();
      }
      if (next.frame.surfacePoints !== previousSurface) {
        for (const { part, mesh, base } of walls) {
          const positions = mesh.geometry.getAttribute('position') as T.BufferAttribute;
          (positions.array as Float32Array).set(next.frame.surfacePoints?.get(part.id) ?? base);
          positions.needsUpdate = true; mesh.geometry.computeVertexNormals();
        }
        previousSurface = next.frame.surfacePoints;
      }
      if (shownMold !== next.mold) {
        if (model) { scene.remove(model.mesh); model.mesh.geometry.dispose(); model.mesh.material.dispose(); }
        overlay?.removeFromParent(); overlay?.material.dispose();
        model = createMoldView(next.mold); overlay = createXrayMoldOverlay(model.mesh); scene.add(model.mesh, overlay); shownMold = next.mold;
        scales = new Float32Array(next.mold.rings.length).fill(1);
        axisGeometry.dispose(); axisGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(next.mold.rings.length * 3), 3).setUsage(T.DynamicDrawUsage));
        previousPose = undefined;
      }
      model!.update(next.frame.pose, scales); overlay!.visible = next.xray;
      if (previousField !== next.frame.field || next.frame.contactOutline) {
        data.set(next.frame.field); field.needsUpdate = true;
        let count = 0;
        anatomy.stations.forEach((station, index) => {
          if (next.frame.contactOutline) return;
          if (index % 3 || next.frame.field[index * 4 + 3] <= 0) return;
          const radius = station.radius + next.frame.field[index * 4];
          for (let side = 0; side < 20; side++) for (const angle of [side / 20 * Math.PI * 2, (side + 1) / 20 * Math.PI * 2]) {
            contactPositions.setXYZ(count++, ...station.point.map((coordinate, axis) => coordinate + radius * (station.normal[axis] * Math.cos(angle) + station.binormal[axis] * Math.sin(angle))) as [number, number, number]);
          }
        });
        if (next.frame.contactOutline) {
          const outline = next.frame.contactOutline, sides = 12, rows = outline.length / (sides * 3);
          for (let row = 0; row < rows; row++) {
            const station = Math.round(row / (rows - 1) * (anatomy.stations.length - 1));
            if (row % 3 || next.frame.field[station * 4 + 3] <= 1) continue;
            for (let side = 0; side < sides; side++) for (const at of [side, (side + 1) % sides]) {
              const offset = (row * sides + at) * 3;
              contactPositions.setXYZ(count++, outline[offset], outline[offset + 1], outline[offset + 2]);
            }
          }
        }
        contactsGeometry.setDrawRange(0, count); contactPositions.needsUpdate = true; previousField = next.frame.field;
      }
      if (previousPose !== next.frame.pose) {
        const positions = axisGeometry.getAttribute('position') as T.BufferAttribute;
        let count = 0;
        next.mold.rings.forEach((ring, index) => {
          if (next.frame.advance - next.mold.length + ring.height >= -0.003) positions.setXYZ(count++, next.frame.pose[index * 9], next.frame.pose[index * 9 + 1], next.frame.pose[index * 9 + 2]);
        });
        axisGeometry.setDrawRange(0, count); positions.needsUpdate = true; previousPose = next.frame.pose;
      }
      tip.position.fromArray(next.frame.pose, next.frame.pose.length - 9); tip.visible = next.frame.inside > 0;
      pathGroup.visible = next.path;
      abdomen?.update(next.frame.abdomen, next.frame.bulge, next.xray, next.showAbdomen, next.abdomenScale, next.frame.abdomenPoints);
      for (const { part, mesh } of walls) {
        mesh.visible = !part.context || next.context;
        mesh.material.opacity = part.context ? 0.17 : next.xray ? next.selected === part.id ? 0.87 : 0.48 : 1;
        mesh.material.depthWrite = !next.xray && !part.context;
        mesh.material.emissive.set(next.selected === part.id ? '#523b27' : '#000000');
        const clipped = next.cutaway && !part.context;
        if ((mesh.material.clippingPlanes?.length ?? 0) !== (clipped ? 1 : 0)) { mesh.material.clippingPlanes = clipped ? [section] : []; mesh.material.needsUpdate = true; }
      }
      if (anatomy.pelvic && next.frame.contactOutline) {
        const positions = entrance.geometry.getAttribute('position') as T.BufferAttribute;
        (positions.array as Float32Array).set(next.frame.contactOutline.subarray(0, 36)); positions.needsUpdate = true;
      } else if (!anatomy.pelvic) entrance.scale.setScalar((entry.radius + next.frame.field[0]) / entry.radius);
      entrance.visible = next.path;
      if (reframing) fit(); else draw();
    },
    measure(frame: ContactFrame) { return walls.map(({ part, binding }) => measureContactPart(part, binding, frame, anatomy)); },
    view(next: typeof angle) { angle = next; fit(true); },
    resetView() { angle = 'oblique'; fit(true); },
    setRenderScale(scale: number) { if (!lost && renderer.getPixelRatio() !== deviceScale * scale) { renderer.setPixelRatio(deviceScale * scale); draw(); } },
    dispose() {
      disposed = true; cancelReset(); observer.disconnect(); controls.dispose();
      controls.removeEventListener('change', draw); controls.removeEventListener('start', cancelReset);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      overlay?.removeFromParent(); overlay?.material.dispose();
      pelvicPath?.dispose();
      scene.traverse(object => { if (object instanceof T.Mesh || object instanceof T.Line) { object.geometry.dispose(); (object.material as T.Material).dispose(); } });
      field.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
