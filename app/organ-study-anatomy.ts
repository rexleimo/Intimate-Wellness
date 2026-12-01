import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Atlas, Part } from './anatomy.ts';
import { decodeModelResponse } from './model-download.ts';
import type { OrganGroup, OrganStudyConfig } from './organ-study-catalog.ts';
import { publicUrl } from './public-url.ts';

export type StudyMesh = { group: OrganGroup; geometry: T.BufferGeometry };
export type StudyAnatomy = { meshes: StudyMesh[]; bounds: T.Box3; groups: Map<string, T.Box3>; skin?: T.BufferGeometry;
  landmarks: Record<string, Part['bounds']> };

export function resolveOrganGroups(atlas: Atlas, groups: OrganGroup[]) {
  const concepts = new Map(atlas.concepts.map(concept => [concept.name.toLowerCase(), concept.elements]));
  const resolve = (names: string[]) => new Set(names.flatMap(name => concepts.get(name) ??
    atlas.parts.filter(part => part.name.toLowerCase() === name).map(part => part.id)));
  return groups.map(group => {
    const included = resolve(group.concepts), excluded = resolve(group.exclude ?? []);
    const parts = atlas.parts.filter(part => included.has(part.id) && !excluded.has(part.id));
    if (!parts.length) throw new Error(`Missing anatomy group: ${group.id}`);
    return { group, parts };
  });
}

export async function loadStudyAnatomy(config: OrganStudyConfig, signal: AbortSignal, includeSkin = true,
  skinPadding = config.id === 'heart' ? 0.065 : 0.035): Promise<StudyAnatomy> {
  const response = await fetch(publicUrl('/models/atlas-female.json'), { signal });
  if (!response.ok) throw new Error(`Atlas HTTP ${response.status}`);
  const atlas = await response.json() as Atlas;
  const groups = resolveOrganGroups(atlas, config.groups);
  const bounds = new T.Box3(), groupBounds = new Map<string, T.Box3>();
  for (const { group, parts } of groups) {
    const box = new T.Box3();
    for (const part of parts) box.union(new T.Box3(new T.Vector3(...part.bounds[0]), new T.Vector3(...part.bounds[1])));
    groupBounds.set(group.id, box);
    if (!group.context) bounds.union(box);
  }
  const skinPart = includeSkin ? atlas.parts.find(part => part.name === 'Skin') : undefined;
  const wanted = [...groups.flatMap(({ parts }) => parts), ...(skinPart ? [skinPart] : [])];
  const buffers = new Map<number, ArrayBuffer>();
  await Promise.all([...new Set(wanted.map(part => part.chunk))].map(async index => {
    const chunk = atlas.chunks[index], compressed = !!chunk.gzip && typeof DecompressionStream !== 'undefined';
    const result = await fetch(publicUrl(compressed ? chunk.gzip! : chunk.url), { signal });
    buffers.set(index, await decodeModelResponse(result, chunk.bytes, compressed));
  }));
  signal.throwIfAborted();
  function geometry(part: Part, crop = false) {
    const buffer = buffers.get(part.chunk)!;
    const result = new T.BufferGeometry();
    const positions = new Float32Array(buffer, part.positions, part.vertexCount * 3);
    const indices = new Uint32Array(buffer, part.indices, part.indexCount);
    result.setAttribute('position', new T.BufferAttribute(positions, 3));
    result.setAttribute('normal', new T.BufferAttribute(new Int16Array(buffer, part.normals, part.vertexCount * 3), 3, true));
    if (crop) {
      const padding = part === skinPart ? skinPadding : config.id === 'heart' ? 0.065 : 0.035;
      const kept: number[] = [];
      for (let i = 0; i < indices.length; i += 3) {
        const y = (positions[indices[i] * 3 + 1] + positions[indices[i + 1] * 3 + 1] + positions[indices[i + 2] * 3 + 1]) / 3;
        const x = (positions[indices[i] * 3] + positions[indices[i + 1] * 3] + positions[indices[i + 2] * 3]) / 3;
        const inTorso = part !== skinPart || Math.abs(x - (bounds.min.x + bounds.max.x) / 2) <= Math.max(0.23, (bounds.max.x - bounds.min.x) / 2 + 0.035);
        if (inTorso && y >= bounds.min.y - padding && y <= bounds.max.y + padding) kept.push(indices[i], indices[i + 1], indices[i + 2]);
      }
      result.setIndex(kept);
    } else result.setIndex(new T.BufferAttribute(indices, 1));
    result.computeBoundingSphere();
    return result;
  }
  return { meshes: groups.map(({ group, parts }) => {
    const source = parts.map(part => geometry(part, group.context && config.id === 'heart'));
    const merged = mergeGeometries(source, false);
    source.forEach(item => item.dispose());
    if (!merged) throw new Error(`Could not assemble anatomy group: ${group.id}`);
    if (group.context && config.id === 'heart') {
      const displayed = new T.Box3(), position = merged.getAttribute('position'), index = merged.getIndex()!;
      const point = new T.Vector3();
      for (let i = 0; i < index.count; i++) displayed.expandByPoint(point.fromBufferAttribute(position, index.getX(i)));
      if (!displayed.isEmpty()) groupBounds.set(group.id, displayed);
    }
    return { group, geometry: merged };
  }),
    bounds, groups: groupBounds, skin: skinPart ? geometry(skinPart, true) : undefined,
    landmarks: Object.fromEntries(atlas.parts.map(part => [part.id, part.bounds])) };
}
