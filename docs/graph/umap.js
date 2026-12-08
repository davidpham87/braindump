/**
 * Zero-dependency client-side UMAP dimensionality reduction engine.
 *
 * Compatible with browser main thread, ES module Web Workers, and Node 22.
 * Implements:
 * - Deterministic Mulberry32 PRNG (`createPrng`)
 * - Curve fitting for UMAP attraction/repulsion hyperparameters (`findABParams`)
 * - Pairwise cosine & Euclidean distance matrices (`computePairwiseDistances`)
 * - Exact k-nearest neighbor graph (`findKNearestNeighbors`)
 * - Smooth k-NN distance binary search (`smoothKnnDist`)
 * - Fuzzy simplicial set construction & symmetrization (`buildFuzzySimplicialSet`)
 * - Spectral, PCA, and random initializations (`spectralInit`, `pcaInit`, `randomInit`)
 * - 3D normalization (`normalizeCoords3D`)
 * - Incremental and single-shot SGD optimization (`UMAP`, `fitUMAP`)
 */

const SMOOTH_K_TOLERANCE = 1e-5;
const MIN_K_DIST_SCALE = 1e-3;

const DEFAULT_OPTIONS = Object.freeze({
  nComponents: 3,
  nNeighbors: 10,
  minDist: 0.15,
  spread: 1.0,
  metric: 'cosine',
  nEpochs: null,
  learningRate: 1.0,
  negativeSampleRate: 5,
  repulsionStrength: 1.0,
  localConnectivity: 1.0,
  setOpMixRatio: 1.0,
  seed: 42,
  init: 'spectral',
  targetScale: 9.5,
});

function clamp(val, minVal, maxVal) {
  return val > maxVal ? maxVal : val < minVal ? minVal : val;
}

/**
 * Deterministic Mulberry32 PRNG.
 *
 * @param {number} [seed=42]
 * @returns {{ nextFloat: () => number, nextInt: (max: number) => number }}
 */
export function createPrng(seed = 42) {
  let state = Number(seed) >>> 0;

  function nextFloat() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function nextInt(max) {
    if (!(max > 0)) return 0;
    const limit = Math.floor(max);
    if (limit <= 0) return 0;
    const idx = Math.floor(nextFloat() * limit);
    return idx >= limit ? limit - 1 : idx;
  }

  return { nextFloat, nextInt };
}

/**
 * Fit `(a, b)` parameters for `1 / (1 + a * x^(2*b))` matching UMAP's
 * `find_ab_params(spread, min_dist)` via damped Levenberg-Marquardt.
 *
 * @param {number} [spread=1.0]
 * @param {number} [minDist=0.15]
 * @returns {{ a: number, b: number }}
 */
export function findABParams(spread = 1.0, minDist = 0.15) {
  const spreadNum = Number(spread);
  const clampedSpread = Math.max(
    0.05,
    Number.isFinite(spreadNum) && spreadNum !== 0 ? spreadNum : 1.0
  );
  const minDistNum = Number(minDist);
  const clampedMinDist = Math.max(
    0,
    Math.min(
      Number.isFinite(minDistNum) ? minDistNum : 0.15,
      clampedSpread * 2.5
    )
  );

  const nSamples = 300;
  const xs = new Float64Array(nSamples);
  const ys = new Float64Array(nSamples);
  const maxX = clampedSpread * 3;

  for (let i = 0; i < nSamples; i++) {
    const x = (i / (nSamples - 1)) * maxX;
    xs[i] = x;
    ys[i] = x < clampedMinDist ? 1.0 : Math.exp(-(x - clampedMinDist) / clampedSpread);
  }

  function computeLoss(aVal, bVal) {
    let loss = 0;
    const twoB = 2 * bVal;
    for (let i = 0; i < nSamples; i++) {
      const x = xs[i];
      if (x <= 0) continue;
      const u = Math.pow(x, twoB);
      const f = 1 / (1 + aVal * u);
      const r = ys[i] - f;
      loss += r * r;
    }
    return loss;
  }

  let a = 1.0;
  let b = 1.0;
  let lambda = 1e-3;
  let loss = computeLoss(a, b);

  for (let iter = 0; iter < 80; iter++) {
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    let g0 = 0;
    let g1 = 0;
    const twoB = 2 * b;

    for (let i = 0; i < nSamples; i++) {
      const x = xs[i];
      if (x <= 0) continue;
      const u = Math.pow(x, twoB);
      const denom = 1 + a * u;
      const denomSq = denom * denom;
      const f = 1 / denom;
      const r = ys[i] - f;

      const ja = -u / denomSq;
      const jb = (-2 * a * u * Math.log(x)) / denomSq;

      h00 += ja * ja;
      h01 += ja * jb;
      h11 += jb * jb;
      g0 += ja * r;
      g1 += jb * r;
    }

    let accepted = false;
    for (let trial = 0; trial < 20; trial++) {
      const d00 = h00 + lambda * Math.max(h00, 1e-6);
      const d11 = h11 + lambda * Math.max(h11, 1e-6);
      const det = d00 * d11 - h01 * h01;

      if (Math.abs(det) < 1e-24 || !Number.isFinite(det)) {
        lambda *= 10;
        continue;
      }

      const da = (d11 * g0 - h01 * g1) / det;
      const db = (d00 * g1 - h01 * g0) / det;
      const nextA = Math.max(1e-6, a + da);
      const nextB = Math.max(1e-3, b + db);
      const nextLoss = computeLoss(nextA, nextB);

      if (Number.isFinite(nextLoss) && nextLoss <= loss) {
        const stepSize = Math.hypot(nextA - a, nextB - b);
        a = nextA;
        b = nextB;
        loss = nextLoss;
        lambda = Math.max(1e-12, lambda * 0.3);
        accepted = true;
        if (stepSize < 1e-10) {
          return { a, b };
        }
        break;
      }

      lambda *= 10;
    }

    if (!accepted && lambda > 1e12) {
      break;
    }
  }

  return { a, b };
}

/**
 * Compute full symmetric pairwise distance matrix (`numDocs x numDocs`).
 *
 * @param {ArrayLike<number>} vectors
 * @param {number} numDocs
 * @param {number} dim
 * @param {'cosine' | 'euclidean'} [metric='cosine']
 * @returns {Float32Array}
 */
