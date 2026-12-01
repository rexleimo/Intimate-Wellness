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
import { createPelvicScaleGuide } from './pelvic-scale-guide.ts';
import { evaluatePelvicIllustration } from './pelvic-illustration-deform.ts';
import { createMeshNormalUpdater } from './pelvic-mesh-normals.ts';

type View = { frame: ContactFrame; prevKeyFrame?: ContactFrame; nextKeyFrame?: ContactFrame; keyBlend?: number; mold: Mold; entryAngle: number; xray: boolean; context: boolean; cutaway: boolean; framing: ContactFraming; path: boolean; showAbdomen: boolean; abdomenScale: number; scaleGuide?: boolean; maxAdvance?: number; selected: string | null; language: StudyLanguage };
export function openContactViewport(host: HTMLDivElement, anatomy: ContactAnatomy, onInterrupted: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor('#12161b'); renderer.outputColorSpace = T.SRGBColorSpace; renderer.localClippingEnabled = true;
  const deviceScale = Math.min(devicePixelRatio, 2);
  const minCrispScale = Math.min(deviceScale, Math.max(1, deviceScale * 0.8));
  renderer.setPixelRatio(deviceScale);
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
  const isPelvicIllustration = Boolean(anatomy.pelvic?.illustration);
  const walls = anatomy.parts.map(part => {
    const binding = bindContactPart(part, anatomy), geometry = new T.BufferGeometry();
    const posAttr = new T.Float32BufferAttribute(part.points.flat(), 3);
    if (!part.fixed) posAttr.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('position', posAttr);
    geometry.setIndex(part.faces.flat());
    const updateNormals = part.fixed ? null : createMeshNormalUpdater(geometry);
    if (updateNormals) updateNormals(); else geometry.computeVertexNormals();
    geometry.setAttribute('contactIndex', new T.BufferAttribute(binding.indices, 1));
    geometry.setAttribute('contactDirection', new T.BufferAttribute(binding.directions, 3));
    geometry.setAttribute('contactDistance', new T.BufferAttribute(binding.distances, 1));
    geometry.setAttribute('contactCoupling', new T.BufferAttribute(binding.coupling, 1));
    const heatAttr = isPelvicIllustration ? new T.BufferAttribute(new Float32Array(part.points.length), 1).setUsage(T.DynamicDrawUsage) : undefined;
    if (heatAttr) geometry.setAttribute('pelvicHeat', heatAttr);
    const primaryPelvic = isPelvicIllustration && !part.context;
    const material = new T.MeshStandardMaterial({
      color: part.color,
      side: T.DoubleSide,
      transparent: true,
      opacity: part.context ? 0.18 : 0.65,
      roughness: primaryPelvic ? 0.44 : 0.7,
      metalness: primaryPelvic ? 0.04 : 0,
    });
    material.forceSinglePass = true;
    material.onBeforeCompile = shader => {
      if (isPelvicIllustration) {
        shader.vertexShader = 'attribute float pelvicHeat;\nvarying float vPelvicHeat;\n' + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPelvicHeat = pelvicHeat;');
        shader.fragmentShader = 'varying float vPelvicHeat;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          float h = clamp(vPelvicHeat, 0.0, 1.5);
          vec3 amber = vec3(1.0, 0.70, 0.30);
          vec3 crimson = vec3(0.96, 0.24, 0.22);
          vec3 heatColor = h < 0.65 ? mix(diffuseColor.rgb, amber, smoothstep(0.08, 0.65, h) * 0.72) : mix(mix(diffuseColor.rgb, amber, 0.72), crimson, smoothstep(0.65, 1.25, h) * 0.85);
          diffuseColor.rgb = heatColor;`);
        return;
      }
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
    material.customProgramCacheKey = () => isPelvicIllustration ? 'pelvic-illustration-heat-v1' : anatomy.pelvic ? 'pelvic-elastic-surface-v1' : 'contact-annular-deformation-v2';
    const mesh = new T.Mesh(geometry, material); mesh.frustumCulled = false; mesh.userData.contactPart = part.id; scene.add(mesh);
    if (!part.context || ['ovaries', 'tubes'].includes(part.id)) for (const point of part.points) anatomyPoints.push(new T.Vector3(...point));
    return { part, mesh, binding, base: new Float32Array(part.points.flat()), heatAttr, updateNormals };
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
  const center = anatomyBounds.getCenter(new T.Vector3());
  // For the pelvic/uterine module, mid-sagittal cut cleanly exposes bladder, vagina, cervix, uterus cavity & rectum in profile!
  const section = isPelvicIllustration
    ? new T.Plane(new T.Vector3(-1, 0, 0), anatomy.stations[0].point[0] + 0.001)
    : new T.Plane(new T.Vector3(0, 0, -1), center.z);
  const abdomen = anatomy.abdomen ? createAbdomenView(anatomy.abdomen) : undefined;
  if (abdomen) { abdomen.group.userData.contactAbdomen = true; scene.add(abdomen.group); }
  const pathGroup = new T.Group(); scene.add(pathGroup);
  const routeLine = new T.Line(new T.BufferGeometry().setFromPoints(anatomy.stations.map(station => new T.Vector3(...station.point))),
    new T.LineDashedMaterial({ color: anatomy.pelvic ? '#8bdbd8' : '#a6bdcc', dashSize: 0.004, gapSize: 0.003, transparent: true, opacity: 0.6, depthTest: false }));
  routeLine.computeLineDistances(); routeLine.renderOrder = 5; pathGroup.add(routeLine);
  routeLine.userData.contactPath = anatomy.pelvic ? 'vaginal-vault' : 'bowel';
  const pelvicPath = createPelvicPathView(anatomy);
  if (pelvicPath) pathGroup.add(pelvicPath.group);
  const scaleGuide = createPelvicScaleGuide(anatomy);
  if (scaleGuide) scene.add(scaleGuide.group);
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
  let previousSurface: ContactFrame['surfacePoints'], previousPelvicState: ContactFrame['pelvicState'];
  let scales = new Float32Array(), lost = false, disposed = false, resetToken = 0, viewWidth = 0, viewHeight = 0;
  let angle: 'oblique' | 'front' | 'side' = 'oblique';
  function draw() {
    if (disposed || lost) return;
    pelvicPath?.layout(camera, viewWidth || host.clientWidth, viewHeight || host.clientHeight);
    scaleGuide?.layout(camera, viewWidth || host.clientWidth, viewHeight || host.clientHeight);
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
      } else if (isPelvicIllustration || frame.advance < 0.1) {
        // Keep the entrance and a clear external shaft span visible so blocked excess & external buckling are always clear!
        const maxExtShow = isPelvicIllustration ? (framing === 'contact' ? 0.075 : 0.135) : (framing === 'contact' ? 0.055 : 0.085);
        const outside = Math.min(Math.max(frame.outside, mold.length - Math.max(0, frame.advance)) + 0.018, maxExtShow);
        addSection(new T.Vector3(...entry.point).addScaledVector(direction, -outside), profileRadius(mold, Math.max(0, mold.length - outside)));
      }
      if (abdomen && current.showAbdomen && framing !== 'contact') {
        abdomen.group.traverse(object => {
          if (!(object instanceof T.Mesh)) return;
          const positions = object.geometry.getAttribute('position');
          for (let i = 0; i < positions.count; i++) points.push(new T.Vector3().fromBufferAttribute(positions, i));
        });
      }
      if (scaleGuide && current.scaleGuide && framing === 'anatomy') {
        for (const p of scaleGuide.boundsPoints) points.push(p.clone());
      }
    }
    const bounds = new T.Box3().setFromPoints(points);
    const target = bounds.getCenter(new T.Vector3());
    const anterior = anatomy.module === 'bowel' ? -1 : 1;
    const obliqueDir = isPelvicIllustration ? new T.Vector3(0.84, 0.14, 0.56) : new T.Vector3(0.55, 0.18, anterior);
    const direction = (angle === 'front' ? new T.Vector3(0, 0.04, anterior) : angle === 'side' ? new T.Vector3(1, 0.04, 0.06 * anterior) : obliqueDir).normalize();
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
  let lastAppearanceKey = '';
  return {
    update(next: View) {
      if (lost || disposed) return;
      const reframing = current?.framing !== next.framing || current?.entryAngle !== next.entryAngle || current?.showAbdomen !== next.showAbdomen || current?.abdomenScale !== next.abdomenScale || current?.scaleGuide !== next.scaleGuide || shownMold !== next.mold;
      current = next;
      pelvicPath?.update(next.frame, next.language);
      if (scaleGuide) {
        scaleGuide.group.visible = Boolean(next.scaleGuide);
        if (next.scaleGuide) scaleGuide.update(next.frame, next.mold.length, next.maxAdvance ?? next.frame.inside, next.language);
      }
      if (next.frame.channelCenters) {
        const positions = routeLine.geometry.getAttribute('position') as T.BufferAttribute;
        const centers = next.frame.channelCenters, last = centers.length / 3 - 1;
        const stationCount = anatomy.stations.length;
        for (let index = 0; index < stationCount; index++) {
          const coordinate = index / (stationCount - 1) * last;
          const before = Math.min(last - 1, Math.floor(coordinate));
          const fraction = coordinate - before;
          const i0 = before * 3, i1 = i0 + 3, inv = 1 - fraction;
          positions.setXYZ(
            index,
            centers[i0] * inv + centers[i1] * fraction,
            centers[i0 + 1] * inv + centers[i1 + 1] * fraction,
            centers[i0 + 2] * inv + centers[i1 + 2] * fraction,
          );
        }
        positions.needsUpdate = true; routeLine.computeLineDistances();
      }
      if (next.frame.pelvicState && next.frame.pelvicState !== previousPelvicState) {
        const useLerp = Boolean(
          next.prevKeyFrame?.pelvicState && next.nextKeyFrame?.pelvicState
          && next.keyBlend !== undefined && next.keyBlend > 0.001 && next.keyBlend < 0.999,
        );
        if (useLerp) {
          const d0 = evaluatePelvicIllustration(anatomy, next.prevKeyFrame!);
          const d1 = evaluatePelvicIllustration(anatomy, next.nextKeyFrame!);
          const w = next.keyBlend!;
          if (d0 && d1) {
            for (const { part, mesh, base, heatAttr, updateNormals } of walls) {
              if (part.fixed) continue;
              const p0 = d0.positions.get(part.id) ?? base;
              const p1 = d1.positions.get(part.id) ?? base;
              const positions = mesh.geometry.getAttribute('position') as T.BufferAttribute;
              const dst = positions.array as Float32Array;
              for (let i = 0; i < dst.length; i++) dst[i] = p0[i] + (p1[i] - p0[i]) * w;
              positions.needsUpdate = true;
              updateNormals?.();
              if (heatAttr) {
                const h0 = d0.heat.get(part.id);
                const h1 = d1.heat.get(part.id);
                const hDst = heatAttr.array as Float32Array;
                if (h0 && h1) {
                  for (let i = 0; i < hDst.length; i++) hDst[i] = h0[i] + (h1[i] - h0[i]) * w;
                } else hDst.fill(0);
                heatAttr.needsUpdate = true;
              }
            }
          }
        } else {
          const deformed = evaluatePelvicIllustration(anatomy, next.frame);
          if (deformed) {
            for (const { part, mesh, base, heatAttr, updateNormals } of walls) {
              if (part.fixed) continue;
              const positions = mesh.geometry.getAttribute('position') as T.BufferAttribute;
              (positions.array as Float32Array).set(deformed.positions.get(part.id) ?? base);
              positions.needsUpdate = true;
              updateNormals?.();
              if (heatAttr) {
                const h = deformed.heat.get(part.id);
                if (h) (heatAttr.array as Float32Array).set(h);
                else (heatAttr.array as Float32Array).fill(0);
                heatAttr.needsUpdate = true;
              }
            }
          }
        }
        previousPelvicState = next.frame.pelvicState;
      } else if (next.frame.surfacePoints !== previousSurface) {
        for (const { part, mesh, base, updateNormals } of walls) {
          if (part.fixed) continue;
          const positions = mesh.geometry.getAttribute('position') as T.BufferAttribute;
          (positions.array as Float32Array).set(next.frame.surfacePoints?.get(part.id) ?? base);
          positions.needsUpdate = true;
          updateNormals?.();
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
      const appearanceKey = `${Number(next.xray)}|${Number(next.context)}|${Number(next.cutaway)}|${next.selected ?? ''}`;
      if (appearanceKey !== lastAppearanceKey) {
        lastAppearanceKey = appearanceKey;
        for (const { part, mesh } of walls) {
          mesh.visible = !part.context || next.context;
          const pelvicCutOpaque = isPelvicIllustration && next.cutaway && !part.context;
          mesh.material.opacity = part.context ? (isPelvicIllustration && next.cutaway ? 0.14 : 0.17) : pelvicCutOpaque ? (next.selected === part.id ? 0.96 : 0.84) : next.xray ? next.selected === part.id ? 0.87 : 0.56 : 1;
          mesh.material.depthWrite = (!next.xray && !part.context) || pelvicCutOpaque;
          mesh.material.emissive.set(next.selected === part.id ? '#523b27' : '#000000');
          const clipped = next.cutaway && (!part.context || (isPelvicIllustration && ['bladder', 'rectum'].includes(part.id)));
          if ((mesh.material.clippingPlanes?.length ?? 0) !== (clipped ? 1 : 0)) { mesh.material.clippingPlanes = clipped ? [section] : []; mesh.material.needsUpdate = true; }
        }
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
    setRenderScale(scale: number, redraw = true) {
      if (lost) return;
      // Never drop below crisp native CSS pixel ratio (prevents sudden blurry 0.5x canvas flashing on CPU frames!)
      const nextRatio = Math.max(minCrispScale, deviceScale * scale);
      if (renderer.getPixelRatio() !== nextRatio) {
        renderer.setPixelRatio(nextRatio);
        if (redraw) draw();
      }
    },
    dispose() {
      disposed = true; cancelReset(); observer.disconnect(); controls.dispose();
      controls.removeEventListener('change', draw); controls.removeEventListener('start', cancelReset);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      overlay?.removeFromParent(); overlay?.material.dispose();
      if (pelvicPath) { pelvicPath.group.removeFromParent(); pelvicPath.dispose(); }
      if (scaleGuide) { scaleGuide.group.removeFromParent(); scaleGuide.dispose(); }
      scene.traverse(object => { if (object instanceof T.Mesh || object instanceof T.Line) { object.geometry.dispose(); (object.material as T.Material).dispose(); } });
      field.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
