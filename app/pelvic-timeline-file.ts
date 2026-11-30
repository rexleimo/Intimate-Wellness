import type { ContactFrame, ContactTimeline } from './contact-types.ts';

/**
 * Version hash of the precomputed pelvic timeline layout. Bump it whenever the solver, rest geometry,
 * display refinement or frame layout changes; a mismatch invalidates every saved timeline instead of
 * silently mixing incompatible files.
 */
export const PELVIC_TIMELINE_VERSION = 'pelvic-authored-v8-2026-11-29';
export const PELVIC_SURFACE_KEYFRAME_INTERVAL = 1;
const MAGIC = 'NSWTPLT1';

type Layout = { length: number; min: number; scale: number; float?: boolean };
type SurfaceLayout = Layout & { keyframes: number[] };
type Header = {
  version: string; family: string; size: string; length: number; rigid: boolean;
  routeLength: number; maxAdvance: number; peakFrame: number;
  layout: Record<string, Layout>;
  surfaces: Record<string, SurfaceLayout>;
  frames: Record<string, unknown>[];
};

const scalarArrays = ['pose', 'field', 'abdomen', 'abdomenPoints', 'channelCenters', 'contactOutline',
  'pelvicLandmarks', 'cervicalReference'] as const;
type ScalarArrayKey = typeof scalarArrays[number];
const floatArrays = new Set<ScalarArrayKey>(scalarArrays);

function frameFields(frame: ContactFrame) {
  const outer: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(frame)) {
    if (value === undefined || key === 'surfacePoints') continue;
    if ((scalarArrays as readonly string[]).includes(key) || ArrayBuffer.isView(value)) continue;
    outer[key] = value;
  }
  return outer;
}

function range(values: Iterable<number>) {
  let min = Infinity, max = -Infinity;
  for (const value of values) { if (value < min) min = value; if (value > max) max = value; }
  if (!Number.isFinite(min)) { min = 0; max = 0; }
  return { min, scale: (max - min) / 65534 || 1e-12 };
}

/** Versioned binary timeline. Geometry retains the exact Float32 values checked by the live solver. */
export function encodePelvicTimeline(timeline: ContactTimeline, meta: { family: string; size: string; length: number; rigid: boolean }) {
  const header: Header = { version: PELVIC_TIMELINE_VERSION, ...meta, routeLength: timeline.routeLength,
    maxAdvance: timeline.maxAdvance, peakFrame: timeline.peakFrame, layout: {}, surfaces: {}, frames: [] };
  const payloads: { key: string; data: Int16Array | Float32Array }[] = [];
  for (const key of scalarArrays) {
    const arrays = timeline.frames.map(frame => (frame[key] as Float32Array | undefined));
    const first = arrays.find(array => array !== undefined);
    if (!first) continue;
    const layout: Layout = { length: first.length, min: 0, scale: 1 };
    const missing: number[] = [];
    if (floatArrays.has(key)) {
      layout.float = true;
      const joined = new Float32Array(first.length * timeline.frames.length);
      arrays.forEach((array, index) => { if (array) joined.set(array, index * first.length); else missing.push(index); });
      payloads.push({ key, data: joined });
    } else {
      const values: number[] = [];
      for (const array of arrays) if (array) for (const value of array) values.push(value);
      Object.assign(layout, range(values));
      const joined = new Int16Array(first.length * timeline.frames.length);
      arrays.forEach((array, index) => {
        if (!array) { missing.push(index); return; }
        for (let at = 0; at < first.length; at++) joined[index * first.length + at] = Math.max(-32767, Math.min(32767, Math.round((array[at] - layout.min) / layout.scale)));
      });
      payloads.push({ key, data: joined });
    }
    header.layout[key] = layout;
    if (missing.length) {
      const extra = header as Header & { missing: Record<string, number[]> };
      extra.missing ??= {};
      extra.missing[key] = missing;
    }
  }
  const partIDs = new Set<string>();
  for (const frame of timeline.frames) for (const id of frame.surfacePoints?.keys() ?? []) partIDs.add(id);
  for (const id of partIDs) {
    const present: number[] = [];
    timeline.frames.forEach((frame, index) => { if (frame.surfacePoints?.get(id)) present.push(index); });
    const keyframes = present.filter(index => index % PELVIC_SURFACE_KEYFRAME_INTERVAL === 0);
    for (const edge of [present[0], present.at(-1)!]) if (!keyframes.includes(edge)) keyframes.push(edge);
    keyframes.sort((a, b) => a - b);
    const values: number[] = [];
    for (const index of keyframes) for (const value of timeline.frames[index].surfacePoints!.get(id)!) values.push(value);
    const layout = { keyframes, min: 0, scale: 1, float: true, length: values.length / keyframes.length };
    header.surfaces[id] = layout;
    const joined = new Float32Array(layout.length * keyframes.length);
    keyframes.forEach((index, at) => {
      const array = timeline.frames[index].surfacePoints!.get(id)!;
      joined.set(array, at * layout.length);
    });
    payloads.push({ key: `surface:${id}`, data: joined });
  }
  header.frames = timeline.frames.map(frame => {
    const fields = frameFields(frame);
    fields.surfaces = [...(frame.surfacePoints?.keys() ?? [])];
    return fields;
  });
  const encoder = new TextEncoder(), version = encoder.encode(header.version), json = encoder.encode(JSON.stringify(header));
  let bytes = 16 + version.length + json.length;
  for (const payload of payloads) bytes += payload.data.byteLength;
  const output = new Uint8Array(bytes), view = new DataView(output.buffer);
  output.set(encoder.encode(MAGIC), 0);
  view.setUint32(8, version.length, true); output.set(version, 12);
  view.setUint32(12 + version.length, json.length, true); output.set(json, 16 + version.length);
  let offset = 16 + version.length + json.length;
  for (const payload of payloads) {
    const raw = new Uint8Array(payload.data.buffer, payload.data.byteOffset, payload.data.byteLength);
    output.set(raw, offset); offset += raw.byteLength;
  }
  return output;
}

