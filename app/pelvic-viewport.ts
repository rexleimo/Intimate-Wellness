import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { abdominalSurface } from './pelvic-abdomen.ts';
import { createAbdomenView } from './pelvic-abdomen-view.ts';
import { createAnalCanalView } from './pelvic-anal-canal-view.ts';
import { createMeshNormalUpdater } from './pelvic-mesh-normals.ts';
import { createMoldView, type Mold } from './pelvic-mold.ts';
import { createXrayMoldOverlay, styleXrayTissue } from './pelvic-xray-material.ts';
import { partOrgan, type Reference } from './pelvic-reference.ts';
import { stationAt, type Route } from './pelvic-route.ts';
import { BOWEL_FLEXURES } from './pelvic-tissue-response.ts';
import type { DistanceLocation, DistanceSegmentId } from './pelvic-distance-route.ts';
import { REST_OFFSET, type InsertionFrame } from './pelvic-insertion.ts';
import { STEPS, type Vec } from './pelvic-solver.ts';
import { studyText, type StudyLanguage } from './pelvic-i18n.ts';
import { anatomyFraming, createKneelingGuide, orientPelvicAnatomy, sideOverviewFraming, SIDE_EYE, UPRIGHT_EYE,
  type PelvicPosture } from './pelvic-view-posture.ts';

type ViewState = { mold: Mold; frame: InsertionFrame; xray: boolean; closeUp: boolean; showAbdomen: boolean; abdomenScale: number; trailPoints: Vec[];
  showOutline: boolean; organTrace?: { points: Vec[]; current: number }; tourIds?: readonly string[];
  inspectedSegment: DistanceSegmentId | null; posture: PelvicPosture; moldBounds?: Vec[]; lengthPoint?: DistanceLocation;
  lengthOnly: boolean; language: StudyLanguage };

