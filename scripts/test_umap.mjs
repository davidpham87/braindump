import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createPrng,
  findABParams,
  computePairwiseDistances,
  findKNearestNeighbors,
  smoothKnnDist,
  buildFuzzySimplicialSet,
  spectralInit,
  pcaInit,
  randomInit,
  normalizeCoords3D,
  UMAP,
  fitUMAP,
} from '../docs/graph/umap.js';
import {
  decodeCompressedVectorBlob,
  cosineSimilarity,
} from '../docs/graph/vector_search.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BLOBS_DIR = path.join(REPO_ROOT, 'docs', 'graph', 'blobs');

function l2NormalizeRows(vecs, numDocs, dim) {
  const out = new Float32Array(numDocs * dim);
  for (let i = 0; i < numDocs; i++) {
    const base = i * dim;
    let sumSq = 0;
    for (let j = 0; j < dim; j++) {
      const v = vecs[base + j];
      sumSq += v * v;
    }
    const inv = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 0;
    for (let j = 0; j < dim; j++) {
      out[base + j] = vecs[base + j] * inv;
    }
  }
  return out;
}

function makeDeterministicVectors(numDocs, dim, seed = 1337) {
  const rng = createPrng(seed);
  const raw = new Float32Array(numDocs * dim);
  for (let i = 0; i < raw.length; i++) {
    raw[i] = rng.nextFloat() * 2 - 1;
  }
  return l2NormalizeRows(raw, numDocs, dim);
}

function computeTopKIndices256Cosine(vectors, numDocs, dim, queryIdx, k) {
  const scores = [];
  for (let j = 0; j < numDocs; j++) {
    if (j === queryIdx) continue;
    const s = cosineSimilarity(vectors, queryIdx * dim, vectors, j * dim, dim);
    scores.push({ idx: j, score: s });
  }
  scores.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scores.slice(0, k).map((item) => item.idx);
}

function computeTopKIndices3DEuclidean(coords3d, numDocs, queryIdx, k) {
  const qx = coords3d[queryIdx * 3 + 0];
  const qy = coords3d[queryIdx * 3 + 1];
  const qz = coords3d[queryIdx * 3 + 2];
  const dists = [];
  for (let j = 0; j < numDocs; j++) {
    if (j === queryIdx) continue;
    const dx = coords3d[j * 3 + 0] - qx;
    const dy = coords3d[j * 3 + 1] - qy;
    const dz = coords3d[j * 3 + 2] - qz;
    dists.push({ idx: j, distSq: dx * dx + dy * dy + dz * dz });
  }
  dists.sort((a, b) => a.distSq - b.distSq || a.idx - b.idx);
  return dists.slice(0, k).map((item) => item.idx);
}

test('createPrng is deterministic and produces bounded floats and integers', () => {
  const a = createPrng(42);
  const b = createPrng(42);
  const c = createPrng(99);
  const seqA = [];
  const seqB = [];
  const seqC = [];
  for (let i = 0; i < 20; i++) {
    const fa = a.nextFloat();
    const fb = b.nextFloat();
    const fc = c.nextFloat();
    assert.ok(fa >= 0 && fa < 1);
    seqA.push(fa);
    seqB.push(fb);
    seqC.push(fc);
    const rInt = a.nextInt(7);
    assert.ok(Number.isInteger(rInt) && rInt >= 0 && rInt < 7);
    assert.equal(rInt, b.nextInt(7));
    assert.equal(a.nextInt(0), 0);
    assert.equal(b.nextInt(-3), 0);
  }
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
});