export function computePairwiseDistances(vectors, numDocs, dim, metric = 'cosine') {
  if (metric !== 'cosine' && metric !== 'euclidean') {
    throw new Error(`Unknown distance metric: ${JSON.stringify(metric)} (expected "cosine" or "euclidean")`);
  }
  if (!Number.isInteger(numDocs) || numDocs < 0) {
    throw new RangeError(`Invalid numDocs: ${numDocs}`);
  }
  if (numDocs === 0) {
    return new Float32Array(0);
  }
  if (!Number.isInteger(dim) || dim <= 0) {
    throw new RangeError(`Invalid vector dimension: ${dim}`);
  }
  if (!vectors || vectors.length < numDocs * dim) {
    throw new Error(
      `Vectors array length (${vectors?.length ?? 0}) is smaller than numDocs * dim (${numDocs * dim})`
    );
  }

  const dists = new Float32Array(numDocs * numDocs);

  if (metric === 'cosine') {
    const norms = new Float64Array(numDocs);
    for (let i = 0; i < numDocs; i++) {
      const off = i * dim;
      let sumSq = 0;
      for (let c = 0; c < dim; c++) {
        const v = vectors[off + c];
        sumSq += v * v;
      }
      norms[i] = Number.isFinite(sumSq) && sumSq > 0 ? Math.sqrt(sumSq) : 0;
    }

    for (let i = 0; i < numDocs; i++) {
      const offI = i * dim;
      const normI = norms[i];
      const rowI = i * numDocs;
      dists[rowI + i] = 0;

      for (let j = i + 1; j < numDocs; j++) {
        const normJ = norms[j];
        let d;
        if (normI === 0 && normJ === 0) {
          d = 0;
        } else if (normI === 0 || normJ === 0) {
          d = 1;
        } else {
          const offJ = j * dim;
          let dot = 0;
          for (let c = 0; c < dim; c++) {
            dot += vectors[offI + c] * vectors[offJ + c];
          }
          const cos = dot / (normI * normJ);
          d = Number.isFinite(cos) ? clamp(1 - cos, 0, 2) : 1;
        }
        dists[rowI + j] = d;
        dists[j * numDocs + i] = d;
      }
    }
    return dists;
  }

  // Euclidean metric
  for (let i = 0; i < numDocs; i++) {
    const offI = i * dim;
    const rowI = i * numDocs;
    dists[rowI + i] = 0;

    for (let j = i + 1; j < numDocs; j++) {
      const offJ = j * dim;
      let sumSqDiff = 0;
      for (let c = 0; c < dim; c++) {
        const diff = vectors[offI + c] - vectors[offJ + c];
        sumSqDiff += diff * diff;
      }
      const d = Number.isFinite(sumSqDiff) && sumSqDiff > 0 ? Math.sqrt(sumSqDiff) : 0;
      dists[rowI + j] = d;
      dists[j * numDocs + i] = d;
    }
  }

  return dists;
}

/**
 * Extract exact k-nearest neighbors from a pairwise distance matrix.
 * Slot 0 is always self `(i, 0)`, followed by `k - 1` nearest distinct nodes
 * ordered ascending by `(dist, index)`.
 *
 * @param {ArrayLike<number>} distMatrix
 * @param {number} numDocs
 * @param {number} nNeighbors
 * @returns {{ knnIndices: Int32Array, knnDists: Float32Array, k: number }}
 */
export function findKNearestNeighbors(distMatrix, numDocs, nNeighbors) {
  if (numDocs <= 0) {
    return {
      knnIndices: new Int32Array(0),
      knnDists: new Float32Array(0),
      k: 0,
    };
  }
  if (!distMatrix || distMatrix.length < numDocs * numDocs) {
    throw new Error(
      `Distance matrix length (${distMatrix?.length ?? 0}) is smaller than numDocs^2 (${numDocs * numDocs})`
    );
  }

  const req = Number.isFinite(Number(nNeighbors)) ? Math.round(Number(nNeighbors)) : 1;
  const k = Math.min(Math.max(1, req), numDocs);

  const knnIndices = new Int32Array(numDocs * k);
  const knnDists = new Float32Array(numDocs * k);

  if (numDocs === 1) {
    knnIndices[0] = 0;
    knnDists[0] = 0;
    return { knnIndices, knnDists, k: 1 };
  }

  const others = new Array(numDocs - 1);

  for (let i = 0; i < numDocs; i++) {
    const rowOff = i * numDocs;
    const outOff = i * k;
    knnIndices[outOff] = i;
    knnDists[outOff] = 0;

    if (k === 1) continue;

    let pos = 0;
    for (let j = 0; j < numDocs; j++) {
      if (j !== i) {
        others[pos++] = j;
      }
    }

    others.sort((a, b) => {
      const da = distMatrix[rowOff + a];
      const db = distMatrix[rowOff + b];
      const fa = Number.isFinite(da) ? da : Infinity;
      const fb = Number.isFinite(db) ? db : Infinity;
      if (fa < fb) return -1;
      if (fa > fb) return 1;
      return a - b;
    });

    for (let m = 1; m < k; m++) {
      const nbr = others[m - 1];
      const d = distMatrix[rowOff + nbr];
      knnIndices[outOff + m] = nbr;
      knnDists[outOff + m] = Number.isFinite(d) ? d : Infinity;
    }
  }

  return { knnIndices, knnDists, k };
}

/**
 * Exact `umap-learn` `smooth_knn_dist` binary search for local metric scales.
 *
 * @param {ArrayLike<number>} knnDists
 * @param {number} numDocs
 * @param {number} k
 * @param {{ localConnectivity?: number, bandwidth?: number, nIter?: number }} [options]
 * @returns {{ sigmas: Float32Array, rhos: Float32Array }}
 */
