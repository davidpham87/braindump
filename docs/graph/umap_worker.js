/**
 * Module Web Worker running incremental client-side UMAP optimization off the main thread.
 *
 * Inbound message:
 *   { type: 'run', runId, vectors, numDocs, dim, options, emitEvery = 6 }
 *
 * Outbound messages (each transferring a fresh Float32Array buffer):
 *   { type: 'init', runId, meta, coords3d, elapsedMs }
 *   { type: 'progress', runId, epoch, totalEpochs, coords3d, elapsedMs }
 *   { type: 'done', runId, epoch, totalEpochs, coords3d, meta, elapsedMs }
 *   { type: 'error', runId, message }
 */

import { UMAP } from './umap.js';

self.onmessage = (event) => {
  const msg = event?.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type !== 'run') return;

  const {
    runId,
    vectors,
    numDocs,
    dim,
    options = {},
    emitEvery = 6,
  } = msg;

  try {
    const t0 = performance.now();
    const umap = new UMAP(options);
    const meta = umap.initializeFit(vectors, numDocs, dim);

    const initCoords = umap.getNormalizedCoords3D();
    self.postMessage(
      {
        type: 'init',
        runId,
        meta,
        coords3d: initCoords,
        elapsedMs: performance.now() - t0,
      },
      [initCoords.buffer]
    );

    const batchEpochs = Math.max(1, Math.round(Number(emitEvery) || 6));
    let lastEpoch = umap.currentEpoch;
    let totalEpochs = meta.totalEpochs;

    while (umap.currentEpoch < totalEpochs) {
      const stepRes = umap.step(batchEpochs);
      lastEpoch = stepRes.epoch;
      totalEpochs = stepRes.totalEpochs;

      if (!stepRes.done) {
        const coords3d = umap.getNormalizedCoords3D();
        self.postMessage(
          {
            type: 'progress',
            runId,
            epoch: lastEpoch,
            totalEpochs,
            coords3d,
            elapsedMs: performance.now() - t0,
          },
          [coords3d.buffer]
        );
      }
    }

    const finalCoords = umap.getNormalizedCoords3D();
    self.postMessage(
      {
        type: 'done',
        runId,
        epoch: lastEpoch,
        totalEpochs,
        coords3d: finalCoords,
        meta,
        elapsedMs: performance.now() - t0,
      },
      [finalCoords.buffer]
    );
  } catch (err) {
    self.postMessage({
      type: 'error',
      runId: runId ?? null,
      message: err?.message || String(err),
    });
  }
};