test('findABParams matches umap-learn reference values within 5e-3', () => {
  const cases = [
    { spread: 1.0, minDist: 0.0, expectedA: 1.932808, expectedB: 0.790495 },
    { spread: 1.0, minDist: 0.1, expectedA: 1.576943, expectedB: 0.895061 },
    { spread: 1.0, minDist: 0.15, expectedA: 1.414000, expectedB: 0.948815 },
    { spread: 1.0, minDist: 0.5, expectedA: 0.583030, expectedB: 1.334167 },
    { spread: 1.5, minDist: 0.25, expectedA: 0.621894, expectedB: 0.966823 },
  ];

  for (const { spread, minDist, expectedA, expectedB } of cases) {
    const { a, b } = findABParams(spread, minDist);
    assert.ok(Number.isFinite(a) && a > 0, `Invalid a=${a} for (${spread}, ${minDist})`);
    assert.ok(Number.isFinite(b) && b > 0, `Invalid b=${b} for (${spread}, ${minDist})`);
    assert.ok(
      Math.abs(a - expectedA) < 5e-3,
      `a mismatch for (${spread}, ${minDist}): got ${a}, expected ${expectedA}`
    );
    assert.ok(
      Math.abs(b - expectedB) < 5e-3,
      `b mismatch for (${spread}, ${minDist}): got ${b}, expected ${expectedB}`
    );
  }
});

test('computePairwiseDistances and findKNearestNeighbors handle cosine and euclidean metrics', () => {
  const vectors = new Float32Array([
    1, 0, 0, // doc 0
    0, 1, 0, // doc 1
    1, 1, 0, // doc 2
    0, 0, 0, // doc 3 (zero vector)
  ]);

  const cosDist = computePairwiseDistances(vectors, 4, 3, 'cosine');
  assert.equal(cosDist.length, 16);
  assert.equal(cosDist[0], 0);
  assert.ok(Math.abs(cosDist[0 * 4 + 1] - 1.0) < 1e-6);
  assert.ok(Math.abs(cosDist[0 * 4 + 2] - (1 - Math.SQRT1_2)) < 1e-5);
  assert.equal(cosDist[3 * 4 + 3], 0);
  assert.equal(cosDist[0 * 4 + 3], 1);

  const eucDist = computePairwiseDistances(vectors, 4, 3, 'euclidean');
  assert.ok(Math.abs(eucDist[0 * 4 + 1] - Math.SQRT2) < 1e-5);
  assert.ok(Math.abs(eucDist[0 * 4 + 2] - 1.0) < 1e-6);
  assert.equal(eucDist[0 * 4 + 2], eucDist[2 * 4 + 0]);

  assert.throws(() => computePairwiseDistances(vectors, 4, 3, 'manhattan'));

  const knn = findKNearestNeighbors(eucDist, 4, 3);
  assert.equal(knn.k, 3);
  assert.equal(knn.knnIndices.length, 12);
  assert.equal(knn.knnDists.length, 12);
  // Node 0: self=0, nearest=2 (dist 1), next=3 (dist 1) or 1 (dist sqrt(2))
  assert.equal(knn.knnIndices[0], 0);
  assert.equal(knn.knnDists[0], 0);
  assert.equal(knn.knnIndices[1], 2);
});

test('smoothKnnDist matches log2(k) cardinality and handles duplicate/zero distances cleanly', () => {
  const numDocs = 4;
  const k = 6;
  const knnDists = new Float32Array([
    0.0, 0.12, 0.25, 0.42, 0.68, 1.05,
    0.0, 0.05, 0.15, 0.35, 0.60, 0.95,
    0.0, 0.20, 0.30, 0.45, 0.70, 1.20,
    0.0, 0.08, 0.18, 0.28, 0.50, 0.85,
  ]);
  const { sigmas, rhos } = smoothKnnDist(knnDists, numDocs, k);
  assert.ok(sigmas instanceof Float32Array);
  assert.ok(rhos instanceof Float32Array);
  assert.equal(sigmas.length, numDocs);
  assert.equal(rhos.length, numDocs);

  const target = Math.log2(k);
  for (let i = 0; i < numDocs; i++) {
    assert.ok(Number.isFinite(sigmas[i]) && sigmas[i] > 0, `Invalid sigma[${i}]=${sigmas[i]}`);
    assert.ok(Number.isFinite(rhos[i]) && rhos[i] >= 0, `Invalid rho[${i}]=${rhos[i]}`);
    let cardSum = 0;
    for (let j = 1; j < k; j++) {
      const d = knnDists[i * k + j] - rhos[i];
      cardSum += d > 0 ? Math.exp(-d / sigmas[i]) : 1.0;
    }
    assert.ok(
      Math.abs(cardSum - target) < 1e-3,
      `Doc ${i} cardinality sum ${cardSum} differs from log2(${k})=${target}`
    );
  }

  // Duplicate and all-zero distances
  const dupDists = new Float32Array([
    0.0, 0.0, 0.0, 0.2, 0.5, 0.9,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    0.0, 0.3, 0.3, 0.3, 0.6, 0.9,
  ]);
  const dupRes = smoothKnnDist(dupDists, 3, k);
  for (let i = 0; i < 3; i++) {
    assert.ok(Number.isFinite(dupRes.sigmas[i]) && dupRes.sigmas[i] > 0);
    assert.ok(Number.isFinite(dupRes.rhos[i]) && dupRes.rhos[i] >= 0);
  }
});