export function smoothKnnDist(
  knnDists,
  numDocs,
  k,
  { localConnectivity = 1.0, bandwidth = 1.0, nIter = 64 } = {}
) {
  if (numDocs <= 0) {
    return {
      sigmas: new Float32Array(0),
      rhos: new Float32Array(0),
    };
  }

  const sigmas = new Float32Array(numDocs);
  const rhos = new Float32Array(numDocs);

  if (k <= 1) {
    sigmas.fill(1.0);
    rhos.fill(0.0);
    return { sigmas, rhos };
  }

  const target = Math.log2(k) * bandwidth;

  let globalSum = 0;
  let globalCount = 0;
  const totalLen = numDocs * k;
  for (let idx = 0; idx < totalLen; idx++) {
    const d = knnDists[idx];
    if (Number.isFinite(d)) {
      globalSum += d;
      globalCount++;
    }
  }
  const meanDistances = globalCount > 0 ? globalSum / globalCount : 0;

  const nonZeroDists = [];

  for (let i = 0; i < numDocs; i++) {
    const rowOff = i * k;
    let lo = 0.0;
    let hi = Infinity;
    let mid = 1.0;

    nonZeroDists.length = 0;
    let rowFiniteSum = 0;
    let rowFiniteCount = 0;
    for (let j = 0; j < k; j++) {
      const d = knnDists[rowOff + j];
      if (Number.isFinite(d)) {
        rowFiniteSum += d;
        rowFiniteCount++;
        if (d > 0.0) {
          nonZeroDists.push(d);
        }
      }
    }

    let rho = 0.0;
    if (nonZeroDists.length >= localConnectivity) {
      const index = Math.floor(localConnectivity);
      const interpolation = localConnectivity - index;
      if (index > 0) {
        rho = nonZeroDists[index - 1];
        if (interpolation > SMOOTH_K_TOLERANCE && index < nonZeroDists.length) {
          rho += interpolation * (nonZeroDists[index] - nonZeroDists[index - 1]);
        }
      } else if (nonZeroDists.length > 0) {
        rho = interpolation * nonZeroDists[0];
      }
    } else if (nonZeroDists.length > 0) {
      let maxD = nonZeroDists[0];
      for (let m = 1; m < nonZeroDists.length; m++) {
        if (nonZeroDists[m] > maxD) maxD = nonZeroDists[m];
      }
      rho = maxD;
    }

    for (let iter = 0; iter < nIter; iter++) {
      let psum = 0.0;
      for (let j = 1; j < k; j++) {
        const dist = knnDists[rowOff + j];
        if (!Number.isFinite(dist)) continue;
        const d = dist - rho;
        if (d > 0.0) {
          psum += Math.exp(-(d / mid));
        } else {
          psum += 1.0;
        }
      }

      if (Math.abs(psum - target) < SMOOTH_K_TOLERANCE) {
        break;
      }

      if (psum > target) {
        hi = mid;
        mid = 0.5 * (lo + hi);
      } else {
        lo = mid;
        if (!Number.isFinite(hi)) {
          mid *= 2.0;
        } else {
          mid = 0.5 * (lo + hi);
        }
      }
    }

    const refMean =
      rho > 0.0
        ? rowFiniteCount > 0
          ? rowFiniteSum / rowFiniteCount
          : meanDistances
        : meanDistances;
    const minSigma = Math.max(1e-6, MIN_K_DIST_SCALE * refMean);
    if (mid < minSigma) {
      mid = minSigma;
    }

    rhos[i] = rho;
    sigmas[i] = mid;
  }

  return { sigmas, rhos };
}

/**
 * Construct symmetrized fuzzy simplicial set edge list `(head, tail, weights)`.
 * Emits both `(i, j)` and `(j, i)` for every unordered pair with positive weight.
 *
 * @param {ArrayLike<number>} knnIndices
 * @param {ArrayLike<number>} knnDists
 * @param {number} numDocs
 * @param {number} k
 * @param {ArrayLike<number>} sigmas
 * @param {ArrayLike<number>} rhos
 * @param {number} [setOpMixRatio=1.0]
 * @returns {{ head: Int32Array, tail: Int32Array, weights: Float32Array, numEdges: number }}
 */
export function buildFuzzySimplicialSet(
  knnIndices,
  knnDists,
  numDocs,
  k,
  sigmas,
  rhos,
  setOpMixRatio = 1.0
) {
  if (numDocs <= 1 || k <= 1) {
    return {
      head: new Int32Array(0),
      tail: new Int32Array(0),
      weights: new Float32Array(0),
      numEdges: 0,
    };
  }

  const mix = clamp(Number.isFinite(Number(setOpMixRatio)) ? Number(setOpMixRatio) : 1.0, 0, 1);

  // Store unordered pairs {u < v} indexed by u * numDocs + v
  const pairIndexMap = new Map();
  const pairU = [];
  const pairV = [];
  const pairWuv = [];
  const pairWvu = [];

  for (let i = 0; i < numDocs; i++) {
    const rowOff = i * k;
    const rhoI = rhos[i];
    const sigmaI = sigmas[i];

    for (let j = 1; j < k; j++) {
      const idx = knnIndices[rowOff + j];
      if (idx === i || idx < 0 || idx >= numDocs) continue;

      const d = knnDists[rowOff + j];
      if (!Number.isFinite(d)) continue;

      let w;
      if (d - rhoI <= 0 || sigmaI <= 0) {
        w = 1.0;
      } else {
        w = Math.exp(-(d - rhoI) / sigmaI);
      }
      if (!(w > 0)) continue;

      const u = i < idx ? i : idx;
      const v = i < idx ? idx : i;
      const key = u * numDocs + v;

      let pIdx = pairIndexMap.get(key);
      if (pIdx === undefined) {
        pIdx = pairU.length;
        pairIndexMap.set(key, pIdx);
        pairU.push(u);
        pairV.push(v);
        pairWuv.push(0);
        pairWvu.push(0);
      }

      if (i < idx) {
        if (w > pairWuv[pIdx]) pairWuv[pIdx] = w;
      } else {
        if (w > pairWvu[pIdx]) pairWvu[pIdx] = w;
      }
    }
  }

  const directedHead = [];
  const directedTail = [];
  const directedWeights = [];

  for (let p = 0; p < pairU.length; p++) {
    const wIJ = pairWuv[p];
    const wJI = pairWvu[p];
    const prod = wIJ * wJI;
    const union = wIJ + wJI - prod;
    const symW = mix * union + (1 - mix) * prod;

    if (symW > 0) {
      const u = pairU[p];
      const v = pairV[p];
      directedHead.push(u, v);
      directedTail.push(v, u);
      directedWeights.push(symW, symW);
    }
  }

  const numEdges = directedHead.length;
  if (numEdges === 0) {
    return {
      head: new Int32Array(0),
      tail: new Int32Array(0),
      weights: new Float32Array(0),
      numEdges: 0,
    };
  }

  // Canonical sort by (head, tail)
  const order = new Int32Array(numEdges);
  for (let e = 0; e < numEdges; e++) order[e] = e;
  order.sort((ea, eb) => {
    const ha = directedHead[ea];
    const hb = directedHead[eb];
    if (ha !== hb) return ha - hb;
    return directedTail[ea] - directedTail[eb];
  });

  const head = new Int32Array(numEdges);
  const tail = new Int32Array(numEdges);
  const weights = new Float32Array(numEdges);

  for (let i = 0; i < numEdges; i++) {
    const src = order[i];
    head[i] = directedHead[src];
    tail[i] = directedTail[src];
    weights[i] = directedWeights[src];
  }

  return { head, tail, weights, numEdges };
}