export function openPelvicViewport(host: HTMLDivElement, reference: Reference, route: Route, onInterrupted: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setClearColor('#12161b');
  const deviceScale = Math.min(window.devicePixelRatio, 1.75);
  renderer.setPixelRatio(deviceScale);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);

  const scene = new T.Scene();
  const anatomy = new T.Group();
  const kneelingGuide = createKneelingGuide();
  scene.add(anatomy, kneelingGuide.group);
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.005, 4);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = 0.75;
  controls.maxZoom = 3.4;
  controls.target.set(0, 0, 0.1);
  camera.position.copy(controls.target).add(UPRIGHT_EYE);
  controls.update();
  scene.add(new T.HemisphereLight(0xf4f7ff, 0x6e7999, 1.24));
  const key = new T.DirectionalLight(0xfff5e9, 3.10);
  key.position.set(-0.45, -0.56, 0.82);
  const rim = new T.DirectionalLight(0xa9d6ff, 2.4);
  rim.position.set(0.50, 0.36, 0.46);
  const fill = new T.DirectionalLight(0xffe6dd, 0.58);
  fill.position.set(0.29, -0.68, -0.60);
  scene.add(key, rim, fill);

  const organPoints: Vec[] = [route.stations[0].point.toArray()];
  const walls = reference.parts.flatMap(part => {
    const organ = partOrgan(part.id);
    if (!organ) return [];
    organPoints.push(...part.points);
    const id = part.id.slice(4);
    const geometry = new T.BufferGeometry();
    const rest = new Float32Array(part.points.flat());
    const position = new T.BufferAttribute(rest.slice(), 3).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setIndex(part.faces.flat());
    const updateNormals = createMeshNormalUpdater(geometry);
    updateNormals();
    const base = new T.Color(organ.color);
    const dynamicColor = route.segments.some(segment => segment.id === id) || id === '0512' || id === '0513' ||
      BOWEL_FLEXURES.some(flexure => flexure.id === id);
    const material = new T.MeshStandardMaterial({ color: dynamicColor ? '#ffffff' : base,
      vertexColors: dynamicColor, roughness: 0.76, side: T.DoubleSide });
    styleXrayTissue(material);
    const vertexColor = new T.BufferAttribute(new Float32Array(rest.length), 3).setUsage(T.DynamicDrawUsage);
    if (dynamicColor) {
      for (let i = 0; i < vertexColor.count; i++) vertexColor.setXYZ(i, base.r, base.g, base.b);
      geometry.setAttribute('color', vertexColor);
    }
    const mesh = new T.Mesh(geometry, material);
    mesh.frustumCulled = false;
    anatomy.add(mesh);
    const opacity = organ.id === 'small' ? 0.14 : organ.id === 'bone' ? 0.26 : 0.43;
    return [{ id, mesh, position, material, rest, base, opacity, vertexColor, updateNormals,
      model: undefined as Float32Array | undefined, heatmap: undefined as Float32Array | undefined }];
  });
  let prop: ReturnType<typeof createMoldView> | undefined;
  let propOverlay: ReturnType<typeof createXrayMoldOverlay> | undefined;
  let displayedMold: Mold | undefined;

  const trailGeometry = new T.BufferGeometry();
  const trailPosition = new T.Float32BufferAttribute(new Float32Array((STEPS + 1) * 3), 3).setUsage(T.DynamicDrawUsage);
  trailGeometry.setAttribute('position', trailPosition);
  const trail = new T.Line(trailGeometry, new T.LineBasicMaterial({ color: '#d3e2e7', opacity: 0.72,
    transparent: true, depthWrite: false, depthTest: false }));
  trail.renderOrder = 7;
  trail.frustumCulled = false;
  anatomy.add(trail);
  let activeTrail: Vec[] | undefined;
  const organLine = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: '#b4aaff', opacity: 0.93,
    transparent: true, depthWrite: false, depthTest: false }));
  const organPosition = new T.Float32BufferAttribute(new Float32Array((STEPS + 1) * 3), 3).setUsage(T.DynamicDrawUsage);
  organLine.geometry.setAttribute('position', organPosition);
  organLine.frustumCulled = false;
  organLine.renderOrder = 12;
  const organPoint = new T.Mesh(new T.SphereGeometry(0.0024, 10, 8),
    new T.MeshBasicMaterial({ color: '#c3baff', depthTest: false, depthWrite: false }));
  organPoint.renderOrder = 13;
  anatomy.add(organLine, organPoint);
  let activeOrganTrace: Vec[] | undefined;

  const skin = new T.LineSegments(new T.BufferGeometry().setFromPoints(reference.perineum.profile.map(p => new T.Vector3(...p))),
    new T.LineBasicMaterial({ color: '#8993a0', opacity: 0.27, transparent: true, depthWrite: false }));
  const analCanal = createAnalCanalView(route, partOrgan('HRAF0524')!.color);
  anatomy.add(skin, analCanal.group);

  const surface = abdominalSurface(reference);
  const abdomen = createAbdomenView(surface);
  const abdominalPoints = [...organPoints, ...surface.points];
  anatomy.add(abdomen.group);

  const segmentLabel = document.createElement('span');
  segmentLabel.className = 'pelvic-label pelvic-label-segment';
  host.appendChild(segmentLabel);
  const segmentLine = document.createElement('span');
  segmentLine.className = 'pelvic-segment-line';
  const segmentDot = document.createElement('span');
  segmentDot.className = 'pelvic-segment-dot';
  host.appendChild(segmentLine);
  host.appendChild(segmentDot);
  const lengthLabel = document.createElement('span');
  lengthLabel.className = 'pelvic-label pelvic-length-label';
  const lengthDot = document.createElement('span');
  lengthDot.className = 'pelvic-segment-dot pelvic-length-dot';
  const lengthCoordinate = new T.Vector3();
  for (const marker of [lengthLabel, lengthDot]) {
    marker.hidden = true;
    marker.setAttribute('aria-hidden', 'true');
    host.appendChild(marker);
  }
  const canalCenter = stationAt(route, route.segments[0].end / 2).point;
  const segmentPoint = new T.Vector3();
  let current: ViewState | undefined;
  let posture: PelvicPosture | undefined;
  let interrupted = false;
  let framing = 0.22;
  let horizontalFit = 0.15;
  let resetToken = 0;
  const heat = new T.Color('#ffd9a5');
  const color = new T.Color();
  let restBase = new T.Vector3();
  let viewWidth = 0, viewHeight = 0;
  const labelPositions = new Map<HTMLElement, { x: number; y: number; left: number; top: number; width: number; height: number; text: string | null }>();

  function placeLabel(element: HTMLElement, point: T.Vector3, offsetX: number, offsetY: number) {
    const screen = anatomy.localToWorld(point.clone()).project(camera);
    const x = (screen.x + 1) * viewWidth / 2;
    const y = (1 - screen.y) * viewHeight / 2;
    element.hidden = !viewWidth || !viewHeight || x < 0 || y < 0 || x > viewWidth || y > viewHeight;
    if (element.hidden) return;
    const previous = labelPositions.get(element);
    if (previous && previous.x === x && previous.y === y && previous.width === viewWidth && previous.height === viewHeight &&
      previous.text === element.textContent) return previous;
    const halfWidth = element.offsetWidth / 2 + 8;
    const left = T.MathUtils.clamp(x + offsetX, halfWidth, viewWidth - halfWidth);
    const top = T.MathUtils.clamp(y + offsetY, 16, viewHeight - 8);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    const position = { x, y, left, top, width:viewWidth, height:viewHeight, text:element.textContent };
    labelPositions.set(element, position);
    return position;
  }

  function placeSegment(state: ViewState, exterior: boolean) {
    const id = state.inspectedSegment;
    const data = id && !exterior && !state.tourIds && state.frame.segments.find(segment => segment.id === id);
    if (!data) {
      if (!segmentLabel.hidden) segmentLabel.hidden = segmentDot.hidden = segmentLine.hidden = true;
      return;
    }
    const center = data.id !== 'anal' ? state.frame.organCenters.get(data.id) : undefined;
    if (center) segmentPoint.set(...center);
    else segmentPoint.copy(canalCenter);
    const name = studyText(state.language, data.organ);
    const text = state.lengthOnly ? `${name} · ${studyText(state.language,'占位')} ${(data.occupied * 1000).toFixed(0)} mm` :
      `${name} · ${studyText(state.language,'外扩')} ${(data.wallShift * 1000).toFixed(1)} mm`;
    if (segmentLabel.textContent !== text) segmentLabel.textContent = text;
    const position = placeLabel(segmentLabel, segmentPoint, posture === 'kneeling' ? 89 : 109,
      posture === 'kneeling' ? -30 : 32);
    segmentDot.hidden = !position;
    segmentLine.hidden = !position;
    if (!position) return;
    const { x, y, left, top } = position;
    segmentDot.style.left = `${x}px`;
    segmentDot.style.top = `${y}px`;
    const dx = left - x, dy = top - y - 5;
    segmentLine.style.left = `${x}px`;
    segmentLine.style.top = `${y}px`;
    segmentLine.style.width = `${Math.hypot(dx, dy)}px`;
    segmentLine.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
  }

  function interrupt() {
    if (!interrupted) { interrupted = true; onInterrupted(); }
  }
  const contextLost = (event: Event) => { event.preventDefault(); interrupt(); };
  renderer.domElement.addEventListener('webglcontextlost', contextLost);

  function draw() {
    if (interrupted || !current) return;
    try {
      renderer.render(scene, camera);
      const exterior = !current.xray && current.showAbdomen && !current.tourIds;
      placeSegment(current, exterior);
      const target = current.lengthPoint;
      if (target) {
        const text = `${Math.round(target.distance * 1000)} mm · ${studyText(current.language,target.segment.organ)}`;
        if (lengthLabel.textContent !== text) lengthLabel.textContent = text;
        const position = placeLabel(lengthLabel, lengthCoordinate.fromArray(target.point), 0, -18);
        lengthDot.hidden = !position;
        if (position) {
          lengthDot.style.left = `${position.x}px`;
          lengthDot.style.top = `${position.y}px`;
        }
      } else lengthLabel.hidden = lengthDot.hidden = true;
    } catch (error) {
      console.warn('Pelvic view interrupted', error);
      interrupt();
    }
  }

  function setRenderScale(scale: number, redraw = true) {
    const pixelRatio = deviceScale * scale;
    if (interrupted || renderer.getPixelRatio() === pixelRatio) return;
    renderer.setPixelRatio(pixelRatio);
    if (redraw) draw();
  }

  function project() {
    const aspect = host.clientWidth / host.clientHeight;
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    const halfHeight = Math.max(framing, horizontalFit / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
  }

  function frameCamera(state: ViewState, resetDirection = false) {
    const touring = Boolean(state.tourIds);
    const side = state.posture === 'kneeling';
    const eye = side ? SIDE_EYE : UPRIGHT_EYE;
    const exterior = !touring && !state.xray && state.showAbdomen;
    let center: T.Vector3;
    if (state.closeUp || touring || exterior) {
      const points = exterior ? surface.points : state.showAbdomen && !touring ? abdominalPoints : organPoints;
      const fitMold = state.closeUp && !touring && !exterior && state.moldBounds;
      const bounds = anatomyFraming(fitMold ? [...points, ...fitMold] : points, anatomy.matrixWorld, eye);
      center = bounds.center;
      framing = bounds.halfHeight;
      horizontalFit = bounds.halfWidth;
    } else if (side) {
      const sideBounds = sideOverviewFraming(anatomy.localToWorld(restBase.clone()), host.clientWidth);
      center = sideBounds.center;
      framing = sideBounds.halfHeight;
      horizontalFit = sideBounds.halfWidth;
    } else {
      const low = restBase.z - 0.025;
      const high = 0.375;
      center = new T.Vector3(0, 0, (high + low) / 2);
      framing = (high - low) / 2 + 0.012;
      horizontalFit = 0.15;
    }
    camera.position.add(center.clone().sub(controls.target));
    controls.target.copy(center);
    if (resetDirection) {
      camera.position.copy(center).add(eye);
      camera.zoom = 1;
      camera.lookAt(center);
    }
    camera.updateMatrixWorld();
    project();
  }

  const observer = new ResizeObserver(() => {
    if (interrupted || !host.clientWidth || !host.clientHeight) return;
    if (viewWidth === host.clientWidth && viewHeight === host.clientHeight) return;
    viewWidth = host.clientWidth;
    viewHeight = host.clientHeight;
    renderer.setSize(viewWidth, viewHeight);
    if (current) frameCamera(current);
    draw();
  });
  observer.observe(host);
  controls.addEventListener('change', draw);

  function update(state: ViewState) {
    if (interrupted) return;
    const previous = current;
    const changedMold = displayedMold !== state.mold;
    if (!prop || changedMold) {
      propOverlay?.removeFromParent();
      propOverlay?.material.dispose();
      if (prop) {
        anatomy.remove(prop.mesh);
        prop.mesh.geometry.dispose();
        prop.mesh.material.dispose();
      }
      displayedMold = state.mold;
      prop = createMoldView(state.mold);
      propOverlay = createXrayMoldOverlay(prop.mesh);
      anatomy.add(prop.mesh, propOverlay);
      restBase = stationAt(route, REST_OFFSET - state.mold.length).point;
    }
    const changedPosture = posture !== state.posture;
    const changedFraming = previous?.closeUp !== state.closeUp;
    if (changedPosture || changedFraming) stopReset();
    if (changedPosture) {
      posture = state.posture;
      orientPelvicAnatomy(anatomy, posture, route.stations[0].point);
      fill.visible = posture === 'kneeling';
    }
    current = state;
    const { frame, xray, tourIds, showAbdomen, organTrace, trailPoints } = state;
    const touring = Boolean(tourIds);
    kneelingGuide.group.visible = state.showOutline && posture === 'kneeling' && !touring;
    if (kneelingGuide.group.visible) kneelingGuide.updateOpening(frame.analPose, frame.analOpening[0]);
    skin.visible = state.showOutline && !kneelingGuide.group.visible;
    const exterior = !touring && !xray && showAbdomen;
    for (const wall of walls) {
      wall.mesh.visible = !exterior;
      if (exterior) continue;
      const highlighted = tourIds?.includes(wall.id);
      const model = touring ? undefined : frame.points.get(wall.id);
      const heatmap = touring ? undefined : frame.expansion.get(wall.id);
      const faded = touring ? !highlighted : xray;
      wall.material.transparent = faded;
      wall.material.depthWrite = !faded;
      const shift = frame.segments.find(segment => segment.id === wall.id)?.wallShift ?? 0;
      wall.material.opacity = touring && !highlighted ? 0.09 : faded ? wall.opacity + Math.min(0.22, shift * 22) : 1;
      wall.material.emissive.set(highlighted ? '#7c4c29' : state.inspectedSegment === wall.id ? '#673e20' : '#000000');
      if (wall.model !== model) {
        wall.model = model;
        wall.position.array.set(model ?? wall.rest);
        wall.position.needsUpdate = true;
        wall.updateNormals();
      }
      if (wall.heatmap === heatmap) continue;
      wall.heatmap = heatmap;
      for (let i = 0; i < wall.vertexColor.count; i++) {
        color.copy(wall.base).lerp(heat, 0.48 * Math.tanh((heatmap?.[i] ?? 0) / 0.007));
        wall.vertexColor.setXYZ(i, color.r, color.g, color.b);
      }
      wall.vertexColor.needsUpdate = true;
    }
    prop.mesh.visible = !touring && !exterior;
    propOverlay!.visible = xray && prop.mesh.visible;
    if (prop.mesh.visible) prop.update(frame.pose, frame.scales);
    trail.visible = !touring && xray && frame.trailOpacity > 0 && frame.trailCount > 1;
    if (activeTrail !== trailPoints) {
      (trailPosition.array as Float32Array).set(trailPoints.flat());
      trailPosition.needsUpdate = true;
      activeTrail = trailPoints;
    }
    trailGeometry.setDrawRange(0, frame.trailCount);
    organLine.visible = !touring && Boolean(organTrace) && xray;
    organPoint.visible = organLine.visible;
    if (organTrace && organLine.visible) {
      if (activeOrganTrace !== organTrace.points) {
        (organPosition.array as Float32Array).set(organTrace.points.flat());
        organPosition.needsUpdate = true;
        organLine.geometry.setDrawRange(0, organTrace.points.length);
        activeOrganTrace = organTrace.points;
      }
      organPoint.position.set(...organTrace.points[organTrace.current]);
    }

    analCanal.group.visible = !exterior;
    if (!exterior) analCanal.update(frame, { xray, touring, highlighted: tourIds?.includes('anal') === true,
      inspected: state.inspectedSegment === 'anal' });
    trail.material.opacity = 0.74 * frame.trailOpacity;
    abdomen.update(frame.abdomen, frame.bulge, xray, !touring && showAbdomen, state.abdomenScale);

    if (changedPosture || changedMold || !previous || changedFraming || previous.xray !== xray ||
      previous.showAbdomen !== showAbdomen || previous.abdomenScale !== state.abdomenScale || previous.tourIds !== tourIds || previous.moldBounds !== state.moldBounds) {
      frameCamera(state, changedPosture || changedFraming);
    }
    draw();
  }

  function stopReset() { cancelAnimationFrame(resetToken); }
  controls.addEventListener('start', stopReset);
  function resetView() {
    stopReset();
    const defaultOffset = posture === 'kneeling' ? SIDE_EYE : UPRIGHT_EYE;
    const origin = camera.position.clone().sub(controls.target);
    const direction = origin.clone().normalize();
    const turn = new T.Quaternion().setFromUnitVectors(direction, defaultOffset.clone().normalize());
    const startZoom = camera.zoom;
    const started = performance.now();
    function pose(progress: number) {
      const rotation = new T.Quaternion().slerp(turn, progress);
      camera.position.copy(controls.target).addScaledVector(direction.clone().applyQuaternion(rotation),
        T.MathUtils.lerp(origin.length(), defaultOffset.length(), progress));
      camera.zoom = T.MathUtils.lerp(startZoom, 1, progress);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
      project();
      draw();
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { pose(1); return; }
    function tick(now: number) {
      const time = T.MathUtils.clamp((now - started) / 450, 0, 1);
      pose(1 - (1 - time) ** 3);
      if (time < 1 && !interrupted) resetToken = requestAnimationFrame(tick);
    }
    resetToken = requestAnimationFrame(tick);
  }

  function dispose() {
    stopReset();
    observer.disconnect();
    renderer.domElement.removeEventListener('webglcontextlost', contextLost);
    controls.removeEventListener('change', draw);
    controls.removeEventListener('start', stopReset);
    controls.dispose();
    propOverlay?.removeFromParent();
    propOverlay?.material.dispose();
    scene.traverse(object => {
      if (object instanceof T.Mesh || object instanceof T.Line || object instanceof T.Points) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else object.material.dispose();
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
    segmentLabel.remove();
    segmentLine.remove();
    segmentDot.remove();
    lengthLabel.remove();
    lengthDot.remove();
  }
  return { update, dispose, resetView, setRenderScale };
}
