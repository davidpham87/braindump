/**
 * Zero-dependency browser + Node ES module for BDVB v1 binary vector blobs,
 * brute-force semantic vector search, instant lexical-centroid hybrid search,
 * and optional lazy-loaded EmbeddingGemma 2 browser inference via Transformers.js.
 */

const BDVB_MAGIC_0 = 0x42; // 'B'
const BDVB_MAGIC_1 = 0x44; // 'D'
const BDVB_MAGIC_2 = 0x56; // 'V'
const BDVB_MAGIC_3 = 0x42; // 'B'

const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

const BDVB_VERSION = 1;
const BDVB_HEADER_BYTES = 20;

const FLAG_SEARCH_VECTORS = 1;
const FLAG_CLUSTERING_VECTORS = 2;

const DTYPE_FLOAT32 = 0;
const DTYPE_FLOAT16 = 1;
const DTYPE_INT8 = 2;

const DTYPE_NAMES = Object.freeze({
  [DTYPE_FLOAT32]: 'float32',
  [DTYPE_FLOAT16]: 'float16',
  [DTYPE_INT8]: 'int8',
});

const TRANSFORMERS_CDN_URL =
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

const textDecoder = new TextDecoder('utf-8', { fatal: true });

function toUint8View(input) {
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Expected an ArrayBuffer or ArrayBufferView');
}

function toExactArrayBuffer(input) {
  if (input instanceof ArrayBuffer) {
    return input;
  }
  const view = toUint8View(input);
  return view.slice().buffer;
}

function normalizeRowInPlace(arr, offset, dim) {
  let sumSq = 0;
  for (let j = 0; j < dim; j++) {
    const v = arr[offset + j];
    sumSq += v * v;
  }
  if (sumSq > 0 && Number.isFinite(sumSq)) {
    const invNorm = 1 / Math.sqrt(sumSq);
    for (let j = 0; j < dim; j++) {
      arr[offset + j] *= invNorm;
    }
  }
}

/**
 * Exact IEEE-754 binary16 decoder (normal, subnormal, signed zero, Inf, NaN).
 *
 * @param {number} u16 - 16-bit unsigned integer representation.
 * @returns {number}
 */
export function decodeFloat16(u16) {
  const bits = u16 & 0xffff;
  const signBit = bits & 0x8000;
  const exp = (bits >>> 10) & 0x1f;
  const frac = bits & 0x03ff;

  if (exp === 0) {
    if (frac === 0) {
      return signBit ? -0 : 0;
    }
    const subnormal = (frac / 1024) * 2 ** -14;
    return signBit ? -subnormal : subnormal;
  }

  if (exp === 0x1f) {
    if (frac === 0) {
      return signBit ? -Infinity : Infinity;
    }
    return NaN;
  }

  const normal = (1 + frac / 1024) * 2 ** (exp - 15);
  return signBit ? -normal : normal;
}

/**
 * Sniffs raw BDVB (`0x42 0x44 0x56 0x42`) vs gzip (`0x1f 0x8b`).
 * If gzipped, decompresses using the native Web/Node `DecompressionStream('gzip')`.
 *
 * @param {ArrayBuffer | ArrayBufferView} arrayBuffer
 * @returns {Promise<{ buffer: ArrayBuffer, wasGzipped: boolean }>}
 */
export async function gunzipIfNeeded(arrayBuffer) {
  const bytes = toUint8View(arrayBuffer);
  if (bytes.byteLength < 4) {
    throw new Error(`Vector blob too short (${bytes.byteLength} bytes)`);
  }

  if (bytes[0] === GZIP_MAGIC_0 && bytes[1] === GZIP_MAGIC_1) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream("gzip") is not supported in this runtime');
    }
    try {
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const decompressed = await new Response(stream).arrayBuffer();
      return { buffer: decompressed, wasGzipped: true };
    } catch (err) {
      const detail = err && err.message ? err.message : String(err || 'corrupted gzip stream');
      throw new Error(`Failed to gunzip BDVB payload: ${detail}`, { cause: err });
    }
  }

  if (
    bytes[0] === BDVB_MAGIC_0 &&
    bytes[1] === BDVB_MAGIC_1 &&
    bytes[2] === BDVB_MAGIC_2 &&
    bytes[3] === BDVB_MAGIC_3
  ) {
    return {
      buffer: toExactArrayBuffer(arrayBuffer),
      wasGzipped: false,
    };
  }

  const hex = Array.from(bytes.subarray(0, 4), (b) =>
    b.toString(16).padStart(2, '0')
  ).join(' ');
  throw new Error(`Invalid vector blob magic bytes: [${hex}] (expected BDVB or gzip)`);
}

