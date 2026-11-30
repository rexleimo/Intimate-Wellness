import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createLabels } from "./viewer-labels.js";
import { FrameSource } from "./frame-source.js";
import { createBodyMesh, meshMaterials } from "./viewer-mesh.js";

const $ = (id) => document.getElementById(id);
const viewport = $("viewport");
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor("#0f1011");
renderer.localClippingEnabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.append(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 3000);
camera.position.set(18, 83, -335);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 66, -4);
controls.enableDamping = false;
controls.minDistance = 80;
controls.maxDistance = 1400;
controls.update();
scene.add(new THREE.HemisphereLight(0xfff4ed, 0x292630, 1.25));
for (const [position, intensity] of [
   [[-140, 250, -180], 2.7],
   [[150, 110, 140], 1.8],
    [[30, 80, -240], 1.6],
    [[0, -180, -180], 1.4],
]) {
  const light = new THREE.DirectionalLight(0xffffff, intensity);
  light.position.set(...position);
  scene.add(light);
}
const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
const colors = { reproductive: "#b5747d", bladder: "#bba282", rectum: "#88928c", prop: "#707785" };
const meshes = [];
const sectionMeshes = [];
const frontMeshes = [];
const references = new THREE.Group();
const sections = new THREE.Group();
const dissection = new THREE.Group();
const folds = new THREE.Group();
const supports = new THREE.Group();
scene.add(references, sections, dissection, folds, supports);
const updateLabels = createLabels(viewport);
let view = "insertion", opened = false, neighbors = true;
let framing = "contact";
let dataset,
  trajectory,
  frame = 0,
  playing = false,
  lastTime = 0,
  elapsed = 0;
let frameRequest = 0, playbackGeneration = 0;
const phaseNames = {
  settle: "静止",
  load: "加载",
  hold: "保持",
  withdraw: "退出",
  recover: "恢复",
};