test('buildFuzzySimplicialSet guarantees symmetry, weights in (0, 1], and no self-loops', () => {
  const numDocs = 6;
  const k = 4;
  const knnIndices = new Int32Array([
    0, 1, 2, 3,
    1, 0, 2, 4,
    2, 1, 0, 5,
    3, 4, 5, 0,
    4, 3, 5, 1,
    5, 4, 3, 2,
  ]);
  const knnDists = new Float32Array([
    0.0, 0.1, 0.25, 0.8,
    0.0, 0.1, 0.18, 0.7,
    0.0, 0.18, 0.25, 0.9,
    0.0, 0.12, 0.30, 0.85,
    0.0, 0.12, 0.22, 0.65,
    0.0, 0.22, 0.30, 0.92,
  ]);

  const { sigmas, rhos } = smoothKnnDist(knnDists, numDocs, k);
  const { head, tail, weights, numEdges } = buildFuzzySimplicialSet(
    knnIndices,
    knnDists,
    numDocs,
    k,
    sigmas,
    rhos
  );

  assert.ok(numEdges > 0);
  assert.equal(head.length, numEdges);
  assert.equal(tail.length, numEdges);
  assert.equal(weights.length, numEdges);

  const edgeMap = new Map();
  for (let e = 0; e < numEdges; e++) {
    const i = head[e];
    const j = tail[e];
    const w = weights[e];
    assert.notEqual(i, j, `Self-loop at ${i}`);
    assert.ok(Number.isFinite(w) && w > 0 && w <= 1, `Weight out of (0, 1]: ${w}`);
    const key = `${i}:${j}`;
    assert.equal(edgeMap.has(key), false, `Duplicate directed edge ${key}`);
    edgeMap.set(key, w);
  }

  for (const [key, w] of edgeMap.entries()) {
    const [iStr, jStr] = key.split(':');
    const revKey = `${jStr}:${iStr}`;
    assert.equal(edgeMap.has(revKey), true, `Missing symmetric reverse edge for ${key}`);
    assert.equal(edgeMap.get(revKey), w, `Weight asymmetry on ${key} vs ${revKey}`);
  }
});

test('init helpers and normalizeCoords3D produce finite bounded coordinates', () => {
  const numDocs = 12;
  const dim = 8;
  const vectors = makeDeterministicVectors(numDocs, dim, 314);
  const dists = computePairwiseDistances(vectors, numDocs, dim, 'cosine');
  const knn = findKNearestNeighbors(dists, numDocs, 5);
  const { sigmas, rhos } = smoothKnnDist(knn.knnDists, numDocs, knn.k);
  const graph = buildFuzzySimplicialSet(
    knn.knnIndices,
    knn.knnDists,
    numDocs,
    knn.k,
    sigmas,
    rhos
  );

  const spec = spectralInit(graph.head, graph.tail, graph.weights, numDocs, 3, createPrng(42));
  if (spec !== null) {
    assert.equal(spec.length, numDocs * 3);
    assert.ok(spec.every((v) => Number.isFinite(v)));
  }

  const pca = pcaInit(vectors, numDocs, dim, 3, createPrng(42));
  if (pca !== null) {
    assert.equal(pca.length, numDocs * 3);
    assert.ok(pca.every((v) => Number.isFinite(v)));
  }

  const rand = randomInit(numDocs, 2, createPrng(42));
  assert.equal(rand.length, numDocs * 2);
  const norm2d = normalizeCoords3D(rand, numDocs, 2, 9.5);
  assert.equal(norm2d.length, numDocs * 3);
  for (let i = 0; i < numDocs; i++) {
    assert.equal(norm2d[i * 3 + 2], 0);
    assert.ok(Math.abs(norm2d[i * 3 + 0]) <= 9.51);
    assert.ok(Math.abs(norm2d[i * 3 + 1]) <= 9.51);
  }
});

