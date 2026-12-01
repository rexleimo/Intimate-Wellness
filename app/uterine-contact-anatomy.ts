import { CatmullRomCurve3, Vector3 } from 'three';
import { add, cross, dot, length, mix, mul, sub, unit } from './contact-math.ts';
import { frameContactStations } from './contact-stations.ts';
import { pelvicWallGeometry, PELVIC_SIDES } from './pelvic-wall-geometry.ts';
import { createPelvicWall } from './pelvic-display-surface.ts';
import { createPelvicAuthoredSolid, pelvicAuthoredParts } from './pelvic-authored-solid.ts';
import type { ContactAnatomy, ContactPart, PelvicFornix, V3 } from './contact-types.ts';

// Frozen pre-rebuild material input: side-wall area / reference route length.
// Reproduced from assets/pelvic-self-built/reference.json by audit-material-reference.mjs.
// Geometry cleanup must not change this uncalibrated fold-reserve assumption.
const REFERENCE_WALL_FOLD_CIRCUMFERENCE = 0.08732395149274684;

export type IllustrationMeshPart = { id: string; points: V3[]; faces: V3[]; meta?: [number, number, number, number][] };

/** Source surfaces supply landmarks; neither the fornix nor lumen radii are patient measurements. */
export function createUterineContactAnatomy(parts: ContactPart[], landmarks: Record<string, [number[], number[]]>,
  illustrationParts?: IllustrationMeshPart[]): ContactAnatomy {
  const center = (id: string): V3 => mix(landmarks[id][0] as V3, landmarks[id][1] as V3, 0.5);
  const vagina = parts.find(part => part.id === 'vagina')!;
  const bottom = Math.min(...vagina.points.map(point => point[1]));
  const entrance = vagina.points.filter(point => point[1] < bottom + 0.003);
  const entry = mul(entrance.reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / entrance.length);
  const external = center('HRAF0443'), internal = center('HRAF0442'), fundus = center('HRAF0436');
  fundus[1] += 0.002;
  const curvePoints = (control: V3[]) => new CatmullRomCurve3(control.map(point => new Vector3(...point)), false, 'centripetal')
    .getSpacedPoints(80).map(point => point.toArray() as V3);
  const points = curvePoints([entry, mix(entry, external, 0.5), external, internal, mix(internal, fundus, 0.5), fundus]);
  const closest = (point: V3) => points.reduce((best, candidate, index) => length(sub(candidate, point)) < length(sub(points[best], point)) ? index : best, 0);
  const externalIndex = closest(external), internalIndex = closest(internal);
  const internalRadius = Math.max(0.001, Math.min(...[0, 2].map(axis => (landmarks.HRAF0442[1][axis] - landmarks.HRAF0442[0][axis]) / 2)));
  const cervical = frameContactStations(points, (_arc, index) => {
    if (index < externalIndex) {
      const fraction = index / Math.max(1, externalIndex);
      return { organ: 'vagina', radius: 0.008 - 0.005 * fraction ** 5, young: 20000, thickness: 0.002, strainLimit: 1.2 };
    }
    if (index <= internalIndex) return { organ: 'cervix', radius: 0.003 + (internalRadius - 0.003) * (index - externalIndex) / Math.max(1, internalIndex - externalIndex),
      young: 80000, thickness: 0.004, strainLimit: 0.8 };
    const fraction = (index - internalIndex) / Math.max(1, points.length - 1 - internalIndex);
    return { organ: 'uterus', radius: internalRadius + 0.004 * Math.sin(Math.PI * fraction), young: 30000, thickness: 0.008, strainLimit: 0.6 };
  });
  // The vaginal vault surrounds the cervix. Its posterior recess is not the cervical canal.
  const upper = vagina.points.filter(point => point[1] >= external[1]);
  const posterior = [...upper].sort((a, b) => a[2] - b[2]).slice(0, Math.max(3, Math.round(upper.length * 0.12)));
  const fornix = mul(posterior.reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / posterior.length);
  const vaginalCenters = [0.3, 0.6, 0.82].map(fraction => {
    const y = entry[1] + (fornix[1] - entry[1]) * fraction;
    const section = vagina.points.filter(point => Math.abs(point[1] - y) <= 0.003);
    if (!section.length) throw new Error('Vaginal reference section unavailable');
    return [section.reduce((sum, point) => sum + point[0], 0) / section.length, y,
      section.reduce((sum, point) => sum + point[2], 0) / section.length] as V3;
  });
  const vaginalPoints = curvePoints([entry, ...vaginalCenters, fornix]);
  const stations = frameContactStations(vaginalPoints, (_arc, index) => ({ organ: 'vagina', radius: 0.008 + 0.008 * (index / 80) ** 2,
    young: 20000, thickness: 0.002, strainLimit: 1.2 }));
  const sections = stations.map(station => {
    const section = vagina.points.filter(point => Math.abs(dot(sub(point, station.point), station.tangent)) < 0.004);
    return [station.normal, station.binormal].map(axis => {
      const projected = section.map(point => dot(sub(point, station.point), axis));
      return Math.max(0.002, (Math.max(...projected) - Math.min(...projected)) / 2 - station.thickness);
    }) as [number, number];
  });
  stations.forEach((station, index) => { station.radius = Math.sqrt(sections[index][0] * sections[index][1]); });
  const perimeters = sections.map(([a, b]) => Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))));
  const axis = unit(sub(internal, external)), lateral = unit(sub([1, 0, 0], mul(axis, axis[0]))), anterior = unit(cross(lateral, axis));
  const cervix = parts.find(part => part.id === 'cervix')!;
  const projectedRadii = (points: V3[]): [number, number] => [lateral, anterior].map(direction =>
    Math.max(...points.map(point => Math.abs(dot(sub(point, external), direction))))) as [number, number];
  const cervicalRadii = projectedRadii(cervix.points);
  const envelope = Math.max(1, ...cervix.points.map(point => Math.hypot(dot(sub(point, external), lateral) / cervicalRadii[0],
    dot(sub(point, external), anterior) / cervicalRadii[1]))) / Math.cos(Math.PI / PELVIC_SIDES);
  cervicalRadii[0] *= envelope; cervicalRadii[1] *= envelope;
  const cervicalOffset = Math.min(...cervix.points.map(point => dot(sub(point, external), axis)));
  const near = vagina.points.filter(point => point[1] >= external[1] - 0.012), outline = projectedRadii(near.length ? near : upper);
  const forniceal: PelvicFornix = { origin: external, axis, lateral, anterior, cervicalRadii, cervicalOffset,
    outerRadii: [Math.max(cervicalRadii[0] + 0.002, outline[0]), Math.max(cervicalRadii[1] + 0.002, outline[1])] };
  const wallGeometry = pelvicWallGeometry(stations, sections, forniceal);
  const materialPerimeters = perimeters.map((_value, index) => {
    const [from, to] = index < 22 ? [0, 22] : index < 55 ? [22, 55] : [55, perimeters.length];
    return Math.max(REFERENCE_WALL_FOLD_CIRCUMFERENCE, ...perimeters.slice(from, to));
  });
  const markers = (['anterior-fornix', 'posterior-fornix', 'lateral-fornix'] as const).map((id, index) => ({ id,
    label: ['前穹窿 · 几何参考', '后穹窿 · 几何参考', '侧穹窿 · 几何参考'][index],
    point: add(add(external, mul(axis, 0.004)), index === 2 ? mul(lateral, forniceal.outerRadii[0]) : mul(anterior, forniceal.outerRadii[1] * (index === 0 ? 1 : -1))) }));
  const wallRestCenters = wallGeometry.rows.map((_station, row) => mul(wallGeometry.inner.slice(row * PELVIC_SIDES, (row + 1) * PELVIC_SIDES).reduce((sum, point) => add(sum, point), [0, 0, 0] as V3), 1 / PELVIC_SIDES));
  const solid = createPelvicAuthoredSolid(forniceal, internal, fundus, parts), authored = pelvicAuthoredParts(solid, parts);
  const hasIllustration = Boolean(illustrationParts?.length);
  const resolvedParts = parts.map(part => {
    const mesh = illustrationParts?.find(item => item.id === part.id);
    if (mesh) {
      return {
        ...part,
        points: mesh.points,
        faces: mesh.faces,
        meta: mesh.meta,
        radialCoupling: 0,
        elasticWall: part.id === 'vagina',
      };
    }
    return authored.find(tissue => tissue.id === part.id) ?? (part.id === 'vagina' ? createPelvicWall(part, stations, sections, forniceal, false) : ['ovaries', 'tubes'].includes(part.id) ?
      { ...part, radialCoupling: 0 } : part);
  });
  return { module: 'uterus', parts: resolvedParts, stations, length: stations.at(-1)!.arc,
    pelvic: { solid, illustration: hasIllustration, cervical, supportStiffness: 50, materialPerimeter: Math.max(...materialPerimeters), materialPerimeters, sections, fornix: forniceal, wallRestCenters,
      markers: [{ id: 'entry', label: '阴道入口', point: entry },
        ...markers, { id: 'external', label: '宫颈外口', point: external }, { id: 'internal', label: '宫颈内口', point: internal }, { id: 'fundus', label: '宫底', point: fundus }] } };
}

/** Anatomical reference for thin-probe tests; the prop UI uses the vaginal vault route. */
export function uterineCavityReference(anatomy: ContactAnatomy): ContactAnatomy {
  if (!anatomy.pelvic) throw new Error('Pelvic landmarks unavailable');
  const { pelvic: _pelvic, abdomen: _abdomen, ...base } = anatomy;
  return { ...base, parts: base.parts.map(({ radialCoupling: _radial, ...part }) => part),
    stations: anatomy.pelvic.cervical, length: anatomy.pelvic.cervical.at(-1)!.arc };
}