function render() {
  renderer.render(scene, camera);
  const distance = camera.position.distanceTo(controls.target);
  const pixels =
    (20 * viewport.clientHeight) /
    (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  document.querySelector(".scale i").style.width = `${pixels}px`;
  updateLabels(camera, dataset?.report || dataset?.diagnostic ? "insertion" : view, opened, neighbors);
}

function staticSurface(data, color, opacity = 1) {
  const geometry = new THREE.BufferGeometry();
  const points = data.points.flatMap(([x, y, z]) => [x * 1000, z * 1000, -y * 1000]);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(data.faces.flat());
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color, roughness: 0.57, side: THREE.DoubleSide,
    transparent: opacity < 1, opacity, depthWrite: opacity === 1,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = data.name;
  return mesh;
}

function applyView() {
  const sagittal = view === "section";
  const insertion = view === "insertion" || view === "entry";
  const openFront = view === "front" && opened && Boolean(dataset?.dissection || frontMeshes.length);
  for (const mesh of meshes) {
    mesh.visible = mesh.name === "prop" ? insertion || sagittal :
      (!sagittal || !sectionMeshes.length) && (mesh.name === "reproductive" ? !openFront : neighbors && !openFront);
    const clipping = sagittal && !sectionMeshes.length && mesh.name !== "prop" ? [plane] : [];
    for (const material of meshMaterials(mesh)) {
      const ghost = insertion && mesh.name !== "prop";
      material.clippingPlanes = clipping;
      material.transparent = ghost;
      material.opacity = ghost ? material.userData.region === "perineum" ? .18 : .48 : 1;
      material.depthWrite = !ghost;
      material.needsUpdate = true;
    }
    if (mesh.userData.entryRim) mesh.userData.entryRim.material.clippingPlanes = clipping;
  }
  references.visible = !sagittal;
  dissection.visible = openFront;
  folds.visible = openFront;
  sections.visible = sagittal;
  supports.visible = neighbors && view !== "front";
  for (const mesh of sections.children) mesh.visible = (mesh.userData.sourceBody ?? mesh.name) === "reproductive" || neighbors;
  $("section").setAttribute("aria-pressed", String(sagittal));
  $("front").setAttribute("aria-pressed", String(view === "front"));
  $("insertion").setAttribute("aria-pressed", String(view === "insertion"));
  $("entry").setAttribute("aria-pressed", String(view === "entry"));
  $("open").setAttribute("aria-pressed", String(openFront));
  $("open").disabled = view !== "front" || !(dataset?.dissection || frontMeshes.length);
  $("neighbors").setAttribute("aria-pressed", String(neighbors));
  $("whole").setAttribute("aria-pressed", String(view === "insertion" && framing === "whole"));
  $("view-caption").textContent = view === "entry" ? "入口近观 · 连续环形管壁与空腔" : insertion ? "完整环形管壁 · 透明查看内部" : sagittal ? "正中矢状面 · 前后关系" : openFront ? "前壁解剖窗 · 腔道与组织层次" : "前面观 · 完整外形";
  showFrame(frame);
}

function frameView(sagittal = false) {
  if (view === "entry") {
    controls.target.set(0, 27, 4);
    camera.position.set(-190, -80, -65);
    controls.update();
    render();
    return;
  }
  if (view === "insertion") {
    const whole = framing === "whole";
    controls.target.set(0, whole ? -47 : 59, 0);
    camera.position.set(...(whole ? [viewport.clientWidth < 500 ? -950 : -850, 65, 65]
      : [viewport.clientWidth < 500 ? -490 : -450, 100, -35]));
    controls.update();
    render();
    return;
  }
  controls.target.set(0, sagittal ? 70 : 66, sagittal ? 12 : -4);
  const distance = (viewport.clientWidth < 500 ? 360 : 335) * (sagittal ? 1.15 : 1);
  camera.position.set(...(sagittal ? [-distance, 83, 5] : opened ? [18, -70, -distance] : [18, 83, -distance]));
  controls.update();
  render();
}
function resize() {
  const { width, height } = viewport.getBoundingClientRect();
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  render();
}
const observer = new ResizeObserver(resize);
observer.observe(viewport);
controls.addEventListener("change", render);

async function showFrame(index) {
  if (!dataset) return;
  const requested = Math.max(0, Math.min(dataset.frameCount - 1, index));
  const generation = ++frameRequest;
  let positions;
  try {
    positions = await trajectory.read(requested);
  } catch (error) {
    if (generation !== frameRequest || error.name === "AbortError") return;
    pause();
    $("loading").hidden = false;
    $("loading").textContent = `${error.message}。刷新可重试。`;
    throw error;
  }
  if (generation !== frameRequest) return;
  frame = requested;
  let start = 0;
  for (const mesh of [...meshes, ...sectionMeshes, ...frontMeshes]) {
    const position = mesh.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = positions[start],
        y = positions[start + 1],
        z = positions[start + 2];
      position.setXYZ(i, x * 1000, z * 1000, -y * 1000);
      start += 3;
    }
    position.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
    if (mesh.userData.entryRim) {
      mesh.userData.entryRim.geometry.setAttribute("normal", mesh.geometry.attributes.normal);
      mesh.userData.entryRim.geometry.computeBoundingSphere();
    }
  }
  const data = dataset.report?.frames[frame - 1];
  const tissue = data?.bodies.reproductive;
  $("displacement").textContent = tissue ? `${tissue.maxDisplacementMM.toFixed(2)} mm` : "0.00 mm";
  $("volume").textContent = tissue ? tissue.minJ.toFixed(3) : "1.000";
  $("phase").textContent = data ? phaseNames[data.phase] : "静止几何";
  $("scrub").value = String(frame);
  $("time").textContent = `${(dataset.times?.[frame] ?? frame * dataset.dt).toFixed(2)} s`;
  window.rebuildState = {
    frame,
    playing,
    frameCount: dataset.frameCount,
    status: dataset.status,
    section: $("section").getAttribute("aria-pressed"),
    neighbors: $("neighbors").getAttribute("aria-pressed"),
    view, opened: dissection.visible, references: references.children.length,
    sectionCaps: sections.visible, revision: dataset.revision,
    framing,
    closedWall: ["insertion", "entry"].includes(view) && meshes.some(mesh => mesh.name === "reproductive" && mesh.visible && meshMaterials(mesh).every(material => material.clippingPlanes.length === 0)),
    propVisible: meshes.some(mesh => mesh.name === "prop" && mesh.visible),
  };
  render();
}

function pause() {
  playing = false;
  playbackGeneration++;
  frameRequest++;
  $("play").textContent = "播放";
  if (window.rebuildState) window.rebuildState.playing = false;
}
async function tick(time, generation) {
  if (generation !== playbackGeneration) return;
  if (playing && !document.hidden) {
    elapsed += ((time - lastTime) / 1000) * Number($("speed").value);
    let low = 0, high = dataset.frameCount;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if ((dataset.times?.[middle] ?? middle * dataset.dt) <= elapsed) low = middle;
      else high = middle;
    }
    const next = low;
    if (next !== frame) {
      try { await showFrame(next); } catch { return; }
    }
    if (next >= dataset.frameCount - 1) pause();
  }
  lastTime = time;
  if (playing && generation === playbackGeneration) requestAnimationFrame(next => tick(next, generation));
}
$("play").onclick = async () => {
  if (playing) return pause();
  const generation = ++playbackGeneration;
  if (frame === dataset.frameCount - 1) await showFrame(0);
  if (generation !== playbackGeneration) return;
  playing = true;
  elapsed = dataset.times?.[frame] ?? frame * dataset.dt;
  lastTime = performance.now();
  $("play").textContent = "暂停";
  window.rebuildState.playing = true;
  requestAnimationFrame(time => tick(time, generation));
};
$("scrub").oninput = (event) => {
  pause();
  showFrame(Number(event.target.value));
};
$("step").onclick = () => {
  pause();
  showFrame(frame + 1);
};
$("section").onclick = () => {
  view = "section";
  neighbors = true;
  frameView(true);
  applyView();
};
$("front").onclick = () => { view = "front"; opened = true; neighbors = false; frameView(); applyView(); };
$("insertion").onclick = () => { view = "insertion"; framing = "contact"; opened = false; neighbors = true; frameView(); applyView(); };
$("entry").onclick = () => { view = "entry"; opened = false; neighbors = true; frameView(); applyView(); };
$("open").onclick = () => { opened = !opened; frameView(); applyView(); };
$("neighbors").onclick = () => {
  neighbors = !neighbors;
  applyView();
};
$("whole").onclick = () => {
  view = "insertion"; framing = "whole"; opened = false; neighbors = true;
  frameView();
  applyView();
};
$("reset").onclick = () => {
  pause();
  $("speed").value = "0.5";
  view = dataset.defaultView ?? "insertion"; opened = false; neighbors = dataset.defaultNeighbors ?? true;
  framing = "contact";
  frameView();
  applyView();
  showFrame(0);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
renderer.domElement.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  pause();
  $("loading").hidden = false;
  $("loading").textContent = "三维显示中断。请刷新页面重建。";
});
window.addEventListener("pagehide", () => {
  pause();
  trajectory?.dispose();
  observer.disconnect();
  controls.dispose();
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    meshMaterials(mesh).forEach(material => material.dispose());
  });
  renderer.dispose();
});