test('UMAP determinism across seeds and exact incremental step(10) parity with fitUMAP', () => {
  const numDocs = 20;
  const dim = 16;
  const vectors = makeDeterministicVectors(numDocs, dim, 2026);
  const opts = {
    nComponents: 3,
    nNeighbors: 6,
    minDist: 0.15,
    spread: 1.0,
    metric: 'cosine',
    nEpochs: 60,
    seed: 42,
  };

  const run1 = fitUMAP(vectors, numDocs, dim, opts);
  const run2 = fitUMAP(vectors, numDocs, dim, opts);
  const runDiff = fitUMAP(vectors, numDocs, dim, { ...opts, seed: 123 });

  assert.equal(run1.coords3d.length, numDocs * 3);
  assert.equal(
    Buffer.from(run1.coords3d.buffer, run1.coords3d.byteOffset, run1.coords3d.byteLength).equals(
      Buffer.from(run2.coords3d.buffer, run2.coords3d.byteOffset, run2.coords3d.byteLength)
    ),
    true,
    'Same seed must yield bit-identical coords3d'
  );

  let anyDifferent = false;
  for (let i = 0; i < run1.coords3d.length; i++) {
    if (Math.abs(run1.coords3d[i] - runDiff.coords3d[i]) > 1e-4) {
      anyDifferent = true;
      break;
    }
  }
  assert.equal(anyDifferent, true, 'Different seed must yield different output');

  // Exact incremental step(10) loop parity
  const umap = new UMAP(opts);
  const meta = umap.initializeFit(vectors, numDocs, dim);
  assert.equal(meta.totalEpochs, 60);
  let stepRes;
  do {
    stepRes = umap.step(10);
  } while (!stepRes.done);
  assert.equal(stepRes.epoch, 60);

  const incCoords = umap.getNormalizedCoords3D();
  assert.equal(incCoords.length, run1.coords3d.length);
  for (let i = 0; i < incCoords.length; i++) {
    assert.equal(
      incCoords[i],
      run1.coords3d[i],
      `Incremental parity mismatch at index ${i}: ${incCoords[i]} !== ${run1.coords3d[i]}`
    );
  }
});

test('UMAP separates 3 synthetic 32D clusters into distinct 3D clusters', () => {
  const perCluster = 14;
  const numClusters = 3;
  const numDocs = perCluster * numClusters;
  const dim = 32;
  const rng = createPrng(777);
  const raw = new Float32Array(numDocs * dim);

  for (let c = 0; c < numClusters; c++) {
    const startCol = c * 10;
    for (let p = 0; p < perCluster; p++) {
      const row = c * perCluster + p;
      const base = row * dim;
      for (let d = 0; d < dim; d++) {
        raw[base + d] = (rng.nextFloat() * 2 - 1) * 0.08;
      }
      for (let d = startCol; d < startCol + 10; d++) {
        raw[base + d] += 1.0;
      }
    }
  }
  const vectors = l2NormalizeRows(raw, numDocs, dim);

  const res = fitUMAP(vectors, numDocs, dim, {
    nComponents: 3,
    nNeighbors: 8,
    minDist: 0.15,
    spread: 1.0,
    metric: 'cosine',
    seed: 42,
  });

  const centroids = [];
  let totalIntraRadius = 0;
  for (let c = 0; c < numClusters; c++) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let p = 0; p < perCluster; p++) {
      const idx = (c * perCluster + p) * 3;
      cx += res.coords3d[idx + 0];
      cy += res.coords3d[idx + 1];
      cz += res.coords3d[idx + 2];
    }
    cx /= perCluster;
    cy /= perCluster;
    cz /= perCluster;
    centroids.push([cx, cy, cz]);

    for (let p = 0; p < perCluster; p++) {
      const idx = (c * perCluster + p) * 3;
      const dx = res.coords3d[idx + 0] - cx;
      const dy = res.coords3d[idx + 1] - cy;
      const dz = res.coords3d[idx + 2] - cz;
      totalIntraRadius += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
  }
  const meanIntraRadius = totalIntraRadius / numDocs;

  let minInterDist = Infinity;
  for (let a = 0; a < numClusters; a++) {
    for (let b = a + 1; b < numClusters; b++) {
      const dx = centroids[a][0] - centroids[b][0];
      const dy = centroids[a][1] - centroids[b][1];
      const dz = centroids[a][2] - centroids[b][2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < minInterDist) minInterDist = d;
    }
  }

  assert.ok(
    minInterDist > 2 * meanIntraRadius,
    `Expected minInterDist (${minInterDist.toFixed(3)}) > 2 * meanIntraRadius (${(2 * meanIntraRadius).toFixed(3)})`
  );
});