function decodeVectorBlock(dv, byteLength, offset, numDocs, dim, dtypeCode) {
  if (offset % 4 !== 0) {
    throw new Error(`Misaligned vector block offset ${offset} (must be 4-byte aligned)`);
  }

  const total = numDocs * dim;
  const out = new Float32Array(total);

  if (dtypeCode === DTYPE_FLOAT32) {
    const dataBytes = total * 4;
    if (offset + dataBytes > byteLength) {
      throw new Error(
        `Truncated float32 vector block: need ${offset + dataBytes} bytes, have ${byteLength}`
      );
    }
    for (let i = 0; i < total; i++) {
      out[i] = dv.getFloat32(offset + i * 4, true);
    }
    for (let row = 0; row < numDocs; row++) {
      normalizeRowInPlace(out, row * dim, dim);
    }
    return { vectors: out, nextOffset: offset + dataBytes };
  }

  if (dtypeCode === DTYPE_FLOAT16) {
    const dataBytes = total * 2;
    const pad = (4 - (dataBytes % 4)) % 4;
    const blockBytes = dataBytes + pad;
    if (offset + blockBytes > byteLength) {
      throw new Error(
        `Truncated float16 vector block: need ${offset + blockBytes} bytes, have ${byteLength}`
      );
    }
    for (let i = 0; i < total; i++) {
      out[i] = decodeFloat16(dv.getUint16(offset + i * 2, true));
    }
    for (let row = 0; row < numDocs; row++) {
      normalizeRowInPlace(out, row * dim, dim);
    }
    return { vectors: out, nextOffset: offset + blockBytes };
  }

  if (dtypeCode === DTYPE_INT8) {
    const scalesBytes = numDocs * 4;
    const qBytes = total;
    const pad = (4 - (qBytes % 4)) % 4;
    const blockBytes = scalesBytes + qBytes + pad;
    if (offset + blockBytes > byteLength) {
      throw new Error(
        `Truncated int8 vector block: need ${offset + blockBytes} bytes, have ${byteLength}`
      );
    }
    const qStart = offset + scalesBytes;
    for (let row = 0; row < numDocs; row++) {
      const scale = dv.getFloat32(offset + row * 4, true);
      const rowOut = row * dim;
      const rowQ = qStart + row * dim;
      for (let j = 0; j < dim; j++) {
        out[rowOut + j] = dv.getInt8(rowQ + j) * scale;
      }
      normalizeRowInPlace(out, rowOut, dim);
    }
    return { vectors: out, nextOffset: offset + blockBytes };
  }

  throw new Error(`Unsupported dtypeCode: ${dtypeCode}`);
}

/**
 * Synchronously parses an uncompressed BDVB v1 ArrayBuffer into metadata
 * and L2-normalized Float32Array matrices.
 *
 * @param {ArrayBuffer | ArrayBufferView} arrayBuffer
 * @returns {{
 *   header: { version: number, flags: number, numDocs: number, dim: number, dtypeCode: number, dtype: string },
 *   meta: any,
 *   searchVectors: Float32Array | null,
 *   clusteringVectors: Float32Array | null,
 *   rawBytes: number,
 *   decodeMs: number
 * }}
 */
