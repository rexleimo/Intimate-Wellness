import { loadStudyAnatomy } from './organ-study-anatomy.ts';
import { ORGAN_STUDIES } from './organ-study-catalog.ts';
import { partOrgan, type Reference } from './pelvic-reference.ts';
import { buildRoute, ileocecalBoundary, stationAt, type Route } from './pelvic-route.ts';
import { buildDistanceRoute, type DistanceRoute } from './pelvic-distance-route.ts';
import { abdominalSurface } from './pelvic-abdomen.ts';
import { add, mul } from './contact-math.ts';
import { frameContactStations as frameStations } from './contact-stations.ts';
import { createUterineContactAnatomy } from './uterine-contact-anatomy.ts';
import { pelvicAbdominalSurface } from './pelvic-abdominal-geometry.ts';
import { publicUrl } from './public-url.ts';
import type { ContactAnatomy, ContactModule, ContactPart, V3 } from './contact-types.ts';

export async function loadContactAnatomy(module: ContactModule, signal: AbortSignal,
  options: { illustration?: boolean } = {}): Promise<ContactAnatomy> {
  if (module === 'bowel') {
    const response = await fetch(publicUrl('/models/pelvic-reference.json'), { signal });
    if (!response.ok) throw new Error(`Anatomy HTTP ${response.status}`);
    return contactBowelAnatomy(await response.json() as Reference);
  }
  const useIllustration = options.illustration !== false;
  const [source, illustration] = await Promise.all([
    loadStudyAnatomy({ ...ORGAN_STUDIES.uterus, groups: [...ORGAN_STUDIES.uterus.groups,
      { id: 'pubis', label: '耻骨', concepts: ['pubis compact bone'], color: '#d5cbb9', context: true, note: '原图谱骨性边界。' },
      ...['Right', 'Left'].flatMap(side => [
        { id: `uterosacral-${side.toLowerCase()}`, label: side === 'Right' ? '右宫骶韧带' : '左宫骶韧带', concepts: [`${side.toLowerCase()} uterosacral ligament`], color: '#b6b491', context: true, note: '原图谱顶端支持结构，材料参数含假设。' },
        { id: `cardinal-${side.toLowerCase()}`, label: side === 'Right' ? '右主韧带' : '左主韧带', concepts: [`${side.toLowerCase()} cardinal ligament of uterus`], color: '#cfb78d', context: true, note: '原图谱侧方支持结构，材料参数含假设。' },
      ]),
      ...(useIllustration ? [
        { id: 'small-bowel', label: '小肠（回肠/空肠）', concepts: ['small intestine'], color: '#d2b394', context: true, note: '覆于子宫和膀胱上方，越过穹窿进入腹腔会直接推挤小肠与肠系膜。' },
        { id: 'colon', label: '结肠（含乙状/横结肠）', concepts: ['ascending colon', 'transverse colon', 'descending colon', 'sigmoid colon', 'hepatic flexure of colon', 'splenic flexure of colon'], color: '#8fc5b2', context: true, note: '乙状结肠紧邻子宫后上方，横结肠构成中上腹边界。' },
        { id: 'duodenum', label: '十二指肠与胰（胃区下界）', concepts: ['duodenum', 'pancreas'], color: '#e0b292', context: true, note: '标示胃与上腹消化道下界（当前女性图谱无独立胃网格，以十二指肠与胰腺标定胃床位置）。' },
      ] : []),
    ] }, signal, true, 0.16),
    useIllustration ? fetch(publicUrl('/models/uterus-illustration.json'), { signal }).then(async response =>
      response.ok ? await response.json() as { parts: { id: string; points: V3[]; faces: V3[]; meta?: [number, number, number, number][] }[] } : undefined
    ).catch(() => undefined) : Promise.resolve(undefined),
  ]);
  const parts: ContactPart[] = source.meshes.map(({ group, geometry }) => {
    const position = geometry.getAttribute('position'), index = geometry.getIndex()!;
    const points: V3[] = Array.from({ length: position.count }, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)]);
    const faces: V3[] = Array.from({ length: index.count / 3 }, (_, i) => [index.getX(i * 3), index.getX(i * 3 + 1), index.getX(i * 3 + 2)]);
    geometry.dispose();
    return { id: group.id, label: group.label, color: group.color, points, faces,
      context: group.context === true || ['ovaries', 'tubes'].includes(group.id), fixed: ['sacrum', 'pubis'].includes(group.id) };
  });
  const anatomy = createUterineContactAnatomy(parts, source.landmarks, illustration?.parts);
  if (!source.skin) throw new Error('Pelvic atlas skin unavailable');
  anatomy.abdomen = pelvicAbdominalSurface(source.skin.getAttribute('position').array, source.skin.getIndex()!.array, anatomy.stations[0].point);
  source.skin.dispose();
  return anatomy;
}