function dotProduct64(a, b, len) {
  let s = 0;
  for (let i = 0; i < len; i++) {
    s += a[i] * b[i];
  }
  return s;
}

function normalizeVector64(vec, len) {
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    sumSq += vec[i] * vec[i];
  }
  if (!(sumSq > 0) || !Number.isFinite(sumSq)) return 0;
  const norm = Math.sqrt(sumSq);
  const inv = 1 / norm;
  for (let i = 0; i < len; i++) {
    vec[i] *= inv;
  }
  return norm;
}

function orthogonalizeAgainst(vec, basisList, len) {
  // Double Gram-Schmidt pass for numerical orthogonality
  for (let pass = 0; pass < 2; pass++) {
    for (let b = 0; b < basisList.length; b++) {
      const basisVec = basisList[b];
      const proj = dotProduct64(vec, basisVec, len);
      if (proj !== 0) {
        for (let i = 0; i < len; i++) {
          vec[i] -= proj * basisVec[i];
        }
      }
    }
  }
}

/**
 * Spectral initialization over normalized graph Laplacian via deflated power
 * iteration on the shifted operator `S = 0.5 * (I + D^{-1/2} W D^{-1/2})`.
 * Returns `null` if the graph is disconnected or too small (`numDocs <= nComponents + 1`).
 *
 * @param {ArrayLike<number>} head
 * @param {ArrayLike<number>} tail
 * @param {ArrayLike<number>} weights
 * @param {number} numDocs
 * @param {number} nComponents
 * @param {{ nextFloat: () => number }} rng
 * @returns {Float32Array | null}
 */
export function spectralInit(head, tail, weights, numDocs, nComponents, rng) {
  if (numDocs <= 0 || nComponents <= 0 || numDocs <= nComponents + 1) {
    return null;
  }
  const numEdges = weights?.length ?? 0;
  if (numEdges === 0) {
    return null;
  }

  // Build CSR outgoing adjacency and undirected connectivity lists
  const degrees = new Float64Array(numDocs);
  const counts = new Int32Array(numDocs);
  const undirCounts = new Int32Array(numDocs);

  for (let e = 0; e < numEdges; e++) {
    const w = weights[e];
    if (!(w > 0) || !Number.isFinite(w)) continue;
    const u = head[e];
    const v = tail[e];
    if (u < 0 || u >= numDocs || v < 0 || v >= numDocs || u === v) continue;
    degrees[u] += w;
    counts[u]++;
    undirCounts[u]++;
    undirCounts[v]++;
  }

  for (let i = 0; i < numDocs; i++) {
    if (!(degrees[i] > 0)) {
      return null;
    }
  }

  const undirPtr = new Int32Array(numDocs + 1);
  for (let i = 0; i < numDocs; i++) {
    undirPtr[i + 1] = undirPtr[i] + undirCounts[i];
  }
  const undirAdj = new Int32Array(undirPtr[numDocs]);
  const undirCursor = undirPtr.slice();

  const rowPtr = new Int32Array(numDocs + 1);
  for (let i = 0; i < numDocs; i++) {
    rowPtr[i + 1] = rowPtr[i] + counts[i];
  }
  const colIdx = new Int32Array(rowPtr[numDocs]);
  const colWeight = new Float64Array(rowPtr[numDocs]);
  const rowCursor = rowPtr.slice();

  for (let e = 0; e < numEdges; e++) {
    const w = weights[e];
    if (!(w > 0) || !Number.isFinite(w)) continue;
    const u = head[e];
    const v = tail[e];
    if (u < 0 || u >= numDocs || v < 0 || v >= numDocs || u === v) continue;

    const p = rowCursor[u]++;
    colIdx[p] = v;
    colWeight[p] = w;

    undirAdj[undirCursor[u]++] = v;
    undirAdj[undirCursor[v]++] = u;
  }

  // BFS connectivity check from vertex 0
  const visited = new Uint8Array(numDocs);
  const queue = new Int32Array(numDocs);
  let qHead = 0;
  let qTail = 0;
  visited[0] = 1;
  queue[qTail++] = 0;

  while (qHead < qTail) {
    const curr = queue[qHead++];
    const start = undirPtr[curr];
    const end = undirPtr[curr + 1];
    for (let p = start; p < end; p++) {
      const nxt = undirAdj[p];
      if (!visited[nxt]) {
        visited[nxt] = 1;
        queue[qTail++] = nxt;
      }
    }
  }

  if (qTail < numDocs) {
    return null;
  }

  const invSqrtDeg = new Float64Array(numDocs);
  const v0 = new Float64Array(numDocs);
  for (let i = 0; i < numDocs; i++) {
    const s = Math.sqrt(degrees[i]);
    invSqrtDeg[i] = 1 / s;
    v0[i] = s;
  }
  normalizeVector64(v0, numDocs);

  const basisToDeflate = [v0];
  const eigenvectors = [];
  const v = new Float64Array(numDocs);
  const wVec = new Float64Array(numDocs);

  for (let comp = 0; comp < nComponents; comp++) {
    let seeded = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      for (let i = 0; i < numDocs; i++) {
        v[i] = rng.nextFloat() - 0.5;
      }
      orthogonalizeAgainst(v, basisToDeflate, numDocs);
      if (normalizeVector64(v, numDocs) > 1e-10) {
        seeded = true;
        break;
      }
    }
    if (!seeded) {
      return null;
    }

    for (let iter = 0; iter < 80; iter++) {
      for (let i = 0; i < numDocs; i++) {
        const start = rowPtr[i];
        const end = rowPtr[i + 1];
        let mx = 0;
        for (let p = start; p < end; p++) {
          const j = colIdx[p];
          mx += colWeight[p] * invSqrtDeg[j] * v[j];
        }
        mx *= invSqrtDeg[i];
        wVec[i] = 0.5 * (v[i] + mx);
      }

      orthogonalizeAgainst(wVec, basisToDeflate, numDocs);
      const norm = normalizeVector64(wVec, numDocs);
      if (norm < 1e-12) {
        return null;
      }

      let diffSq = 0;
      for (let i = 0; i < numDocs; i++) {
        const d = wVec[i] - v[i];
        diffSq += d * d;
        v[i] = wVec[i];
      }
      if (diffSq < 1e-18) {
        break;
      }
    }

    const eig = new Float64Array(v);
    basisToDeflate.push(eig);
    eigenvectors.push(eig);
  }

  const out = new Float32Array(numDocs * nComponents);
  const means = new Float64Array(nComponents);

  for (let comp = 0; comp < nComponents; comp++) {
    const eig = eigenvectors[comp];
    let sum = 0;
    for (let i = 0; i < numDocs; i++) {
      const val = eig[i] * invSqrtDeg[i];
      out[i * nComponents + comp] = val;
      sum += val;
    }
    means[comp] = sum / numDocs;
  }

  let maxAbs = 0;
  for (let i = 0; i < numDocs; i++) {
    const base = i * nComponents;
    for (let comp = 0; comp < nComponents; comp++) {
      const centered = out[base + comp] - means[comp];
      out[base + comp] = centered;
      const absVal = Math.abs(centered);
      if (absVal > maxAbs) maxAbs = absVal;
    }
  }

  if (!(maxAbs > 1e-12)) {
    return null;
  }

  const scale = 10.0 / maxAbs;
  for (let idx = 0; idx < out.length; idx++) {
    out[idx] = out[idx] * scale + (rng.nextFloat() - 0.5) * 2e-4;
  }

  return out;
}

