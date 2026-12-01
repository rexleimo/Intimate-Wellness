import * as T from 'three';
import { studyText, type StudyLanguage } from './pelvic-i18n.ts';
import type { ContactAnatomy, ContactFrame } from './contact-types.ts';

export function createPelvicPathView(anatomy: ContactAnatomy) {
  if (!anatomy.pelvic) return;
  const group = new T.Group(), pelvic = anatomy.pelvic;
  const labelGeometry = new T.Sprite().geometry.clone();
  group.userData.pelvicReference = true;
  const reference = pelvic.cervical.filter(station => station.organ !== 'vagina');
  const line = new T.Line(new T.BufferGeometry().setFromPoints(reference.map(station => new T.Vector3(...station.point))),
    new T.LineDashedMaterial({ color: '#dcb385', dashSize: 0.002, gapSize: 0.002, depthTest: false, transparent: true, opacity: 0.65 }));
  line.userData.contactPath = 'cervical-reference'; line.computeLineDistances(); line.renderOrder = 6; group.add(line);
  const dotGeo = new T.SphereGeometry(0.0011, 8, 6);
  const markers = pelvic.markers.map(marker => {
    const color = marker.id.includes('fornix') || marker.id === 'entry' ? '#8bdbd8' : '#dcb385';
    const mesh = new T.Mesh(dotGeo, new T.MeshBasicMaterial({ color, depthTest: false }));
    mesh.renderOrder = 8; mesh.userData.pelvicLandmark = marker.id; group.add(mesh);
    const material = new T.SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false });
    const label = new T.Sprite(material); label.geometry = labelGeometry;
    label.frustumCulled = false;
    label.scale.set(0.055, 0.0103, 1); label.center.set(0, 0.5); label.renderOrder = 9; group.add(label);
    const leader = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
      new T.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.5 }));
    leader.renderOrder = 8; leader.frustumCulled = false; group.add(leader);
    return { marker, mesh, label, color, leader, proj: new T.Vector3() };
  });
  const shortLabels: Record<string, string> = { 'anterior-fornix': '前穹窿', 'posterior-fornix': '后穹窿', 'lateral-fornix': '侧穹窿' };
  const isIllustration = Boolean(pelvic.illustration);
  const entry = anatomy.stations[0].point;
  const navelY = anatomy.abdomen?.points.length
    ? anatomy.abdomen.points.reduce((m, p) => Math.max(m, p[1]), entry[1] + 0.25)
    : entry[1] + 0.26;
  const navelZ = anatomy.abdomen?.points.length
    ? anatomy.abdomen.points.reduce((best, p) => (Math.abs(p[1] - navelY) < 0.012 && Math.abs(p[0] - entry[0]) < 0.03 ? Math.max(best, p[2]) : best), -0.02)
    : 0.01;
  let navelDot: T.Mesh | undefined;
  let navelLabel: T.Sprite | undefined;
  let navelLeader: T.Line | undefined;
  if (isIllustration) {
    const navelColor = '#9eb4cc';
    navelDot = new T.Mesh(new T.SphereGeometry(0.0016, 8, 6), new T.MeshBasicMaterial({ color: navelColor, depthTest: false }));
    navelDot.position.set(entry[0], navelY, navelZ);
    navelDot.renderOrder = 8;
    group.add(navelDot);
    navelLabel = new T.Sprite(new T.SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false }));
    navelLabel.geometry = labelGeometry;
    navelLabel.frustumCulled = false;
    navelLabel.center.set(1, 0.5);
    navelLabel.renderOrder = 9;
    group.add(navelLabel);
    navelLeader = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
      new T.LineDashedMaterial({ color: navelColor, dashSize: 0.005, gapSize: 0.004, depthTest: false, transparent: true, opacity: 0.55 }));
    navelLeader.renderOrder = 8;
    navelLeader.frustumCulled = false;
    group.add(navelLeader);
  }
  let language: StudyLanguage | undefined;
  const tmpNavelProj = new T.Vector3();
  const tmpLeftEdge = new T.Vector3();
  return { group,
    layout(camera: T.PerspectiveCamera, width: number, height: number) {
      if (!group.visible || width < 1 || height < 1) return;
      camera.updateMatrixWorld();
      const labelWidth = width < 600 ? 118 : 148, labelHeight = labelWidth * 120 / 640, gap = labelHeight + 5;
      const scale = 2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / height;
      const placed = markers.map(item => {
        item.proj.copy(item.mesh.position).project(camera);
        // Keep posterior-fornix on the open right column when it rises near the top so it never sits behind the top-left HUD card
        const left = item.marker.id === 'entry' || item.marker.id === 'anterior-fornix' || item.marker.id === 'lateral-fornix';
        const x = (item.proj.x + 1) * width / 2, y = (1 - item.proj.y) * height / 2;
        const anchor = left ? T.MathUtils.clamp(x - 18, labelWidth + 10, width * 0.46) : T.MathUtils.clamp(x + 18, width * 0.54, width - labelWidth - 10);
        return { item, left, x: anchor, y };
      });
      for (const left of [true, false]) {
        const column = placed.filter(entryItem => entryItem.left === left).sort((a, b) => a.y - b.y);
        const top = Math.max(labelHeight / 2 + 8, Math.min(left && width < 600 ? 146 : 16, height - column.length * gap - 8));
        let previous = top - gap;
        for (const entryItem of column) { entryItem.y = Math.max(previous + gap, entryItem.y); previous = entryItem.y; }
        const overflow = Math.max(0, previous + labelHeight / 2 + 8 - height);
        for (const entryItem of column) entryItem.y -= overflow;
      }
      for (const { item, left, x, y } of placed) {
        item.label.center.set(left ? 1 : 0, 0.5);
        item.label.scale.set(labelWidth * scale, labelHeight * scale, 1);
        item.label.position.set(x * 2 / width - 1, 1 - y * 2 / height, item.proj.z).unproject(camera);
        const positions = item.leader.geometry.getAttribute('position') as T.BufferAttribute;
        positions.setXYZ(0, item.mesh.position.x, item.mesh.position.y, item.mesh.position.z);
        positions.setXYZ(1, item.label.position.x, item.label.position.y, item.label.position.z); positions.needsUpdate = true;
      }
      if (navelDot && navelLabel && navelLeader) {
        tmpNavelProj.copy(navelDot.position).project(camera);
        const nw = width < 600 ? 104 : 132, nh = nw * 96 / 440;
        const ny = T.MathUtils.clamp((1 - tmpNavelProj.y) * height / 2, nh / 2 + 10, height * 0.16);
        const nx = width - 14;
        navelLabel.scale.set(nw * scale, nh * scale, 1);
        navelLabel.position.set(nx * 2 / width - 1, 1 - ny * 2 / height, tmpNavelProj.z).unproject(camera);
        tmpLeftEdge.set((nx - nw) * 2 / width - 1, 1 - ny * 2 / height, tmpNavelProj.z).unproject(camera);
        const lp = navelLeader.geometry.getAttribute('position') as T.BufferAttribute;
        lp.setXYZ(0, navelDot.position.x, navelDot.position.y, navelDot.position.z);
        lp.setXYZ(1, tmpLeftEdge.x, tmpLeftEdge.y, tmpLeftEdge.z);
        lp.needsUpdate = true;
        navelLeader.computeLineDistances();
      }
    },
    update(frame: ContactFrame, nextLanguage: StudyLanguage) {
      const path = line.geometry.getAttribute('position') as T.BufferAttribute;
      const refPoints = frame.cervicalReference;
      for (let index = 0; index < reference.length; index++) {
        if (refPoints) {
          const at = index * 3;
          path.setXYZ(index, refPoints[at], refPoints[at + 1], refPoints[at + 2]);
        } else {
          const pt = reference[index].point;
          path.setXYZ(index, pt[0], pt[1], pt[2]);
        }
      }
      path.needsUpdate = true; line.computeLineDistances();
      const landmarkPoints = frame.pelvicLandmarks;
      for (let index = 0; index < markers.length; index++) {
        const { marker, mesh, label, color } = markers[index];
        if (landmarkPoints) {
          const at = index * 3;
          mesh.position.set(landmarkPoints[at], landmarkPoints[at + 1], landmarkPoints[at + 2]);
        } else {
          mesh.position.set(marker.point[0], marker.point[1], marker.point[2]);
        }
        if (language === nextLanguage) continue;
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 120;
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#12161be8'; context.fillRect(0, 0, 640, 120);
        context.font = '60px sans-serif'; context.fillStyle = color; context.textBaseline = 'middle';
        context.fillText(studyText(nextLanguage, shortLabels[marker.id] ?? marker.label), 12, 60, 616);
        label.material.map?.dispose(); label.material.map = new T.CanvasTexture(canvas); label.material.needsUpdate = true;
      }
      if (navelLabel && language !== nextLanguage && typeof document !== 'undefined') {
        const canvas = document.createElement('canvas'); canvas.width = 440; canvas.height = 96;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#12161be8'; ctx.fillRect(0, 0, 440, 96);
        ctx.strokeStyle = '#627992'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 436, 92);
        ctx.font = '500 40px sans-serif'; ctx.fillStyle = '#b9cce0'; ctx.textBaseline = 'middle';
        ctx.fillText(studyText(nextLanguage, '肚脐 (+26 cm)'), 18, 50, 404);
        navelLabel.material.map?.dispose(); navelLabel.material.map = new T.CanvasTexture(canvas); navelLabel.material.needsUpdate = true;
      }
      language = nextLanguage;
    },
    dispose() {
      labelGeometry.dispose();
      dotGeo.dispose();
      line.geometry.dispose();
      (line.material as T.Material).dispose();
      for (const { mesh, label, leader } of markers) {
        (mesh.material as T.Material).dispose();
        label.material.map?.dispose();
        label.material.dispose();
        leader.geometry.dispose();
        (leader.material as T.Material).dispose();
      }
      if (navelDot) { navelDot.geometry.dispose(); (navelDot.material as T.Material).dispose(); }
      if (navelLabel) { navelLabel.material.map?.dispose(); navelLabel.material.dispose(); }
      if (navelLeader) { navelLeader.geometry.dispose(); (navelLeader.material as T.Material).dispose(); }
    } };
}