/** Existing bowel mesh/path coordinates become x=lateral, y=superior, z=anterior. */
export function contactBowelAnatomy(reference: Reference, prepared?: { original: Route; distance: DistanceRoute }): ContactAnatomy {
  const convert = (point: V3): V3 => [point[1], point[2], point[0]];
  const original = prepared?.original ?? buildRoute(reference), route = prepared?.distance ?? buildDistanceRoute(reference, original), limit = route.length;
  const count = Math.ceil(limit / 0.003);
  const arcs = [...new Set([...Array.from({ length: count + 1 }, (_, index) => limit * index / count), ...route.segments.map(segment => segment.end)])].sort((a, b) => a - b);
  const points = arcs.map(arc => convert(stationAt(route, arc).point.toArray()));
  const stations = frameStations(points, (_arc, index) => {
    const sourceArc = arcs[index];
    const segment = route.segments.find(segment => sourceArc <= segment.end) ?? route.segments.at(-1)!;
    return { radius: Math.max(0.003, stationAt(route, sourceArc).radius), organ: segment.id,
      young: segment.id === 'anal' ? 40000 : 18000, thickness: segment.id === 'anal' ? 0.003 : 0.002, strainLimit: segment.id === 'anal' ? 1.2 : 0.8 };
  });
  const parts: ContactPart[] = reference.parts.flatMap(part => {
    const organ = partOrgan(part.id);
    if (!organ) return [];
    const labels: Record<string, string> = { '0524': '直肠', '0517': '结肠右曲', '0526': '结肠左曲', '0435': '子宫体', '0436': '宫底',
      '0441': '宫颈', '0825': '骶骨', '0826': '尾骨', '0512': '空肠', '0513': '回肠' };
    return [{ id: part.id.slice(4), label: labels[part.id.slice(4)] ?? organ.label, color: organ.color, context: ['uterus', 'bone'].includes(organ.id),
      fixed: organ.id === 'bone', points: part.points.map(convert), faces: part.faces }];
  });
  const canal = stations.slice(0, stations.findIndex(station => station.organ !== 'anal') + 1);
  if (canal.length > 1) {
    const points: V3[] = [], faces: V3[] = [], sides = 24;
    canal.forEach((station, row) => {
      for (let side = 0; side < sides; side++) {
        const angle = side / sides * Math.PI * 2;
        points.push(add(station.point, add(mul(station.normal, station.radius * Math.cos(angle)), mul(station.binormal, station.radius * Math.sin(angle)))));
        if (row) {
          const a = (row - 1) * sides + side, b = (row - 1) * sides + (side + 1) % sides, c = row * sides + side, d = row * sides + (side + 1) % sides;
          faces.push([a, b, c], [b, d, c]);
        }
      }
    });
    parts.push({ id: 'anal', label: '肛管（估计）', color: '#e37581', context: false, fixed: false, points, faces });
  }
  const surface = abdominalSurface(reference);
  return { module: 'bowel', parts, stations, length: stations.at(-1)!.arc,
    illustrationFrom: stations[arcs.indexOf(ileocecalBoundary(original))].arc,
    abdomen: { columns: surface.columns, points: surface.points.map(convert) } };
}
