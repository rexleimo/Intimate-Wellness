import { solveContactTimeline } from './contact-mechanics.ts';
import { ContactComputationError, createContactComputation, type ContactComputationErrorCode } from './contact-computation.ts';
import type { ContactRoute, ContactLoading, ContactProfile, ContactSettings, ContactTimeline } from './contact-types.ts';
export type ContactRequest = { anatomy: ContactRoute } | { id: number; profile: ContactProfile; settings: ContactSettings; loading: ContactLoading };
export type ContactReply = { id: number } & ({ timeline: ContactTimeline } | { completed: number; total: number; partial: ContactTimeline } |
  { error: string; reason?: ContactComputationErrorCode; failedFrame?: number; milliseconds?: number });
let anatomy: ContactRoute;
self.addEventListener('message', ({ data }: MessageEvent<ContactRequest>) => {
  try {
    if ('anatomy' in data) { anatomy = data.anatomy; return; }
    let delivered = 0, lastDelivery = performance.now();
    const timeline = solveContactTimeline(anatomy, data.profile, data.settings, data.loading, (completed, total, partial) => {
      const now = performance.now();
      if (completed === total || delivered && completed - delivered < 5 && now - lastDelivery < 100) return;
      // Copy only new frames. Transferring these buffers would detach the solver's retained state.
      self.postMessage({ id: data.id, completed, total, partial: { ...partial, frames: partial.frames.slice(delivered) } } satisfies ContactReply);
      delivered = completed; lastDelivery = now;
    }, anatomy.pelvic ? createContactComputation({ stepMilliseconds: 60000, runMilliseconds: Infinity }) : undefined);
    const buffers = new Set<ArrayBuffer>();
    for (const frame of timeline.frames) {
      buffers.add(frame.pose.buffer as ArrayBuffer); buffers.add(frame.field.buffer as ArrayBuffer); buffers.add(frame.abdomen.buffer as ArrayBuffer);
      if (frame.channelCenters) buffers.add(frame.channelCenters.buffer as ArrayBuffer);
      if (frame.contactOutline) buffers.add(frame.contactOutline.buffer as ArrayBuffer);
      if (frame.abdomenPoints) buffers.add(frame.abdomenPoints.buffer as ArrayBuffer);
      if (frame.pelvicLandmarks) buffers.add(frame.pelvicLandmarks.buffer as ArrayBuffer);
      if (frame.cervicalReference) buffers.add(frame.cervicalReference.buffer as ArrayBuffer);
      if (frame.pelvicState) {
        buffers.add(frame.pelvicState.propAxis.buffer as ArrayBuffer);
        buffers.add(frame.pelvicState.propRadii.buffer as ArrayBuffer);
        buffers.add(frame.pelvicState.coilAxis.buffer as ArrayBuffer);
        buffers.add(frame.pelvicState.coilRadii.buffer as ArrayBuffer);
        buffers.add(frame.pelvicState.canalAxis.buffer as ArrayBuffer);
        buffers.add(frame.pelvicState.restCanalAxis.buffer as ArrayBuffer);
      }
      for (const points of frame.surfacePoints?.values() ?? []) buffers.add(points.buffer as ArrayBuffer);
    }
    self.postMessage({ id: data.id, timeline } satisfies ContactReply, { transfer: [...buffers] });
  } catch (cause) {
    if ('id' in data) self.postMessage({ id: data.id, error: cause instanceof Error ? cause.message : String(cause),
      ...(cause instanceof ContactComputationError ? { reason: cause.code, failedFrame: cause.frame, milliseconds: cause.milliseconds } : {}) } satisfies ContactReply);
  }
});