/** Decode saved geometry without interpolation or quantization that could recreate contact violations. */
export function decodePelvicTimeline(buffer: ArrayBuffer): ContactTimeline {
  const view = new DataView(buffer), decoder = new TextDecoder();
  if (decoder.decode(new Uint8Array(buffer, 0, 8)) !== MAGIC) throw new Error('Not a pelvic timeline file');
  const versionLength = view.getUint32(8, true);
  const version = decoder.decode(new Uint8Array(buffer, 12, versionLength));
  if (version !== PELVIC_TIMELINE_VERSION) throw new Error(`Stale pelvic timeline: ${version}`);
  const jsonLength = view.getUint32(12 + versionLength, true);
  const header = JSON.parse(decoder.decode(new Uint8Array(buffer, 16 + versionLength, jsonLength))) as Header & { missing?: Record<string, number[]> };
  let offset = 16 + versionLength + jsonLength;
  const scalarData = new Map<string, Int16Array | Float32Array>(), surfaceData = new Map<string, Int16Array | Float32Array>();
  const frameCount = header.frames.length;
  for (const [key, layout] of Object.entries(header.layout)) {
    const bytes = layout.length * frameCount * (layout.float ? 4 : 2), raw = buffer.slice(offset, offset + bytes); offset += bytes;
    scalarData.set(key, layout.float ? new Float32Array(raw) : new Int16Array(raw));
  }
  for (const [id, layout] of Object.entries(header.surfaces)) {
    const bytes = layout.length * layout.keyframes.length * (layout.float ? 4 : 2), raw = buffer.slice(offset, offset + bytes); offset += bytes;
    surfaceData.set(id, layout.float ? new Float32Array(raw) : new Int16Array(raw));
  }
  const decodeArray = (data: Int16Array | Float32Array, layout: Layout, from: number, into = new Float32Array(layout.length)) => {
    if (layout.float) { into.set(data.subarray(from * layout.length, (from + 1) * layout.length)); return into; }
    for (let at = 0; at < layout.length; at++) into[at] = (data as Int16Array)[from * layout.length + at] * layout.scale + layout.min;
    return into;
  };
  const frames: ContactFrame[] = header.frames.map((fields, index) => {
    const frame = { ...fields } as unknown as ContactFrame;
    for (const [key, layout] of Object.entries(header.layout)) {
      const data = scalarData.get(key)!;
      if (layout.float) frame[key as ScalarArrayKey] = Float32Array.from(data.subarray(index * layout.length, (index + 1) * layout.length));
      else frame[key as ScalarArrayKey] = decodeArray(data, layout, index);
    }
    for (const [key, indices] of Object.entries(header.missing ?? {})) if (indices.includes(index)) delete (frame as unknown as Record<string, unknown>)[key];
    let cache: Map<string, Float32Array> | undefined;
    Object.defineProperty(frame, 'surfacePoints', {
      configurable: true,
      get() {
        if (cache) return cache;
        cache = new Map();
        for (const id of (fields.surfaces as string[] | undefined) ?? []) {
          const layout = header.surfaces[id], data = surfaceData.get(id)!;
          const exact = layout.keyframes.indexOf(index);
          if (exact >= 0) { cache.set(id, decodeArray(data, layout, exact)); continue; }
          throw new Error(`Pelvic timeline is missing checked surface ${id} at frame ${index}`);
        }
        return cache;
      },
      set(value: Map<string, Float32Array> | undefined) { cache = value; },
    });
    return frame;
  });
  return { frames, maxAdvance: header.maxAdvance, peakFrame: header.peakFrame, routeLength: header.routeLength };
}
