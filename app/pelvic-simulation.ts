import { useEffect, useRef, useState } from 'react';
import type { Mold } from './pelvic-mold.ts';
import type { Reference } from './pelvic-reference.ts';
import type { Simulation, SimulationOptions, SimulationReply, SimulationRequest } from './pelvic-simulation.worker.ts';

type Request = { mold: Mold; options: SimulationOptions };
type Result = { request: Request; simulation: Simulation };

export function usePelvicSimulation(reference: Reference, request: Request) {
  const send = useRef<(request: Request) => void>(null);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let worker: Worker | undefined;
    let active: Request | undefined;
    let pending: Request | undefined;

    function fail(cause: unknown) {
      console.warn('Pelvic simulation unavailable', cause);
      setError(true);
      send.current = null;
      worker?.terminate();
    }

    function start(next: Request) {
      active = next;
      const { length, rings, rigid } = next.mold;
      worker!.postMessage({ mold: { length, rings: rings.map(({ height, radius }) => ({ height, radius })), rigid },
        options: next.options } satisfies SimulationRequest);
    }

    try {
      worker = new Worker(new URL('./pelvic-simulation.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<SimulationReply>) => {
        if ('error' in data) { fail(data.error); return; }
        if (pending) {
          const next = pending;
          pending = undefined;
          start(next);
        } else if (active) {
          setResult({ request: active, simulation: data.simulation });
          active = undefined;
        }
      };
      worker.onerror = event => fail(event.message);
      worker.onmessageerror = fail;
      worker.postMessage({ reference } satisfies SimulationRequest);
      send.current = next => {
        if (active) pending = next;
        else start(next);
      };
    } catch (cause) {
      fail(cause);
    }

    return () => {
      send.current = null;
      worker?.terminate();
    };
  }, [reference, attempt]);

  useEffect(() => { send.current?.(request); }, [reference, request, attempt]);
  return { result, pending: result?.request !== request, error,
    retry: () => { setError(false); setAttempt(value => value + 1); } };
}
