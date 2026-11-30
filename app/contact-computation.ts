import type { ContactFrame } from './contact-types.ts';

export type ContactComputationErrorCode = 'step-timeout' | 'run-timeout' | 'nonconvergence';
export class ContactComputationError extends Error {
  constructor(readonly code: ContactComputationErrorCode, readonly frame: number, readonly milliseconds: number) {
    super(`Contact computation failed (${code}) at frame ${frame} after ${milliseconds.toFixed(1)} ms`);
    this.name = 'ContactComputationError';
  }
}

export type ContactComputationControl = {
  beginFrame(index: number): void;
  checkpoint(): void;
  acceptFrame(frame: Pick<ContactFrame, 'limit'>): void;
};

/** A frame count is progress, not an estimate of time remaining. Stop unsuccessful interactive work explicitly. */
export function createContactComputation({ stepMilliseconds = 2000, runMilliseconds = 15000,
  now = () => performance.now() }: { stepMilliseconds?: number; runMilliseconds?: number; now?: () => number } = {}): ContactComputationControl {
  if (!Number.isFinite(stepMilliseconds) || stepMilliseconds <= 0 || runMilliseconds !== Infinity && (!Number.isFinite(runMilliseconds) || runMilliseconds <= 0))
    throw new Error('Invalid contact computation budget');
  const started = now();
  let frame = -1, frameStarted = started, failure: ContactComputationError | undefined;
  const reject = (code: ContactComputationErrorCode, milliseconds: number): never => {
    failure = new ContactComputationError(code, frame, milliseconds); throw failure;
  };
  const checkpoint = () => {
    if (failure) throw failure;
    const current = now();
    if (current - started > runMilliseconds) reject('run-timeout', current - started);
    if (frame >= 0 && current - frameStarted > stepMilliseconds) reject('step-timeout', current - frameStarted);
  };
  return {
    beginFrame(index) { checkpoint(); frame = index; frameStarted = now(); },
    checkpoint,
    acceptFrame(state) { checkpoint(); if (state.limit === 'solver') reject('nonconvergence', now() - frameStarted); },
  };
}