test('Real BDVB corpus integration (docs/graph/blobs/vectors_256d_int8.bin.gz)', async () => {
  const blobPath = path.join(BLOBS_DIR, 'vectors_256d_int8.bin.gz');
  const gzBytes = await fs.readFile(blobPath);
  const blob = await decodeCompressedVectorBlob(gzBytes);

  const numDocs = blob.header.numDocs;
  const dim = blob.header.dim;
  assert.ok(numDocs >= 75, `Expected >= 75 docs, got ${numDocs}`);
  assert.equal(dim, 256);

  // 1. 3D cosine projection on clusteringVectors
  const res3d = fitUMAP(blob.clusteringVectors, numDocs, dim, {
    nComponents: 3,
    nNeighbors: 10,
    minDist: 0.15,
    spread: 1.0,
    metric: 'cosine',
    seed: 42,
  });

  assert.equal(res3d.coords3d.length, numDocs * 3);
  assert.ok(res3d.totalMs < 15000, `3D UMAP took too long: ${res3d.totalMs}ms`);

  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let maxAbs3d = 0;
  for (let i = 0; i < numDocs; i++) {
    const x = res3d.coords3d[i * 3 + 0];
    const y = res3d.coords3d[i * 3 + 1];
    const z = res3d.coords3d[i * 3 + 2];
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    sumX += x;
    sumY += y;
    sumZ += z;
    maxAbs3d = Math.max(maxAbs3d, Math.abs(x), Math.abs(y), Math.abs(z));
  }
  assert.ok(Math.abs(sumX / numDocs) < 1e-3, `3D mean X not centered: ${sumX / numDocs}`);
  assert.ok(Math.abs(sumY / numDocs) < 1e-3, `3D mean Y not centered: ${sumY / numDocs}`);
  assert.ok(Math.abs(sumZ / numDocs) < 1e-3, `3D mean Z not centered: ${sumZ / numDocs}`);
  assert.ok(maxAbs3d <= 9.51, `3D maxAbs ${maxAbs3d} exceeds 9.51`);
  assert.ok(maxAbs3d > 1.0, `3D projection collapsed: maxAbs=${maxAbs3d}`);

  // Local k-NN overlap preservation well above random baseline
  const kEval = 10;
  let overlapHits = 0;
  for (let i = 0; i < numDocs; i++) {
    const highKnn = new Set(computeTopKIndices256Cosine(blob.clusteringVectors, numDocs, dim, i, kEval));
    const lowKnn = computeTopKIndices3DEuclidean(res3d.coords3d, numDocs, i, kEval);
    for (const nbr of lowKnn) {
      if (highKnn.has(nbr)) overlapHits += 1;
    }
  }
  const knnOverlap = overlapHits / (numDocs * kEval);
  const randomBaseline = kEval / (numDocs - 1);
  assert.ok(
    knnOverlap > randomBaseline * 2.5,
    `3D UMAP local ${kEval}-NN overlap ${knnOverlap.toFixed(4)} not well above random ${randomBaseline.toFixed(4)}`
  );

  // 2. 2D euclidean projection on searchVectors
  const res2d = fitUMAP(blob.searchVectors, numDocs, dim, {
    nComponents: 2,
    nNeighbors: 10,
    minDist: 0.15,
    spread: 1.0,
    metric: 'euclidean',
    seed: 42,
  });

  assert.equal(res2d.coords3d.length, numDocs * 3);
  let sum2X = 0;
  let sum2Y = 0;
  let maxAbs2d = 0;
  for (let i = 0; i < numDocs; i++) {
    const x = res2d.coords3d[i * 3 + 0];
    const y = res2d.coords3d[i * 3 + 1];
    const z = res2d.coords3d[i * 3 + 2];
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    assert.equal(z, 0, `2D UMAP z[${i}] must be 0, got ${z}`);
    sum2X += x;
    sum2Y += y;
    maxAbs2d = Math.max(maxAbs2d, Math.abs(x), Math.abs(y));
  }
  assert.ok(Math.abs(sum2X / numDocs) < 1e-3, `2D mean X not centered: ${sum2X / numDocs}`);
  assert.ok(Math.abs(sum2Y / numDocs) < 1e-3, `2D mean Y not centered: ${sum2Y / numDocs}`);
  assert.ok(maxAbs2d <= 9.51, `2D maxAbs ${maxAbs2d} exceeds 9.51`);
  assert.ok(maxAbs2d > 1.0, `2D projection collapsed: maxAbs=${maxAbs2d}`);
});