/**
 * PCA initialization via centered matrix deflated power iteration on `X_c^T (X_c v)`.
 * Returns `null` if variance is effectively zero.
 *
 * @param {ArrayLike<number>} vectors
 * @param {number} numDocs
 * @param {number} dim
 * @param {number} nComponents
 * @param {{ nextFloat: () => number }} rng
 * @returns {Float32Array | null}
 */
export function pcaInit(vectors, numDocs, dim, nComponents, rng) {
  if (numDocs <= 0) {
    return new Float32Array(0);
  }
  if (dim <= 0 || nComponents <= 0 || !vectors || vectors.length < numDocs * dim) {
    return null;
  }
  if (numDocs === 1) {
    return null;
  }

  const colMeans = new Float64Array(dim);
  for (let i = 0; i < numDocs; i++) {
    const off = i * dim;
    for (let d = 0; d < dim; d++) {
      colMeans[d] += vectors[off + d];
    }
  }
  for (let d = 0; d < dim; d++) {
    colMeans[d] /= numDocs;
  }

  const xc = new Float64Array(numDocs * dim);
  let totalEnergy = 0;
  for (let i = 0; i < numDocs; i++) {
    const off = i * dim;
    for (let d = 0; d < dim; d++) {
      const val = vectors[off + d] - colMeans[d];
      xc[off + d] = val;
      totalEnergy += val * val;
    }
  }

  if (!(totalEnergy > 1e-12) || !Number.isFinite(totalEnergy)) {
    return null;
  }

  const maxRank = Math.min(nComponents, dim, numDocs);
  const pcs = [];
  const v = new Float64Array(dim);
  const w = new Float64Array(dim);
  const proj = new Float64Array(numDocs);

  for (let comp = 0; comp < maxRank; comp++) {
    let seeded = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      for (let d = 0; d < dim; d++) {
        v[d] = rng.nextFloat() - 0.5;
      }
      orthogonalizeAgainst(v, pcs, dim);
      if (normalizeVector64(v, dim) > 1e-10) {
        seeded = true;
        break;
      }
    }
    if (!seeded) break;

    let valid = true;
    for (let iter = 0; iter < 40; iter++) {
      // proj = X_c * v
      for (let i = 0; i < numDocs; i++) {
        const off = i * dim;
        let s = 0;
        for (let d = 0; d < dim; d++) {
          s += xc[off + d] * v[d];
        }
        proj[i] = s;
      }

      // w = X_c^T * proj
      w.fill(0);
      for (let i = 0; i < numDocs; i++) {
        const p = proj[i];
        if (p === 0) continue;
        const off = i * dim;
        for (let d = 0; d < dim; d++) {
          w[d] += xc[off + d] * p;
        }
      }

      orthogonalizeAgainst(w, pcs, dim);
      const norm = normalizeVector64(w, dim);
      if (norm < 1e-12) {
        valid = false;
        break;
      }

      let diffSq = 0;
      for (let d = 0; d < dim; d++) {
        const diff = w[d] - v[d];
        diffSq += diff * diff;
        v[d] = w[d];
      }
      if (diffSq < 1e-16) {
        break;
      }
    }

    if (!valid) break;
    pcs.push(new Float64Array(v));
  }

  if (pcs.length === 0) {
    return null;
  }

  const out = new Float32Array(numDocs * nComponents);
  const compMeans = new Float64Array(nComponents);

  for (let comp = 0; comp < pcs.length; comp++) {
    const pc = pcs[comp];
    let sum = 0;
    for (let i = 0; i < numDocs; i++) {
      const off = i * dim;
      let val = 0;
      for (let d = 0; d < dim; d++) {
        val += xc[off + d] * pc[d];
      }
      out[i * nComponents + comp] = val;
      sum += val;
    }
    compMeans[comp] = sum / numDocs;
  }

  let maxAbs = 0;
  for (let i = 0; i < numDocs; i++) {
    const base = i * nComponents;
    for (let comp = 0; comp < nComponents; comp++) {
      const centered = out[base + comp] - compMeans[comp];
      out[base + comp] = centered;
      const absVal = Math.abs(centered);
      if (absVal > maxAbs) maxAbs = absVal;
    }
  }

  if (!(maxAbs > 1e-10)) {
    return null;
  }

  const scale = 10.0 / maxAbs;
  for (let idx = 0; idx < out.length; idx++) {
    out[idx] = out[idx] * scale + (rng.nextFloat() - 0.5) * 2e-4;
  }

  return out;
}

/**
 * Uniform random initialization in `[-10, 10]`.
 *
 * @param {number} numDocs
 * @param {number} nComponents
 * @param {{ nextFloat: () => number }} rng
 * @returns {Float32Array}
 */