export function parseVectorBlob(arrayBuffer) {
  const t0 = performance.now();
  const bytes = toUint8View(arrayBuffer);
  const byteLength = bytes.byteLength;

  if (byteLength < BDVB_HEADER_BYTES) {
    throw new Error(`BDVB buffer too small: ${byteLength} bytes (need >= ${BDVB_HEADER_BYTES})`);
  }

  if (bytes[0] === GZIP_MAGIC_0 && bytes[1] === GZIP_MAGIC_1) {
    throw new Error(
      'Buffer is gzip-compressed; call gunzipIfNeeded() or decodeCompressedVectorBlob() before parseVectorBlob()'
    );
  }

  if (
    bytes[0] !== BDVB_MAGIC_0 ||
    bytes[1] !== BDVB_MAGIC_1 ||
    bytes[2] !== BDVB_MAGIC_2 ||
    bytes[3] !== BDVB_MAGIC_3
  ) {
    const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    throw new Error(`Invalid BDVB magic: ${JSON.stringify(magic)}`);
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, byteLength);
  const version = dv.getUint16(4, true);
  if (version !== BDVB_VERSION) {
    throw new Error(`Unsupported BDVB version: ${version} (expected ${BDVB_VERSION})`);
  }

  const flags = dv.getUint16(6, true);
  const numDocs = dv.getUint32(8, true);
  const dim = dv.getUint16(12, true);
  const dtypeCode = dv.getUint8(14);
  // byte 15 is reserved (0)
  const metaJsonLen = dv.getUint32(16, true);

  if (dim <= 0) {
    throw new Error(`Invalid BDVB vector dimension: ${dim}`);
  }
  if (!(dtypeCode in DTYPE_NAMES)) {
    throw new Error(`Unsupported BDVB dtypeCode: ${dtypeCode}`);
  }

  const metaEnd = BDVB_HEADER_BYTES + metaJsonLen;
  const metaPad = (4 - (metaEnd % 4)) % 4;
  let offset = metaEnd + metaPad;

  if (offset > byteLength) {
    throw new Error(
      `Truncated BDVB metadata section: need ${offset} bytes, have ${byteLength}`
    );
  }
  if (offset % 4 !== 0) {
    throw new Error(`Internal alignment error: offset ${offset} is not 4-byte aligned`);
  }

  let meta = {};
  if (metaJsonLen > 0) {
    const jsonStr = textDecoder.decode(bytes.subarray(BDVB_HEADER_BYTES, metaEnd));
    meta = JSON.parse(jsonStr);
  }

  let searchVectors = null;
  let clusteringVectors = null;

  if (flags & FLAG_SEARCH_VECTORS) {
    const block = decodeVectorBlock(dv, byteLength, offset, numDocs, dim, dtypeCode);
    searchVectors = block.vectors;
    offset = block.nextOffset;
  }

  if (flags & FLAG_CLUSTERING_VECTORS) {
    const block = decodeVectorBlock(dv, byteLength, offset, numDocs, dim, dtypeCode);
    clusteringVectors = block.vectors;
    offset = block.nextOffset;
  }

  if (offset !== byteLength) {
    throw new Error(
      `Unexpected trailing bytes in BDVB payload: expected ${offset} bytes, got ${byteLength}`
    );
  }

  const decodeMs = performance.now() - t0;

  return {
    header: {
      version,
      flags,
      numDocs,
      dim,
      dtypeCode,
      dtype: DTYPE_NAMES[dtypeCode],
    },
    meta,
    searchVectors,
    clusteringVectors,
    rawBytes: byteLength,
    decodeMs,
  };
}

/**
 * Convenience helper that accepts either a raw or gzipped BDVB ArrayBuffer,
 * decompressing if needed and parsing synchronously.
 *
 * @param {ArrayBuffer | ArrayBufferView} arrayBuffer
 */
export async function decodeCompressedVectorBlob(arrayBuffer) {
  const t0 = performance.now();
  const compressedBytes = toUint8View(arrayBuffer).byteLength;
  const { buffer, wasGzipped } = await gunzipIfNeeded(arrayBuffer);
  const tDecompress = performance.now();
  const parsed = parseVectorBlob(buffer);
  const tEnd = performance.now();

  return {
    ...parsed,
    compressedBytes,
    wasGzipped,
    decompressMs: tDecompress - t0,
    totalMs: tEnd - t0,
  };
}

/**
 * Fetches a BDVB vector blob URL, gunzips if compressed, and parses it.
 *
 * @param {string | URL} url
 */
