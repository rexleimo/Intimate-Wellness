import * as T from 'three';
import { studyText, type StudyLanguage } from './pelvic-i18n.ts';
import type { ContactAnatomy, ContactFrame } from './contact-types.ts';

/**
 * 1:1 metric anatomical scale reference overlay for the uterus illustration module:
 * - Translucent dashed silhouette of a 38–40 week full-term gravid uterus (SFH ~36 cm,
 *   requires ~9 months of hormonal myometrial hyperplasia — NOT reachable acutely).
 * - Vertical height ruler starting at the vaginal entrance (0 mm) with live markers for:
 *   1) Closed vaginal vault ceiling (~14–15 cm, varies by prop diameter & stiffness)
 *   2) Full-term gravid fundus reference (~38–40 cm above introitus)
 *   3) Thoracic diaphragm / upper torso reference (~45 cm, shown when prop > 400 mm)
 */
export function createPelvicScaleGuide(anatomy: ContactAnatomy) {
  if (!anatomy.pelvic?.illustration) return;

  const entry = anatomy.stations[0].point;
  const cx = entry[0];
  const baseY = entry[1]; // ~0.7423 m (vaginal entrance)
  const baseZ = entry[2]; // ~-0.0737 m

  // Full-term (38-40 wk) gravid uterus anatomical envelope in Female HRA coordinates (+Y up, +Z anterior)
  const gravidBottomY = baseY + 0.068; // ~810 mm (pelvic inlet / lower segment)
  const gravidTopY = baseY + 0.392;    // ~1134 mm (xiphoid-subcostal level, SFH ~35-36 cm above pubis)

  const group = new T.Group();
  group.userData.pelvicScaleGuide = true;

  // Compute gravid uterus surface point at normalized height u in [0, 1] and azimuth theta
  const gravidPoint = (u: number, theta: number) => {
    // Ovoid-piriform gravid shape: narrower at lower uterine segment (u=0), fullest around u=0.62, smoothly domed at fundus (u=1)
    const sinU = Math.sin(u * Math.PI);
    const fullness = Math.pow(Math.max(0, sinU), 0.72) * (0.76 + 0.24 * Math.sin(u * Math.PI * 0.75));
    const rx = 0.114 * fullness; // ~228 mm transverse width at widest
    const rz = 0.092 * fullness; // ~184 mm AP depth at widest
    const y = gravidBottomY + u * (gravidTopY - gravidBottomY);
    // Anterior abdominal tilt: lower segment sits near pelvic axis (-0.065), upper body projects anteriorly (+Z up to +0.025)
    const centerZ = baseZ + 0.012 + Math.sin(u * Math.PI * 0.82) * 0.078;
    return new T.Vector3(
      cx + rx * Math.cos(theta),
      y,
      centerZ + rz * Math.sin(theta),
    );
  };

  // 1. Subtle ghost shell for full-term pregnancy uterus (unobtrusive, depthWrite false)
  const rings = 18, segs = 32;
  const shellPositions: number[] = [];
  const shellIndices: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings;
    for (let j = 0; j < segs; j++) {
      const p = gravidPoint(u, (j / segs) * Math.PI * 2);
      shellPositions.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j;
      const b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j;
      const d = (i + 1) * segs + ((j + 1) % segs);
      shellIndices.push(a, b, d, a, d, c);
    }
  }
  const shellGeo = new T.BufferGeometry();
  shellGeo.setAttribute('position', new T.Float32BufferAttribute(shellPositions, 3));
  shellGeo.setIndex(shellIndices);
  shellGeo.computeVertexNormals();
  const shellMat = new T.MeshBasicMaterial({
    color: '#8fa4ff',
    transparent: true,
    opacity: 0.045,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const shellMesh = new T.Mesh(shellGeo, shellMat);
  shellMesh.renderOrder = 2;
  group.add(shellMesh);

  // 2. Crisp dashed sagittal & coronal meridian outlines + 2 horizontal rings of the full-term uterus
  const dashedMat = new T.LineDashedMaterial({
    color: '#9fb2ff',
    dashSize: 0.008,
    gapSize: 0.006,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const dashedLoopGeos: T.BufferGeometry[] = [];
  const addDashedLoop = (pts: T.Vector3[]) => {
    const geo = new T.BufferGeometry().setFromPoints(pts);
    dashedLoopGeos.push(geo);
    const line = new T.Line(geo, dashedMat);
    line.computeLineDistances();
    line.renderOrder = 4;
    group.add(line);
    return line;
  };
  // Sagittal silhouette (theta = +pi/2 anterior up, -pi/2 posterior down)
  const sagittalPts: T.Vector3[] = [];
  for (let i = 0; i <= 24; i++) sagittalPts.push(gravidPoint(i / 24, Math.PI / 2));
  for (let i = 24; i >= 0; i--) sagittalPts.push(gravidPoint(i / 24, -Math.PI / 2));
  addDashedLoop(sagittalPts);
  // Coronal silhouette (theta = 0 right up, pi left down)
  const coronalPts: T.Vector3[] = [];
  for (let i = 0; i <= 24; i++) coronalPts.push(gravidPoint(i / 24, 0));
  for (let i = 24; i >= 0; i--) coronalPts.push(gravidPoint(i / 24, Math.PI));
  addDashedLoop(coronalPts);
  // Two horizontal latitude rings (u = 0.35 and u = 0.72)
  for (const u of [0.35, 0.72]) {
    const ringPts: T.Vector3[] = [];
    for (let j = 0; j <= 36; j++) ringPts.push(gravidPoint(u, (j / 36) * Math.PI * 2));
    addDashedLoop(ringPts);
  }

  // 3. Vertical 1:1 anatomical scale ruler placed cleanly on the posterior-right margin (avoids top-left HUD)
  const rulerX = cx + 0.035;
  const rulerZ = baseZ - 0.135;
  const rulerTopY = baseY + 0.455; // 455 mm (~diaphragm / upper torso reference)

  const rulerGeo = new T.BufferGeometry().setFromPoints([
    new T.Vector3(rulerX, baseY, rulerZ),
    new T.Vector3(rulerX, gravidTopY, rulerZ),
  ]);
  const rulerMat = new T.LineBasicMaterial({ color: '#7d8fa8', transparent: true, opacity: 0.55, depthTest: false });
  const rulerLine = new T.Line(rulerGeo, rulerMat);
  rulerLine.renderOrder = 7;
  group.add(rulerLine);

  // Upper dashed extension from full-term fundus (392 mm) to diaphragm/thorax (455 mm) for long props (>400 mm)
  const upperRulerGeo = new T.BufferGeometry().setFromPoints([
    new T.Vector3(rulerX, gravidTopY, rulerZ),
    new T.Vector3(rulerX, rulerTopY, rulerZ),
  ]);
  const upperRulerMat = new T.LineDashedMaterial({
    color: '#f08c99',
    dashSize: 0.006,
    gapSize: 0.005,
    transparent: true,
    opacity: 0.65,
    depthTest: false,
  });
  const upperRulerLine = new T.Line(upperRulerGeo, upperRulerMat);
  upperRulerLine.computeLineDistances();
  upperRulerLine.renderOrder = 7;
  group.add(upperRulerLine);

  // Horizontal dashed tie-line at live closed-vault ceiling height
  const vaultTieGeo = new T.BufferGeometry().setFromPoints([
    new T.Vector3(rulerX, baseY + 0.142, rulerZ),
    new T.Vector3(cx + 0.02, baseY + 0.142, baseZ - 0.02),
  ]);
  const vaultTieMat = new T.LineDashedMaterial({
    color: '#f5b15c',
    dashSize: 0.005,
    gapSize: 0.004,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
  });
  const vaultTieLine = new T.Line(vaultTieGeo, vaultTieMat);
  vaultTieLine.computeLineDistances();
  vaultTieLine.renderOrder = 8;
  group.add(vaultTieLine);

  // Horizontal tick at full-term fundus
  const fundusTickGeo = new T.BufferGeometry().setFromPoints([
    new T.Vector3(rulerX - 0.008, gravidTopY, rulerZ),
    new T.Vector3(cx, gravidTopY, baseZ + 0.012),
  ]);
  const fundusTickLine = new T.Line(fundusTickGeo, dashedMat);
  fundusTickLine.computeLineDistances();
  fundusTickLine.renderOrder = 7;
  group.add(fundusTickLine);

  // 4. Clean projected sprite badges anchored on the open right edge with thin leader lines
  const labelGeo = new T.Sprite().geometry.clone();
  const dotGeo = new T.SphereGeometry(0.0022, 10, 8);
  const makeBadge = (color: string) => {
    const dotMat = new T.MeshBasicMaterial({ color, depthTest: false });
    const dot = new T.Mesh(dotGeo, dotMat);
    dot.renderOrder = 9;
    group.add(dot);
    const mat = new T.SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false });
    const sprite = new T.Sprite(mat);
    sprite.geometry = labelGeo;
    sprite.frustumCulled = false;
    sprite.center.set(1, 0.5);
    sprite.renderOrder = 10;
    group.add(sprite);
    const leaderGeo = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]);
    const leaderMat = new T.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.55 });
    const leader = new T.Line(leaderGeo, leaderMat);
    leader.renderOrder = 8;
    leader.frustumCulled = false;
    group.add(leader);
    return { dot, dotMat, sprite, leader, color, text: '' };
  };

  const vaultBadge = makeBadge('#f5b15c');
  const gravidBadge = makeBadge('#a5b8ff');
  const torsoBadge = makeBadge('#f493a0');

  gravidBadge.dot.position.set(rulerX, gravidTopY, rulerZ);
  torsoBadge.dot.position.set(rulerX, rulerTopY, rulerZ);

  const paintBadge = (badge: ReturnType<typeof makeBadge>, text: string) => {
    if (badge.text === text || typeof document === 'undefined') return;
    badge.text = text;
    const canvas = document.createElement('canvas');
    canvas.width = 760;
    canvas.height = 112;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#12161be8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = badge.color;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
    ctx.font = '500 46px sans-serif';
    ctx.fillStyle = badge.color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 20, 58, canvas.width - 40);
    badge.sprite.material.map?.dispose();
    badge.sprite.material.map = new T.CanvasTexture(canvas);
    badge.sprite.material.needsUpdate = true;
  };

  let showTorso = false;
  let lastVaultMm = -1;
  let lastPropMm = -1;
  let lastLang: StudyLanguage | undefined;
  const tmpProj = new T.Vector3();
  const tmpEdge = new T.Vector3();

  return {
    group,
    boundsPoints: [
      new T.Vector3(rulerX, baseY, rulerZ),
      new T.Vector3(cx, gravidTopY, baseZ + 0.04),
    ],
    update(_frame: ContactFrame, propLength: number, _maxAdvance: number, language: StudyLanguage) {
      // Keep the amber reference pinned at the true non-pregnant physiological vault limit (~143 mm)
      const physVaultY = baseY + 0.143;
      const vaultMm = 143;
      const propMm = Math.round(propLength * 1000);
      showTorso = propLength > 0.39;

      const tiePos = vaultTieLine.geometry.getAttribute('position') as T.BufferAttribute;
      tiePos.setXYZ(0, rulerX, physVaultY, rulerZ);
      tiePos.setXYZ(1, cx, physVaultY, baseZ - 0.02);
      tiePos.needsUpdate = true;
      vaultTieLine.computeLineDistances();
      vaultBadge.dot.position.set(rulerX, physVaultY, rulerZ);

      upperRulerLine.visible = showTorso;
      torsoBadge.dot.visible = showTorso;
      torsoBadge.sprite.visible = showTorso;
      torsoBadge.leader.visible = showTorso;

      if (lastLang !== language || lastVaultMm !== vaultMm || lastPropMm !== propMm) {
        lastLang = language;
        lastVaultMm = vaultMm;
        lastPropMm = propMm;
        paintBadge(
          vaultBadge,
          language === 'en'
            ? `Non-pregnant vault ref · ~${vaultMm} mm`
            : `非孕穹窿上限参考 · 约 ${vaultMm} mm`,
        );
        paintBadge(
          gravidBadge,
          studyText(language, '足月妊娠宫底参考 · 38–40 周 (~390 mm)'),
        );
        paintBadge(
          torsoBadge,
          language === 'en'
            ? `Torso / diaphragm (~450 mm) · prop ${propMm} mm`
            : `膈肌/躯干上界 (~450 mm) · 道具 ${propMm} mm`,
        );
      }
    },
    layout(camera: T.PerspectiveCamera, width: number, height: number) {
      if (!group.visible || width < 1 || height < 1) return;
      camera.updateMatrixWorld();
      const badgeW = width < 600 ? 156 : 212;
      const badgeH = badgeW * 112 / 760;
      const scale = 2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / height;
      const activeBadges = showTorso ? [torsoBadge, gravidBadge, vaultBadge] : [gravidBadge, vaultBadge];
      const anchorX = width - 12;
      let prevY = 10;
      for (const item of activeBadges) {
        tmpProj.copy(item.dot.position).project(camera);
        let sy = (1 - tmpProj.y) * height / 2;
        sy = T.MathUtils.clamp(sy, prevY + badgeH / 2, height * 0.42);
        prevY = sy + badgeH / 2 + 6;
        item.sprite.scale.set(badgeW * scale, badgeH * scale, 1);
        item.sprite.position.set(anchorX * 2 / width - 1, 1 - sy * 2 / height, tmpProj.z).unproject(camera);
        tmpEdge.set((anchorX - badgeW) * 2 / width - 1, 1 - sy * 2 / height, tmpProj.z).unproject(camera);
        const lp = item.leader.geometry.getAttribute('position') as T.BufferAttribute;
        lp.setXYZ(0, item.dot.position.x, item.dot.position.y, item.dot.position.z);
        lp.setXYZ(1, tmpEdge.x, tmpEdge.y, tmpEdge.z);
        lp.needsUpdate = true;
      }
    },
    dispose() {
      labelGeo.dispose();
      dotGeo.dispose();
      shellGeo.dispose();
      shellMat.dispose();
      for (const geo of dashedLoopGeos) geo.dispose();
      dashedMat.dispose();
      rulerGeo.dispose();
      rulerMat.dispose();
      upperRulerGeo.dispose();
      upperRulerMat.dispose();
      vaultTieGeo.dispose();
      vaultTieMat.dispose();
      fundusTickGeo.dispose();
      for (const b of [vaultBadge, gravidBadge, torsoBadge]) {
        b.dotMat.dispose();
        b.sprite.material.map?.dispose();
        b.sprite.material.dispose();
        b.leader.geometry.dispose();
        (b.leader.material as T.Material).dispose();
      }
    },
  };
}