export function randomInit(numDocs, nComponents, rng) {
  if (numDocs <= 0 || nComponents <= 0) {
    return new Float32Array(0);
  }
  const out = new Float32Array(numDocs * nComponents);
  for (let i = 0; i < out.length; i++) {
    out[i] = (rng.nextFloat() * 2 - 1) * 10.0;
  }
  return out;
}

/**
 * Center each component to zero mean, normalize global max absolute extent to
 * `targetScale`, sanitize non-finite values to `0`, and return `Float32Array(numDocs * 3)`.
 *
 * @param {ArrayLike<number>} embedding
 * @param {number} numDocs
 * @param {number} nComponents
 * @param {number} [targetScale=9.5]
 * @returns {Float32Array}
 */
export function normalizeCoords3D(embedding, numDocs, nComponents, targetScale = 9.5) {
  if (numDocs <= 0) {
    return new Float32Array(0);
  }

  const out = new Float32Array(numDocs * 3);
  if (!embedding || nComponents <= 0) {
    return out;
  }

  const means = new Float64Array(nComponents);
  const counts = new Int32Array(nComponents);

  for (let i = 0; i < numDocs; i++) {
    const base = i * nComponents;
    for (let d = 0; d < nComponents; d++) {
      const val = embedding[base + d];
      if (Number.isFinite(val)) {
        means[d] += val;
        counts[d]++;
      }
    }
  }

  for (let d = 0; d < nComponents; d++) {
    means[d] = counts[d] > 0 ? means[d] / counts[d] : 0;
  }

  let maxAbs = 0;
  for (let i = 0; i < numDocs; i++) {
    const base = i * nComponents;
    for (let d = 0; d < nComponents; d++) {
      const val = embedding[base + d];
      if (Number.isFinite(val)) {
        const absVal = Math.abs(val - means[d]);
        if (absVal > maxAbs) maxAbs = absVal;
      }
    }
  }

  const scale = maxAbs > 1e-8 ? targetScale / maxAbs : 1.0;
  const copyDims = Math.min(3, nComponents);

  for (let i = 0; i < numDocs; i++) {
    const srcBase = i * nComponents;
    const dstBase = i * 3;
    for (let d = 0; d < copyDims; d++) {
      const val = embedding[srcBase + d];
      out[dstBase + d] = Number.isFinite(val) ? (val - means[d]) * scale : 0;
    }
  }

  return out;
}

/**
 * Stateful UMAP manifold projector supporting both incremental `step()` updates
 * and single-shot `fit()` execution.
 */
export class UMAP {
  /**
   * @param {{
   *   nComponents?: number,
   *   nNeighbors?: number,
   *   minDist?: number,
   *   spread?: number,
   *   metric?: 'cosine' | 'euclidean',
   *   nEpochs?: number | null,
   *   learningRate?: number,
   *   negativeSampleRate?: number,
   *   repulsionStrength?: number,
   *   localConnectivity?: number,
   *   setOpMixRatio?: number,
   *   seed?: number,
   *   init?: 'spectral' | 'pca' | 'random',
   *   targetScale?: number,
   * }} [options]
   */
  constructor(options = {}) {
    const cfg = { ...DEFAULT_OPTIONS, ...(options || {}) };

    this.nComponents = Math.max(1, Math.round(Number(cfg.nComponents) || 3));
    this.nNeighbors = Math.max(1, Math.round(Number(cfg.nNeighbors) || 10));
    this.minDist = Number.isFinite(Number(cfg.minDist)) ? Number(cfg.minDist) : 0.15;
    this.spread = Number.isFinite(Number(cfg.spread)) ? Number(cfg.spread) : 1.0;
    this.metric = cfg.metric || 'cosine';
    this.nEpochs = cfg.nEpochs !== null && cfg.nEpochs !== undefined
      ? Math.max(0, Math.round(Number(cfg.nEpochs)))
      : null;
    this.learningRate = Number.isFinite(Number(cfg.learningRate)) ? Number(cfg.learningRate) : 1.0;
    this.negativeSampleRate = Number.isFinite(Number(cfg.negativeSampleRate))
      ? Number(cfg.negativeSampleRate)
      : 5;
    this.repulsionStrength = Number.isFinite(Number(cfg.repulsionStrength))
      ? Number(cfg.repulsionStrength)
      : 1.0;
    this.localConnectivity = Number.isFinite(Number(cfg.localConnectivity))
      ? Number(cfg.localConnectivity)
      : 1.0;
    this.setOpMixRatio = Number.isFinite(Number(cfg.setOpMixRatio))
      ? Number(cfg.setOpMixRatio)
      : 1.0;
    this.seed = cfg.seed ?? 42;
    this.init = cfg.init || 'spectral';
    this.targetScale = Number.isFinite(Number(cfg.targetScale)) ? Number(cfg.targetScale) : 9.5;

    this.initialized = false;
    this.numDocs = 0;
    this.dim = 0;
    this.totalEpochs = 0;
    this.currentEpoch = 0;
    this.numEdges = 0;
    this.nNeighborsEffective = 0;
    this.initMethod = 'empty';
    this.a = 1.0;
    this.b = 1.0;
    this.initMs = 0;
    this.optimizeMs = 0;

    this.rng = createPrng(this.seed);
    this.embedding = new Float32Array(0);
    this.head = new Int32Array(0);
    this.tail = new Int32Array(0);
    this.epochsPerSample = new Float64Array(0);
    this.epochsPerNegativeSample = new Float64Array(0);
    this.epochOfNextSample = new Float64Array(0);
    this.epochOfNextNegativeSample = new Float64Array(0);
  }