export async function loadVectorBlob(url) {
  const t0 = performance.now();
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to load vector blob ${url}: HTTP ${response.status} ${response.statusText}`
    );
  }
  const wireBuffer = await response.arrayBuffer();
  const tFetch = performance.now();

  const { buffer, wasGzipped } = await gunzipIfNeeded(wireBuffer);
  const tDecompress = performance.now();

  const parsed = parseVectorBlob(buffer);
  const tEnd = performance.now();

  return {
    ...parsed,
    compressedBytes: wireBuffer.byteLength,
    wasGzipped,
    fetchMs: tFetch - t0,
    decompressMs: tDecompress - tFetch,
    totalMs: tEnd - t0,
  };
}

/**
 * Slices the leading `targetDim` elements from `vec` into a new Float32Array
 * and L2-normalizes it (for Matryoshka Representation Learning truncation).
 *
 * @param {ArrayLike<number>} vec
 * @param {number} targetDim
 * @returns {Float32Array}
 */
export function truncateAndNormalize(vec, targetDim) {
  if (!vec || typeof vec.length !== 'number') {
    throw new TypeError('Expected a numeric vector');
  }
  if (!Number.isInteger(targetDim) || targetDim <= 0 || targetDim > vec.length) {
    throw new RangeError(
      `Invalid targetDim ${targetDim} for vector of length ${vec.length}`
    );
  }

  const out = new Float32Array(targetDim);
  let sumSq = 0;
  for (let i = 0; i < targetDim; i++) {
    const val = vec[i];
    out[i] = val;
    sumSq += val * val;
  }

  if (sumSq > 0 && Number.isFinite(sumSq)) {
    const invNorm = 1 / Math.sqrt(sumSq);
    for (let i = 0; i < targetDim; i++) {
      out[i] *= invNorm;
    }
  }
  return out;
}

/**
 * Naive dot product between two normalized vectors at given offsets.
 *
 * @param {ArrayLike<number>} vecA
 * @param {number} offsetA
 * @param {ArrayLike<number>} vecB
 * @param {number} offsetB
 * @param {number} dim
 * @returns {number}
 */
export function cosineSimilarity(vecA, offsetA, vecB, offsetB, dim) {
  let dot = 0;
  for (let j = 0; j < dim; j++) {
    dot += vecA[offsetA + j] * vecB[offsetB + j];
  }
  return dot;
}

/**
 * Brute-force linear scan across all `numDocs` row vectors in `matrix`.
 *
 * @param {ArrayLike<number>} queryVec
 * @param {Float32Array | ArrayLike<number> | null} matrix
 * @param {number} numDocs
 * @param {number} dim
 * @param {{ topK?: number, excludeIdx?: number }} [options]
 * @returns {{ results: Array<{ docIndex: number, score: number }>, scanMs: number }}
 */
export function naiveSearchByVector(
  queryVec,
  matrix,
  numDocs,
  dim,
  { topK = 5, excludeIdx = -1 } = {}
) {
  const t0 = performance.now();
  if (!matrix || numDocs <= 0 || dim <= 0 || topK <= 0) {
    return { results: [], scanMs: performance.now() - t0 };
  }
  if (!queryVec || queryVec.length < dim) {
    throw new Error(
      `Query vector length (${queryVec?.length ?? 0}) is smaller than dim (${dim})`
    );
  }
  if (matrix.length < numDocs * dim) {
    throw new Error(
      `Vector matrix length (${matrix.length}) is smaller than numDocs * dim (${numDocs * dim})`
    );
  }

  // Ensure unit-length query vector so dot product equals cosine similarity
  let q = queryVec;
  let qSumSq = 0;
  for (let j = 0; j < dim; j++) {
    const v = queryVec[j];
    qSumSq += v * v;
  }
  if (qSumSq > 0 && Number.isFinite(qSumSq) && Math.abs(qSumSq - 1) > 1e-5) {
    const invNorm = 1 / Math.sqrt(qSumSq);
    const normalized = new Float32Array(dim);
    for (let j = 0; j < dim; j++) {
      normalized[j] = queryVec[j] * invNorm;
    }
    q = normalized;
  }

  const candidates = [];
  for (let i = 0; i < numDocs; i++) {
    if (i === excludeIdx) continue;
    const score = qSumSq === 0 ? 0 : cosineSimilarity(q, 0, matrix, i * dim, dim);
    candidates.push({ docIndex: i, score });
  }

  candidates.sort((a, b) => b.score - a.score || a.docIndex - b.docIndex);
  const results = candidates.slice(0, topK);

  return {
    results,
    scanMs: performance.now() - t0,
  };
}

/**
 * Finds top-K nearest documents to `docIndex` inside a parsed BDVB blob.
 *
 * @param {number} docIndex
 * @param {{ header: { numDocs: number, dim: number }, searchVectors?: Float32Array | null, clusteringVectors?: Float32Array | null, meta?: { docs?: any[] } }} blob
 * @param {{ space?: 'clustering' | 'search', topK?: number }} [options]
 * @returns {{ results: Array<{ docIndex: number, score: number }>, scanMs: number }}
 */
export function naiveSearchByDoc(
  docIndex,
  blob,
  { space = 'clustering', topK = 5 } = {}
) {
  const numDocs = blob?.header?.numDocs ?? blob?.meta?.docs?.length ?? 0;
  const dim = blob?.header?.dim ?? 0;

  if (!Number.isInteger(docIndex) || docIndex < 0 || docIndex >= numDocs) {
    throw new RangeError(`docIndex ${docIndex} out of bounds [0, ${numDocs})`);
  }

  let matrix = null;
  if (space === 'clustering') {
    matrix = blob.clusteringVectors ?? blob.searchVectors ?? null;
  } else if (space === 'search') {
    matrix = blob.searchVectors ?? blob.clusteringVectors ?? null;
  } else {
    throw new Error(`Unknown vector space ${JSON.stringify(space)} (expected "clustering" or "search")`);
  }

  if (!matrix || dim <= 0) {
    return { results: [], scanMs: 0 };
  }

  const docVec = matrix.subarray(docIndex * dim, (docIndex + 1) * dim);
  return naiveSearchByVector(docVec, matrix, numDocs, dim, {
    topK,
    excludeIdx: docIndex,
  });
}

function normalizeSearchText(text) {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .replace(/[_/]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeQuery(queryText) {
  const norm = normalizeSearchText(queryText);
  if (!norm) {
    return { norm: '', words: [], expandedTokens: [], bigrams: [] };
  }

  const words = norm
    .split(/\s+/)
    .flatMap((w) => w.split('-'))
    .filter(Boolean);

  const tokenSet = new Set();
  for (const raw of norm.split(/\s+/)) {
    if (raw) tokenSet.add(raw);
  }
  for (const w of words) {
    if (w) tokenSet.add(w);
  }

  const bigrams = [];
  const bigramSet = new Set();
  for (let i = 0; i < words.length - 1; i++) {
    const bg = `${words[i]} ${words[i + 1]}`;
    if (!bigramSet.has(bg)) {
      bigramSet.add(bg);
      bigrams.push(bg);
    }
  }

  return {
    norm,
    words,
    expandedTokens: Array.from(tokenSet),
    bigrams,
  };
}

function splitFieldWords(normText) {
  if (!normText) return [];
  return normText
    .split(/[\s-]+/)
    .filter(Boolean);
}

function scoreFieldMatch(normFieldText, fieldWords, fieldWordSet, query) {
  if (!normFieldText) return 0;
  let score = 0;
  const joinedWords = fieldWords.join(' ');
  const joinedQuery = query.words.join(' ');

  // Exact full normalized query phrase match
  if (query.words.length > 1) {
    if (normFieldText.includes(query.norm) || joinedWords.includes(joinedQuery)) {
      score += 3.0;
    }
  } else if (normFieldText === query.norm || joinedWords === joinedQuery) {
    score += 3.0;
  }

  // Bigram matches
  for (const bg of query.bigrams) {
    if (normFieldText.includes(bg) || joinedWords.includes(bg)) {
      score += 2.0;
    }
  }

  // Unigram matches (exact word -> prefix -> substring)
  for (const tok of query.expandedTokens) {
    const lenFactor = tok.length === 1 && query.expandedTokens.length > 1 ? 0.35 : 1.0;
    if (fieldWordSet.has(tok)) {
      score += 1.0 * lenFactor;
    } else if (tok.length >= 2) {
      let matchedPrefix = false;
      for (let i = 0; i < fieldWords.length; i++) {
        if (fieldWords[i].startsWith(tok)) {
          matchedPrefix = true;
          break;
        }
      }
      if (matchedPrefix) {
        score += 0.7 * lenFactor;
      } else if (normFieldText.includes(tok) || joinedWords.includes(tok)) {
        score += 0.4 * lenFactor;
      }
    }
  }

  return score;
}

/**
 * Instant zero-download hybrid search:
 * 1. Tokenizes `queryText` (lowercased words + bigrams) and scores lexical matches
 *    across `doc.title`, `doc.tags`, `doc.aliases`, `doc.excerpt`.
 * 2. Builds a weighted L2-normalized centroid vector from the top lexical hits
 *    in `blob.searchVectors` (falling back to `blob.clusteringVectors`).
 * 3. Runs `naiveSearchByVector` against that centroid and blends lexical + cosine scores.
 *
 * @param {string} queryText
 * @param {any} blob
 * @param {{ topK?: number }} [options]
 * @returns {{
 *   results: Array<{ docIndex: number, score: number, cosine: number, lexical: number, matchedBy: string[] }>,
 *   scanMs: number,
 *   mode: 'centroid'
 * }}
 */
export function naiveHybridSearch(queryText, blob, { topK = 10 } = {}) {
  const t0 = performance.now();
  const docs = blob?.meta?.docs ?? [];
  const numDocs = blob?.header?.numDocs ?? docs.length;
  const dim = blob?.header?.dim ?? 0;

  if (!queryText || typeof queryText !== 'string' || !queryText.trim() || docs.length === 0 || topK <= 0) {
    return { results: [], scanMs: performance.now() - t0, mode: 'centroid' };
  }

  const query = tokenizeQuery(queryText);
  if (query.expandedTokens.length === 0) {
    return { results: [], scanMs: performance.now() - t0, mode: 'centroid' };
  }

  const maxPerToken = query.expandedTokens.length;
  const maxBigram = query.bigrams.length * 2.0;
  const phraseBonus = query.words.length > 1 ? 3.0 : 0;
  const rawMaxScale = Math.max(1, 3.5 * (maxPerToken + maxBigram + phraseBonus));

  const lexicalEntries = new Array(docs.length);
  const lexicalHits = [];

  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i] || {};
    const matchedBy = [];
    let rawLex = 0;

    // 1. Title
    const titleNorm = normalizeSearchText(doc.title || '');
    const titleWords = splitFieldWords(titleNorm);
    const titleScore = scoreFieldMatch(titleNorm, titleWords, new Set(titleWords), query);
    if (titleScore > 0) {
      rawLex += titleScore * 3.5;
      matchedBy.push('title');
    }

    // 2. Aliases
    const aliasesText = Array.isArray(doc.aliases) ? doc.aliases.join(' ') : '';
    const aliasNorm = normalizeSearchText(aliasesText);
    const aliasWords = splitFieldWords(aliasNorm);
    const aliasScore = scoreFieldMatch(aliasNorm, aliasWords, new Set(aliasWords), query);
    if (aliasScore > 0) {
      rawLex += aliasScore * 3.0;
      matchedBy.push('aliases');
    }

    // 3. Tags
    const tagsText = Array.isArray(doc.tags) ? doc.tags.join(' ') : '';
    const tagsNorm = normalizeSearchText(tagsText);
    const tagsWords = splitFieldWords(tagsNorm);
    const tagsScore = scoreFieldMatch(tagsNorm, tagsWords, new Set(tagsWords), query);
    if (tagsScore > 0) {
      rawLex += tagsScore * 2.8;
      matchedBy.push('tags');
    }

    // 4. Excerpt
    const excerptNorm = normalizeSearchText(doc.excerpt || '');
    const excerptWords = splitFieldWords(excerptNorm);
    const excerptScore = scoreFieldMatch(excerptNorm, excerptWords, new Set(excerptWords), query);
    if (excerptScore > 0) {
      rawLex += excerptScore * 1.2;
      matchedBy.push('excerpt');
    }

    const lexical = rawLex > 0 ? Math.min(1, rawLex / rawMaxScale) : 0;
    lexicalEntries[i] = { docIndex: i, rawLex, lexical, matchedBy };
    if (rawLex > 0) {
      lexicalHits.push(lexicalEntries[i]);
    }
  }

  // Graceful fallback when no lexical tokens match anything in the vault
  if (lexicalHits.length === 0) {
    return {
      results: [],
      scanMs: performance.now() - t0,
      mode: 'centroid',
    };
  }

  lexicalHits.sort(
    (a, b) => b.rawLex - a.rawLex || a.docIndex - b.docIndex
  );

  const matrix = blob?.searchVectors ?? blob?.clusteringVectors ?? null;
  if (!matrix || dim <= 0 || numDocs === 0) {
    const results = lexicalHits.slice(0, topK).map((entry) => ({
      docIndex: entry.docIndex,
      score: entry.lexical,
      cosine: 0,
      lexical: entry.lexical,
      matchedBy: entry.matchedBy,
    }));
    return {
      results,
      scanMs: performance.now() - t0,
      mode: 'centroid',
    };
  }

  // Build weighted L2-normalized centroid from top lexical hits
  const centroidCount = Math.min(5, lexicalHits.length);
  const centroid = new Float32Array(dim);
  for (let k = 0; k < centroidCount; k++) {
    const hit = lexicalHits[k];
    if (hit.docIndex >= numDocs) continue;
    const weight = hit.rawLex;
    const rowOffset = hit.docIndex * dim;
    for (let j = 0; j < dim; j++) {
      centroid[j] += weight * matrix[rowOffset + j];
    }
  }
  normalizeRowInPlace(centroid, 0, dim);

  const scan = naiveSearchByVector(centroid, matrix, numDocs, dim, {
    topK: numDocs,
    excludeIdx: -1,
  });

  const combined = [];
  for (let i = 0; i < scan.results.length; i++) {
    const { docIndex, score: cosine } = scan.results[i];
    const lexEntry = lexicalEntries[docIndex] || { lexical: 0, matchedBy: [] };
    const lexical = lexEntry.lexical;
    const hasSemantic = cosine > 0.05;
    if (lexical === 0 && !hasSemantic) {
      continue;
    }
    const matchedBy = lexEntry.matchedBy.slice();
    if (hasSemantic) {
      matchedBy.push('semantic');
    }
    const blended = 0.55 * cosine + 0.45 * lexical;
    combined.push({
      docIndex,
      score: blended,
      cosine,
      lexical,
      matchedBy,
    });
  }

  combined.sort(
    (a, b) =>
      b.score - a.score ||
      b.lexical - a.lexical ||
      b.cosine - a.cosine ||
      a.docIndex - b.docIndex
  );

  return {
    results: combined.slice(0, topK),
    scanMs: performance.now() - t0,
    mode: 'centroid',
  };
}

function meanPoolLastHiddenState(lastHiddenState, attentionMask) {
  if (!lastHiddenState?.data || !lastHiddenState?.dims) {
    return null;
  }
  const dims = lastHiddenState.dims;
  const seqLen = dims[dims.length - 2];
  const hiddenDim = dims[dims.length - 1];
  const data = lastHiddenState.data;
  const maskData = attentionMask?.data ?? null;

  const pooled = new Float32Array(hiddenDim);
  let totalWeight = 0;
  for (let t = 0; t < seqLen; t++) {
    const w = maskData ? Number(maskData[t]) : 1;
    if (w <= 0) continue;
    totalWeight += w;
    const offset = t * hiddenDim;
    for (let d = 0; d < hiddenDim; d++) {
      pooled[d] += data[offset + d] * w;
    }
  }
  if (totalWeight > 0) {
    for (let d = 0; d < hiddenDim; d++) {
      pooled[d] /= totalWeight;
    }
  }
  return pooled;
}

/**
 * Optional lazy-loaded in-browser EmbeddingGemma 2 text encoder powered by
 * `@huggingface/transformers@4.3.2` with selective text-only encoder loading.
 */
export class Gemma2BrowserEmbedder {
  /**
   * @param {{ modelId?: string, dtype?: string, onProgress?: ((info: any) => void) | null, _transformersLoader?: (() => Promise<any>) | null }} [options]
   */
  constructor({
    modelId = 'onnx-community/embeddinggemma-2-ONNX',
    dtype = 'q4',
    onProgress = null,
    _transformersLoader = null,
  } = {}) {
    this.modelId = modelId;
    this.dtype = dtype;
    this.onProgress = onProgress;
    this._transformersLoader = _transformersLoader;
    this._tokenizer = null;
    this._model = null;
    this._device = null;
    this._ready = false;
    this._initPromise = null;
  }

  /**
   * Dynamically imports `@huggingface/transformers@4.3.2`, selectively strips
   * vision and audio encoders (`vision_config = null`, `audio_config = null`),
   * selects WebGPU when available or falls back to WASM, and loads the model.
   *
   * @returns {Promise<{ device: string, loadMs: number }>}
   */
  async init() {
    if (this.isReady()) {
      return { device: this._device, loadMs: 0 };
    }
    if (this._initPromise) {
      return this._initPromise;
    }

    this._initPromise = (async () => {
      const t0 = performance.now();
      const transformers = this._transformersLoader
        ? await this._transformersLoader()
        : await import(TRANSFORMERS_CDN_URL);

      const { AutoConfig, AutoTokenizer, AutoModel } = transformers;

      let device = 'wasm';
      if (typeof navigator !== 'undefined' && navigator?.gpu) {
        try {
          const adapter =
            typeof navigator.gpu.requestAdapter === 'function'
              ? await navigator.gpu.requestAdapter()
              : true;
          if (adapter) {
            device = 'webgpu';
          }
        } catch {
          device = 'wasm';
        }
      }

      const progressOpts =
        typeof this.onProgress === 'function'
          ? { progress_callback: this.onProgress }
          : {};

      const config = await AutoConfig.from_pretrained(this.modelId, progressOpts);
      config.vision_config = null;
      config.audio_config = null;

      const tokenizer = await AutoTokenizer.from_pretrained(this.modelId, progressOpts);
      const model = await AutoModel.from_pretrained(this.modelId, {
        config,
        device,
        dtype: this.dtype,
        ...progressOpts,
      });

      this._tokenizer = tokenizer;
      this._model = model;
      this._device = device;
      this._ready = true;

      return {
        device,
        loadMs: performance.now() - t0,
      };
    })();

    try {
      return await this._initPromise;
    } finally {
      this._initPromise = null;
    }
  }

  /**
   * @returns {boolean}
   */
  isReady() {
    return Boolean(this._ready && this._model && this._tokenizer);
  }

  /**
   * @returns {string | null}
   */
  getDevice() {
    return this._device;
  }

  /**
   * Encodes a search query with EmbeddingGemma 2's asymmetric query prefix,
   * truncates to `dim`, and L2-normalizes the resulting Float32Array.
   *
   * @param {string} text
   * @param {number} [dim=768]
   * @returns {Promise<Float32Array>}
   */
  async embedQuery(text, dim = 768) {
    if (!this.isReady()) {
      throw new Error('Gemma2BrowserEmbedder is not initialized; call init() first.');
    }

    const prompt = `task: search result | query: ${text ?? ''}`;
    const inputs = await this._tokenizer([prompt], {
      padding: true,
      truncation: true,
    });
    const outputs = await this._model(inputs);

    const raw =
      outputs?.sentence_embedding?.data ??
      outputs?.pooler_output?.data ??
      meanPoolLastHiddenState(outputs?.last_hidden_state, inputs?.attention_mask);

    if (!raw) {
      throw new Error('Model outputs did not include sentence_embedding.data');
    }

    return truncateAndNormalize(raw, dim);
  }
}