try {
  const response = await fetch("/output/preview.json");
  if (!response.ok) throw new Error("模型文件尚未生成");
  dataset = await response.json();
  if (dataset.frameCount > 1 && !dataset.cycleCheck?.playbackAccepted)
    throw new Error("这条轨迹尚未通过完整周期验收");
  trajectory = new FrameSource("/output/trajectory.bin", dataset.vertexCount, dataset.frameCount);
  for (const body of dataset.bodies) {
    const mesh = createBodyMesh(body);
    scene.add(mesh);
    meshes.push(mesh);
  }
  for (const part of dataset.sectionBodies ?? []) {
    const mesh = createBodyMesh(part);
    sectionMeshes.push(mesh);
    sections.add(mesh);
  }
  for (const part of dataset.frontBodies ?? []) {
    const mesh = createBodyMesh(part);
    frontMeshes.push(mesh);
    dissection.add(mesh);
  }
  for (const item of dataset.references ?? []) references.add(staticSurface(item, item.color, item.opacity));
  for (const item of dataset.sections ?? []) sections.add(staticSurface(item, item.name === "reproductive" ? "#e6a3a1" : colors[item.name]));
  if (dataset.dissection) {
    dissection.add(staticSurface(dataset.dissection.surface, "#b5747d"));
    dissection.add(staticSurface(dataset.dissection.cap, "#e6a3a1"));
  }
  for (const item of dataset.folds ?? []) folds.add(staticSurface(item, item.color));
  for (const item of dataset.supports ?? []) supports.add(staticSurface(item, item.color, 0.58));
  $("section").disabled = !(dataset.sections?.length || sectionMeshes.length);
  $("scrub").max = String(dataset.frameCount - 1);
  for (const id of ["play", "step", "scrub"]) $(id).disabled = dataset.frameCount < 2;
  $("status").textContent =
    dataset.status === "cycle"
      ? "候选动画 · 效果待核对"
      : dataset.status === "partial"
        ? "新模型 · 动态验证中"
          : "完整管壁 · 入口外静止装配";
  $("cycle-label").textContent =
    dataset.frameCount > 1 ? `${dataset.frameCount} 帧实际结果` : "静止模型";
  if (dataset.frameCount > 1) {
    document.querySelector("aside h2").textContent = "进入、接触，与自然恢复。";
    document.querySelector(".intro").textContent = "完整环形管壁在接触中局部形变。播放、单步或拖动时间轴，查看进入、保持、退出与恢复。";
    $("scope").textContent = "模型和运动效果正在重建。当前是候选计算结果；数值检查通过不代表解剖与动画效果合格。";
    $("legend-reference").hidden = true;
    $("display-kind").textContent = "完整管壁 · 透明观察";
  }
  if (dataset.delivery?.kind === "playback-baseline") {
    $("status").textContent = "旧版播放已恢复 · 效果待修正";
    $("scope").textContent = "当前恢复上一版完整进退演示，模型外观和组织运动仍需修正。后续修正会在这个页面更新。";
  }
  if (dataset.report?.error) $("scope").textContent += ` 当前仅展示失败前的有效帧。`;
  if (dataset.diagnostic) $("status").textContent = `诊断快照 · ${dataset.diagnostic.phase} · ${dataset.diagnostic.time.toFixed(3)} s`;
  $("loading").hidden = true;
  frameView();
  applyView();
  await showFrame(0);
  resize();
} catch (error) {
  $("loading").textContent = `${error.message}。刷新可重试。`;
  $("status").textContent = "加载未完成";
}
