import { useEffect, useRef, useState } from 'react';
import type { Mold } from './pelvic-mold.ts';
import type { ContactAnatomy, ContactFrame, ContactLoading, ContactSettings, ContactTimeline } from './contact-types.ts';
import type { ContactReply, ContactRequest } from './contact-simulation.worker.ts';
import type { ContactComputationErrorCode } from './contact-computation.ts';
import { decodePelvicTimeline } from './pelvic-timeline-file.ts';
import { publicUrl } from './public-url.ts';
type Job = { mold: Mold; settings: ContactSettings; loading: ContactLoading };
type Progress = { job: Job; value: number };
const CACHE_BYTES = 128 * 1024 * 1024;
const jobKey = ({ mold, settings, loading }: Job) => JSON.stringify([mold.geometry.uuid, loading,
  settings.drive, settings.friction, settings.stiffness, settings.angle, settings.rodYoung]);

function timelineBytes(timeline: ContactTimeline) {
  const buffers = new Set<ArrayBufferLike>();
  for (const frame of timeline.frames) {
    for (const values of [frame.pose, frame.field, frame.abdomen, frame.channelCenters, frame.contactOutline, frame.abdomenPoints,
      frame.pelvicLandmarks, frame.cervicalReference]) if (values) buffers.add(values.buffer);
    for (const values of frame.surfacePoints?.values() ?? []) buffers.add(values.buffer);
  }
  return [...buffers].reduce((total, buffer) => total + buffer.byteLength, 0);
}

/** Saved timeline for the default selection; the version in its header must match the current solver. */
async function loadSavedTimeline(spec: string, signal: AbortSignal) {
  const response = await fetch(publicUrl(`/models/pelvic-timelines/${spec}.plt`), { signal });
  if (!response.ok) throw new Error(`Saved timeline HTTP ${response.status}`);
  const buffer = await response.arrayBuffer();
  if (typeof DecompressionStream === 'undefined') throw new Error('Saved timeline needs DecompressionStream');
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return decodePelvicTimeline(await new Response(stream).arrayBuffer());
}

export function useContactSimulation(anatomy: ContactAnatomy, job: Job, precomputed?: string) {
  const send = useRef<((job: Job) => void) | null>(null);
  const [result, setResult] = useState<{ job: Job; anatomy: ContactAnatomy; timeline: ContactTimeline }>();
  const [progress, setProgress] = useState<Progress>();
  const [error, setError] = useState(false), [attempt, setAttempt] = useState(0);
  const [failureReason, setFailureReason] = useState<ContactComputationErrorCode>();
  const cache = useRef({ anatomy, entries: new Map<string, { timeline: ContactTimeline; bytes: number }>() });
  useEffect(() => {
    if (cache.current.anatomy !== anatomy) cache.current = { anatomy, entries: new Map() };
    let worker: Worker | undefined, active: { job: Job; id: number; key: string; frames: ContactFrame[] } | undefined;
    let serial = 0, loading: AbortController | undefined;
    const fail = (cause: unknown) => { console.warn('Contact simulation unavailable', cause); setError(true); active = undefined; worker?.terminate(); worker = undefined; };
    function connect() {
      const instance = new Worker(new URL('./contact-simulation.worker.ts', import.meta.url), { type: 'module' });
      worker = instance;
      instance.onmessage = ({ data }: MessageEvent<ContactReply>) => {
        if (worker !== instance || !active || active.id !== data.id) return;
        if ('error' in data) { setFailureReason(data.reason); fail(data.error); return; }
        if ('completed' in data) {
          active.frames = [...active.frames, ...data.partial.frames];
          setProgress({ job: active.job, value: data.completed / data.total });
          setResult({ job: active.job, anatomy, timeline: { ...data.partial, frames: active.frames } }); return;
        }
        const { key, job: finished } = active, entries = cache.current.entries;
        const bytes = timelineBytes(data.timeline);
        if (bytes <= CACHE_BYTES) {
          entries.delete(key); entries.set(key, { timeline: data.timeline, bytes });
          let used = [...entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
          while (entries.size > 2 || used > CACHE_BYTES) {
            const oldest = entries.keys().next().value!; used -= entries.get(oldest)!.bytes; entries.delete(oldest);
          }
        }
        setProgress({ job: finished, value: 1 });
        setResult({ job: finished, anatomy, timeline: data.timeline }); active = undefined;
      };
      instance.onerror = event => { if (worker === instance) fail(event.message); };
      instance.onmessageerror = event => { if (worker === instance) fail(event); };
      const { module, stations, length, illustrationFrom, abdomen, pelvic, parts } = anatomy;
      instance.postMessage({ anatomy: { module, stations, length, illustrationFrom, abdomen, pelvic, ...(pelvic ? { parts } : {}) } } satisfies ContactRequest);
    }
    function runWorker(next: Job, id: number) {
      if (!worker) connect();
      const { length, rings, rigid } = next.mold;
      worker!.postMessage({ id, profile: { length, rigid, rings: rings.map(({ height, radius }) => ({ height, radius })) }, settings: next.settings, loading: next.loading } satisfies ContactRequest);
    }
    function start(next: Job) {
      try {
        setError(false);
        setFailureReason(undefined);
        loading?.abort(); loading = undefined;
        // A superseded solve cannot receive cancellation while its worker is busy.
        if (active) { worker?.terminate(); worker = undefined; active = undefined; }
        const key = jobKey(next), entries = cache.current.entries, cached = entries.get(key);
        if (cached) {
          entries.delete(key); entries.set(key, cached);
          setProgress({ job: next, value: 1 });
          setResult({ job: next, anatomy, timeline: cached.timeline }); return;
        }
        const id = ++serial;
        if (precomputed) {
          setProgress({ job: next, value: 0 });
          const controller = new AbortController(); loading = controller;
          loadSavedTimeline(precomputed, controller.signal).then(timeline => {
            if (controller.signal.aborted || serial !== id) return;
            setProgress({ job: next, value: 1 });
            setResult({ job: next, anatomy, timeline });
          }).catch(cause => {
            if (controller.signal.aborted || serial !== id) return;
            console.info('Saved pelvic timeline unavailable, solving in the background', cause);
            active = { job: next, id, key, frames: [] };
            runWorker(next, id);
          });
          return;
        }
        active = { job: next, id, key, frames: [] };
        setProgress({ job: next, value: 0 });
        runWorker(next, id);
      } catch (cause) { fail(cause); }
    }
    send.current = start;
    return () => { send.current = null; loading?.abort(); worker?.terminate(); };
  }, [anatomy, attempt, precomputed]);
  useEffect(() => {
    const timer = window.setTimeout(() => send.current?.(job), 120);
    return () => window.clearTimeout(timer);
  }, [anatomy, job, attempt, precomputed]);
  return { result, pending: result?.job !== job || result?.anatomy !== anatomy,
    preparing: progress?.job !== job || progress.value < 1,
    progress: progress?.job === job ? progress.value : 0, error, failureReason,
    retry: () => { setError(false); setAttempt(value => value + 1); } };
}
