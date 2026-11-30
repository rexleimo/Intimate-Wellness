import { solveInsertionTimeline, type InsertionOptions } from './pelvic-insertion.ts';
import { buildDistanceRoute, type DistanceRoute } from './pelvic-distance-route.ts';
import { createLengthTimeline } from './pelvic-length-animation.ts';
import { reuseStationaryBuffers } from './pelvic-stationary-buffers.ts';
import type { MoldProfile } from './pelvic-mold.ts';
import type { Reference } from './pelvic-reference.ts';
import { buildRoute, type Route } from './pelvic-route.ts';
import type { ContactSettings } from './contact-types.ts';

export type Simulation = ReturnType<typeof solveInsertionTimeline>;
export type SimulationOptions = InsertionOptions | { scenario: 'length'; contactSettings?: ContactSettings };
export type SimulationJob = { mold: MoldProfile; options: SimulationOptions };
export type SimulationRequest = { reference: Reference } | SimulationJob;
export type SimulationReply = { simulation: Simulation } | { error: string };

let reference: Reference;
let route: Route;
let distanceRoute: DistanceRoute | undefined;

self.addEventListener('message', ({ data }: MessageEvent<SimulationRequest>) => {
  try {
    if ('reference' in data) {
      reference = data.reference;
      route = buildRoute(reference);
      distanceRoute = undefined;
      return;
    }
    const simulation: Simulation = data.options.scenario === 'length' ?
      createLengthTimeline(reference, route, distanceRoute ??= buildDistanceRoute(reference, route), data.mold, data.options.contactSettings) :
      solveInsertionTimeline(reference, route, data.mold, data.options);
    reuseStationaryBuffers(simulation.frames);
    const buffers = new Set<Transferable>();
    for (const frame of simulation.frames) {
      for (const array of [frame.pose, frame.scales, frame.analPose, frame.analOpening, frame.abdomen,
        ...frame.points.values(), ...frame.expansion.values()]) buffers.add(array.buffer as ArrayBuffer);
    }
    self.postMessage({ simulation } satisfies SimulationReply, { transfer: [...buffers] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies SimulationReply);
  }
});