test('UMAP handles edge cases: n=0, n=1, n=2, n=4, duplicate vectors, and nNeighbors > n', () => {
  const dim = 16;

  // n = 0
  const r0 = fitUMAP(new Float32Array(0), 0, dim);
  assert.equal(r0.numDocs, 0);
  assert.equal(r0.coords3d.length, 0);
  assert.equal(r0.totalEpochs, 0);

  // n = 1
  const r1 = fitUMAP(makeDeterministicVectors(1, dim, 1), 1, dim);
  assert.equal(r1.numDocs, 1);
  assert.equal(r1.coords3d.length, 3);
  assert.deepEqual(Array.from(r1.coords3d), [0, 0, 0]);

  // n = 2
  const r2 = fitUMAP(makeDeterministicVectors(2, dim, 2), 2, dim);
  assert.equal(r2.numDocs, 2);
  assert.equal(r2.coords3d.length, 6);
  assert.ok(r2.coords3d.every((v) => Number.isFinite(v) && Math.abs(v) <= 9.51));
  const pairDist = Math.hypot(
    r2.coords3d[0] - r2.coords3d[3],
    r2.coords3d[1] - r2.coords3d[4],
    r2.coords3d[2] - r2.coords3d[5]
  );
  assert.ok(pairDist > 1.0, `n=2 points should be separated, dist=${pairDist}`);

  // n = 4
  const r4 = fitUMAP(makeDeterministicVectors(4, dim, 3), 4, dim, { nNeighbors: 3 });
  assert.equal(r4.numDocs, 4);
  assert.equal(r4.coords3d.length, 12);
  assert.ok(r4.coords3d.every((v) => Number.isFinite(v) && Math.abs(v) <= 9.51));

  // Identical duplicate vectors (all 8 identical)
  const dupAll = new Float32Array(8 * dim);
  for (let i = 0; i < 8; i++) {
    dupAll[i * dim] = 1.0;
  }
  const rDupAll = fitUMAP(dupAll, 8, dim, { nNeighbors: 5, seed: 42 });
  assert.equal(rDupAll.coords3d.length, 24);
  assert.ok(rDupAll.coords3d.every((v) => Number.isFinite(v) && Math.abs(v) <= 9.51));

  // Mixed duplicate pairs
  const base4 = makeDeterministicVectors(4, dim, 19);
  const dupPairs = new Float32Array(8 * dim);
  dupPairs.set(base4, 0);
  dupPairs.set(base4, 4 * dim);
  const rDupPairs = fitUMAP(dupPairs, 8, dim, { nNeighbors: 5, seed: 42 });
  assert.equal(rDupPairs.coords3d.length, 24);
  assert.ok(rDupPairs.coords3d.every((v) => Number.isFinite(v) && Math.abs(v) <= 9.51));

  // nNeighbors > n
  const rClamped = fitUMAP(makeDeterministicVectors(6, dim, 7), 6, dim, { nNeighbors: 50 });
  assert.equal(rClamped.coords3d.length, 18);
  assert.ok(rClamped.nNeighbors <= 6);
  assert.ok(rClamped.coords3d.every((v) => Number.isFinite(v) && Math.abs(v) <= 9.51));
});