  /**
   * Build k-NN graph, fuzzy simplicial set, curve parameters, and initial layout.
   *
   * @param {ArrayLike<number>} vectors
   * @param {number} numDocs
   * @param {number} dim
   */
  initializeFit(vectors, numDocs, dim) {
    const t0 = performance.now();
    this.rng = createPrng(this.seed);
    this.numDocs = numDocs;
    this.dim = dim;
    this.currentEpoch = 0;
    this.optimizeMs = 0;

    const { a, b } = findABParams(this.spread, this.minDist);
    this.a = a;
    this.b = b;

    if (!Number.isInteger(numDocs) || numDocs < 0) {
      throw new RangeError(`Invalid numDocs: ${numDocs}`);
    }

    if (numDocs === 0) {
      this.embedding = new Float32Array(0);
      this.totalEpochs = 0;
      this.numEdges = 0;
      this.nNeighborsEffective = 0;
      this.initMethod = 'empty';
      this.head = new Int32Array(0);
      this.tail = new Int32Array(0);
      this.epochsPerSample = new Float64Array(0);
      this.epochsPerNegativeSample = new Float64Array(0);
      this.epochOfNextSample = new Float64Array(0);
      this.epochOfNextNegativeSample = new Float64Array(0);
      this.initialized = true;
      this.initMs = performance.now() - t0;
      return {
        numDocs: 0,
        dim,
        nComponents: this.nComponents,
        totalEpochs: 0,
        numEdges: 0,
        nNeighbors: 0,
        initMethod: 'empty',
        a,
        b,
        initMs: this.initMs,
      };
    }

    if (numDocs === 1) {
      this.embedding = new Float32Array(this.nComponents);
      this.totalEpochs = 0;
      this.numEdges = 0;
      this.nNeighborsEffective = 1;
      this.initMethod = 'single';
      this.head = new Int32Array(0);
      this.tail = new Int32Array(0);
      this.epochsPerSample = new Float64Array(0);
      this.epochsPerNegativeSample = new Float64Array(0);
      this.epochOfNextSample = new Float64Array(0);
      this.epochOfNextNegativeSample = new Float64Array(0);
      this.initialized = true;
      this.initMs = performance.now() - t0;
      return {
        numDocs: 1,
        dim,
        nComponents: this.nComponents,
        totalEpochs: 0,
        numEdges: 0,
        nNeighbors: 1,
        initMethod: 'single',
        a,
        b,
        initMs: this.initMs,
      };
    }

    if (numDocs === 2) {
      const emb = new Float32Array(2 * this.nComponents);
      emb[0] = -5.0;
      emb[this.nComponents] = 5.0;
      this.embedding = emb;
      this.totalEpochs = 0;
      this.numEdges = 0;
      this.nNeighborsEffective = 2;
      this.initMethod = 'pair';
      this.head = new Int32Array(0);
      this.tail = new Int32Array(0);
      this.epochsPerSample = new Float64Array(0);
      this.epochsPerNegativeSample = new Float64Array(0);
      this.epochOfNextSample = new Float64Array(0);
      this.epochOfNextNegativeSample = new Float64Array(0);
      this.initialized = true;
      this.initMs = performance.now() - t0;
      return {
        numDocs: 2,
        dim,
        nComponents: this.nComponents,
        totalEpochs: 0,
        numEdges: 0,
        nNeighbors: 2,
        initMethod: 'pair',
        a,
        b,
        initMs: this.initMs,
      };
    }

    const effectiveNeighbors = Math.min(Math.max(2, Math.round(this.nNeighbors)), numDocs);
    this.nNeighborsEffective = effectiveNeighbors;

    const totalEpochs =
      this.nEpochs !== null
        ? this.nEpochs
        : numDocs <= 200
          ? 300
          : numDocs <= 2000
            ? 250
            : 200;
    this.totalEpochs = totalEpochs;

    const distMatrix = computePairwiseDistances(vectors, numDocs, dim, this.metric);
    const { knnIndices, knnDists, k } = findKNearestNeighbors(
      distMatrix,
      numDocs,
      effectiveNeighbors
    );
    const { sigmas, rhos } = smoothKnnDist(knnDists, numDocs, k, {
      localConnectivity: this.localConnectivity,
    });
    const graph = buildFuzzySimplicialSet(
      knnIndices,
      knnDists,
      numDocs,
      k,
      sigmas,
      rhos,
      this.setOpMixRatio
    );

    let maxWeight = 0;
    for (let e = 0; e < graph.numEdges; e++) {
      if (graph.weights[e] > maxWeight) maxWeight = graph.weights[e];
    }

    const minWeight = maxWeight > 0 ? maxWeight / Math.max(1, totalEpochs) : 0;
    let keptCount = 0;
    if (maxWeight > 0) {
      for (let e = 0; e < graph.numEdges; e++) {
        if (graph.weights[e] >= minWeight) {
          keptCount++;
        }
      }
    }

    const head = new Int32Array(keptCount);
    const tail = new Int32Array(keptCount);
    const epochsPerSample = new Float64Array(keptCount);
    const epochsPerNegativeSample = new Float64Array(keptCount);
    const epochOfNextSample = new Float64Array(keptCount);
    const epochOfNextNegativeSample = new Float64Array(keptCount);

    const negRate = Math.max(1e-6, this.negativeSampleRate);
    let writeIdx = 0;
    for (let e = 0; e < graph.numEdges; e++) {
      const w = graph.weights[e];
      if (!(w >= minWeight) || !(w > 0)) continue;
      head[writeIdx] = graph.head[e];
      tail[writeIdx] = graph.tail[e];
      const eps = maxWeight / w;
      const epns = eps / negRate;
      epochsPerSample[writeIdx] = eps;
      epochsPerNegativeSample[writeIdx] = epns;
      epochOfNextSample[writeIdx] = eps;
      epochOfNextNegativeSample[writeIdx] = epns;
      writeIdx++;
    }

    this.head = head;
    this.tail = tail;
    this.numEdges = keptCount;
    this.epochsPerSample = epochsPerSample;
    this.epochsPerNegativeSample = epochsPerNegativeSample;
    this.epochOfNextSample = epochOfNextSample;
    this.epochOfNextNegativeSample = epochOfNextNegativeSample;

    // Embedding initialization: spectral -> pca -> random
    let embedding = null;
    let initMethod = 'random';

    if (this.init === 'spectral') {
      embedding = spectralInit(
        graph.head,
        graph.tail,
        graph.weights,
        numDocs,
        this.nComponents,
        this.rng
      );
      if (embedding) {
        initMethod = 'spectral';
      }
    }

    if (!embedding && (this.init === 'spectral' || this.init === 'pca')) {
      embedding = pcaInit(vectors, numDocs, dim, this.nComponents, this.rng);
      if (embedding) {
        initMethod = 'pca';
      }
    }

    if (!embedding) {
      embedding = randomInit(numDocs, this.nComponents, this.rng);
      initMethod = 'random';
    }

    this.embedding = embedding;
    this.initMethod = initMethod;
    this.initialized = true;
    this.initMs = performance.now() - t0;

    return {
      numDocs,
      dim,
      nComponents: this.nComponents,
      totalEpochs,
      numEdges: keptCount,
      nNeighbors: effectiveNeighbors,
      initMethod,
      a,
      b,
      initMs: this.initMs,
    };
  }

