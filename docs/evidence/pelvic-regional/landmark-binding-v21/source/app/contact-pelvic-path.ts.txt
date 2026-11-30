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
  const markers = pelvic.markers.map(marker => {
    const color = marker.id.includes('fornix') || marker.id === 'entry' ? '#8bdbd8' : '#dcb385';
    const mesh = new T.Mesh(new T.SphereGeometry(0.0011, 8, 6), new T.MeshBasicMaterial({ color, depthTest: false }));
    mesh.renderOrder = 8; mesh.userData.pelvicLandmark = marker.id; group.add(mesh);
    const material = new T.SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false });
    const label = new T.Sprite(material); label.geometry = labelGeometry;
    label.frustumCulled = false;
    label.scale.set(0.055, 0.0103, 1); label.center.set(0, 0.5); label.renderOrder = 9; group.add(label);
    const leader = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
      new T.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.5 }));
    leader.renderOrder = 8; leader.frustumCulled = false; group.add(leader);
    return { marker, mesh, label, color, leader };
  });
  const shortLabels: Record<string, string> = { 'anterior-fornix': '前穹窿', 'posterior-fornix': '后穹窿', 'lateral-fornix': '侧穹窿' };
  let language: StudyLanguage | undefined;
  return { group,
    layout(camera: T.PerspectiveCamera, width: number, height: number) {
      if (!group.visible || width < 1 || height < 1) return;
      camera.updateMatrixWorld();
      const labelWidth = width < 600 ? 118 : 148, labelHeight = labelWidth * 120 / 640, gap = labelHeight + 5;
      const scale = 2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / height;
      const placed = markers.map(item => {
        const projected = item.mesh.position.clone().project(camera), left = item.marker.id === 'entry' || item.marker.id.includes('fornix');
        const x = (projected.x + 1) * width / 2, y = (1 - projected.y) * height / 2;
        const anchor = left ? T.MathUtils.clamp(x - 18, labelWidth + 10, width * 0.46) : T.MathUtils.clamp(x + 18, width * 0.54, width - labelWidth - 10);
        return { ...item, projected, left, x: anchor, y };
      });
      for (const left of [true, false]) {
        const column = placed.filter(item => item.left === left).sort((a, b) => a.y - b.y);
        const top = Math.max(labelHeight / 2 + 8, Math.min(left && width < 600 ? 146 : 16, height - column.length * gap - 8));
        let previous = top - gap;
        for (const item of column) { item.y = Math.max(previous + gap, item.y); previous = item.y; }
        const overflow = Math.max(0, previous + labelHeight / 2 + 8 - height);
        for (const item of column) item.y -= overflow;
      }
      for (const item of placed) {
        item.label.center.set(item.left ? 1 : 0, 0.5);
        item.label.scale.set(labelWidth * scale, labelHeight * scale, 1);
        item.label.position.set(item.x * 2 / width - 1, 1 - item.y * 2 / height, item.projected.z).unproject(camera);
        const positions = item.leader.geometry.getAttribute('position') as T.BufferAttribute;
        positions.setXYZ(0, item.mesh.position.x, item.mesh.position.y, item.mesh.position.z);
        positions.setXYZ(1, item.label.position.x, item.label.position.y, item.label.position.z); positions.needsUpdate = true;
      }
    },
    update(frame: ContactFrame, nextLanguage: StudyLanguage) {
      const path = line.geometry.getAttribute('position') as T.BufferAttribute;
      reference.forEach((station, index) => {
        const at = index * 3, points = frame.cervicalReference;
        path.setXYZ(index, ...(points ? [points[at], points[at + 1], points[at + 2]] as const : station.point));
      });
      path.needsUpdate = true; line.computeLineDistances();
      for (const [index, { marker, mesh, label, color }] of markers.entries()) {
        const at = index * 3, points = frame.pelvicLandmarks;
        mesh.position.set(...(points ? [points[at], points[at + 1], points[at + 2]] as const : marker.point));
        if (language === nextLanguage) continue;
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 120;
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#12161be8'; context.fillRect(0, 0, 640, 120);
        context.font = '60px sans-serif'; context.fillStyle = color; context.textBaseline = 'middle';
        context.fillText(studyText(nextLanguage, shortLabels[marker.id] ?? marker.label), 12, 60, 616);
        label.material.map?.dispose(); label.material.map = new T.CanvasTexture(canvas); label.material.needsUpdate = true;
      }
      language = nextLanguage;
    },
    dispose() { labelGeometry.dispose(); markers.forEach(({ label }) => { label.material.map?.dispose(); label.material.dispose(); }); } };
}
