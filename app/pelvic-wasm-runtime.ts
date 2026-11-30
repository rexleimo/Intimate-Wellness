import RAPIER from '@dimforge/rapier3d-compat';

let initialization: Promise<void> | undefined;

/** Initialize the existing Rust/WASM engine once per worker. A failed initialization remains retryable. */
export async function initializePelvicWasm() {
  initialization ??= RAPIER.init().catch(cause => { initialization = undefined; throw cause; });
  await initialization;
}

export { RAPIER };