  /**
   * Advance SGD optimization by `epochs` steps.
   *
   * @param {number} [epochs=1]
   * @returns {{ epoch: number, totalEpochs: number, done: boolean }}
   */
  step(epochs = 1) {
    if (!this.initialized) {
      throw new Error('UMAP must be initialized with initializeFit() before calling step()');
    }

    const t0 = performance.now();
    const count = Math.max(0, Math.floor(Number(epochs) || 0));
    const targetEpoch = Math.min(this.totalEpochs, this.currentEpoch + count);

    const numDocs = this.numDocs;
    const nComp = this.nComponents;
    const numEdges = this.numEdges;
    const emb = this.embedding;
    const head = this.head;
    const tail = this.tail;
    const epochsPerSample = this.epochsPerSample;
    const epochsPerNegativeSample = this.epochsPerNegativeSample;
    const epochOfNextSample = this.epochOfNextSample;
    const epochOfNextNegativeSample = this.epochOfNextNegativeSample;
    const a = this.a;
    const b = this.b;
    const gamma = this.repulsionStrength;
    const totalEpochs = Math.max(1, this.totalEpochs);
    const lr = this.learningRate;
    const rng = this.rng;

    for (let n = this.currentEpoch; n < targetEpoch; n++) {
      const alpha = lr * (1 - n / totalEpochs);
      if (!(alpha > 0)) continue;

      for (let e = 0; e < numEdges; e++) {
        if (epochOfNextSample[e] > n) continue;

        const j = head[e];
        const k = tail[e];
        const offJ = j * nComp;
        const offK = k * nComp;

        let distSq = 0;
        for (let d = 0; d < nComp; d++) {
          const diff = emb[offJ + d] - emb[offK + d];
          distSq += diff * diff;
        }

        let gradCoeff = 0;
        if (distSq > 1e-12) {
          const powB = Math.pow(distSq, b);
          gradCoeff = (-2 * a * b * (powB / distSq)) / (a * powB + 1);
        }

        for (let d = 0; d < nComp; d++) {
          const rawGrad = gradCoeff * (emb[offJ + d] - emb[offK + d]);
          const grad = clamp(rawGrad, -4, 4);
          const delta = grad * alpha;
          emb[offJ + d] += delta;
          emb[offK + d] -= delta;
        }

        epochOfNextSample[e] += epochsPerSample[e];

        const nNeg = Math.max(
          0,
          Math.floor((n - epochOfNextNegativeSample[e]) / epochsPerNegativeSample[e])
        );

        for (let p = 0; p < nNeg; p++) {
          const negIdx = rng.nextInt(numDocs);
          if (negIdx === j) continue;
          const offNeg = negIdx * nComp;

          let negDistSq = 0;
          for (let d = 0; d < nComp; d++) {
            const diff = emb[offJ + d] - emb[offNeg + d];
            negDistSq += diff * diff;
          }

          let negGradCoeff = 0;
          if (negDistSq > 1e-12) {
            const powB = Math.pow(negDistSq, b);
            negGradCoeff = (2 * gamma * b) / ((0.001 + negDistSq) * (a * powB + 1));
          }

          if (negGradCoeff > 0) {
            for (let d = 0; d < nComp; d++) {
              const rawGrad = negGradCoeff * (emb[offJ + d] - emb[offNeg + d]);
              const grad = clamp(rawGrad, -4, 4);
              emb[offJ + d] += grad * alpha;
            }
          }
        }

        epochOfNextNegativeSample[e] += nNeg * epochsPerNegativeSample[e];
      }
    }

    this.currentEpoch = targetEpoch;
    this.optimizeMs += performance.now() - t0;

    return {
      epoch: this.currentEpoch,
      totalEpochs: this.totalEpochs,
      done: this.currentEpoch >= this.totalEpochs,
    };
  }

  /**
   * Return a copy of the raw unnormalized embedding `Float32Array(numDocs * nComponents)`.
   *
   * @returns {Float32Array}
   */
  getEmbedding() {
    return new Float32Array(this.embedding);
  }

  /**
   * Return centered, scaled 3D coordinates `Float32Array(numDocs * 3)`.
   *
   * @param {number} [scale=this.targetScale]
   * @returns {Float32Array}
   */
  getNormalizedCoords3D(scale = this.targetScale) {
    return normalizeCoords3D(this.embedding, this.numDocs, this.nComponents, scale);
  }

  /**
   * Run full UMAP initialization and optimization.
   *
   * @param {ArrayLike<number>} vectors
   * @param {number} numDocs
   * @param {number} dim
   * @param {{ onEpoch?: ((status: { epoch: number, totalEpochs: number, done: boolean }) => void) }} [hooks]
   */
  fit(vectors, numDocs, dim, { onEpoch } = {}) {
    const t0 = performance.now();
    const meta = this.initializeFit(vectors, numDocs, dim);
    const tOpt0 = performance.now();

    if (this.totalEpochs > 0) {
      if (typeof onEpoch === 'function') {
        for (let e = 0; e < this.totalEpochs; e++) {
          const status = this.step(1);
          onEpoch(status);
        }
      } else {
        this.step(this.totalEpochs);
      }
    }

    const optimizeMs = performance.now() - tOpt0;
    const totalMs = performance.now() - t0;

    return {
      coords3d: this.getNormalizedCoords3D(this.targetScale),
      embedding: this.getEmbedding(),
      numDocs: meta.numDocs,
      nComponents: meta.nComponents,
      totalEpochs: meta.totalEpochs,
      numEdges: meta.numEdges,
      nNeighbors: meta.nNeighbors,
      initMethod: meta.initMethod,
      a: meta.a,
      b: meta.b,
      initMs: meta.initMs,
      optimizeMs,
      totalMs,
    };
  }
}

/**
 * Convenience wrapper for single-shot UMAP projection.
 *
 * @param {ArrayLike<number>} vectors
 * @param {number} numDocs
 * @param {number} dim
 * @param {Record<string, any>} [options]
 */
export function fitUMAP(vectors, numDocs, dim, options = {}) {
  const { onEpoch, ...umapOptions } = options || {};
  const umap = new UMAP(umapOptions);
  return umap.fit(vectors, numDocs, dim, { onEpoch });
}
