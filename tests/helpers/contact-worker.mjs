import { parentPort, workerData } from 'node:worker_threads';

if (workerData?.clockTickMilliseconds) {
  let time = 0;
  Object.defineProperty(performance, 'now', { value: () => time += workerData.clockTickMilliseconds });
}

globalThis.self = {
  addEventListener: (_event, listener) => parentPort.on('message', data => listener({ data })),
  postMessage: (data, options) => parentPort.postMessage(data, options?.transfer),
};
await import('../../app/contact-simulation.worker.ts');
