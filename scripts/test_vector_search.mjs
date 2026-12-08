import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import {
  decodeFloat16,
  gunzipIfNeeded,
  parseVectorBlob,
  decodeCompressedVectorBlob,
  loadVectorBlob,
  truncateAndNormalize,
  cosineSimilarity,
  naiveSearchByVector,
  naiveSearchByDoc,
  naiveHybridSearch,
  Gemma2BrowserEmbedder,
} from '../docs/graph/vector_search.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const BLOBS_DIR = path.join(REPO_ROOT, 'docs', 'graph', 'blobs');

/**
 * IEEE-754 float32 -> binary16 encoder (round-to-nearest-even) for test fixtures.
 */
function encodeFloat16(value) {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = value;
  const x = u32[0];

  const sign = (x >>> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = (x >>> 23) & 0xff;

  if (exp === 0xff) {
    if (mantissa === 0) return sign | 0x7c00; // Inf
    return sign | 0x7e00 | (mantissa >>> 13); // NaN
  }

  // Rebias exponent from 127 to 15
  exp = exp - 127 + 15;
  if (exp >= 0x1f) {
    return sign | 0x7c00; // Overflow -> Inf
  }

  if (exp <= 0) {
    if (exp < -10) {
      return sign; // Underflow -> signed zero
    }
    mantissa = (mantissa | 0x00800000) >>> (1 - exp);
    if (mantissa & 0x00001000) {
      mantissa += 0x00002000;
    }
    return sign | (mantissa >>> 13);
  }

  // Round to nearest even
  if (mantissa & 0x00001000) {
    if ((mantissa & 0x00002fff) !== 0) {
      mantissa += 0x00002000;
      if (mantissa & 0x00800000) {
        mantissa = 0;
        exp += 1;
      }
    }
  }
  if (exp >= 0x1f) {
    return sign | 0x7c00;
  }
  return sign | (exp << 10) | (mantissa >>> 13);
}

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

function packVectorBlock(vecs, numDocs, dim, dtype) {
  const total = numDocs * dim;
  if (dtype === 'float32') {
    const buf = Buffer.alloc(total * 4);
    for (let i = 0; i < total; i++) {
      buf.writeFloatLE(vecs[i], i * 4);
    }
    return buf;
  }
  if (dtype === 'float16') {
    const dataBytes = total * 2;
    const pad = (4 - (dataBytes % 4)) % 4;
    const buf = Buffer.alloc(dataBytes + pad);
    for (let i = 0; i < total; i++) {
      buf.writeUInt16LE(encodeFloat16(vecs[i]), i * 2);
    }
    return buf;
  }
  if (dtype === 'int8') {
    const scalesBytes = numDocs * 4;
    const qBytes = total;
    const pad = (4 - (qBytes % 4)) % 4;
    const buf = Buffer.alloc(scalesBytes + qBytes + pad);
    for (let row = 0; row < numDocs; row++) {
      const base = row * dim;
      let maxAbs = 0;
      for (let j = 0; j < dim; j++) {
        const a = Math.abs(vecs[base + j]);
        if (a > maxAbs) maxAbs = a;
      }
      const scale = maxAbs > 0 ? maxAbs / 127.0 : 1.0;
      buf.writeFloatLE(scale, row * 4);
      for (let j = 0; j < dim; j++) {
        const q = Math.max(-127, Math.min(127, Math.round(vecs[base + j] / scale)));
        buf.writeInt8(q, scalesBytes + base + j);
      }
    }
    return buf;
  }
  throw new Error(`Unknown dtype: ${dtype}`);
}

/**
 * Helper to encode synthetic BDVB v1 payloads matching scripts/vector_blob.py.
 */
function encodeSyntheticBDVB({
  meta = {},
  searchVectors = null,
  clusteringVectors = null,
  numDocs,
  dim,
  dtype = 'float32',
}) {
  const dtypeMap = { float32: 0, float16: 1, int8: 2 };
  const dtypeCode = dtypeMap[dtype];
  assert.ok(dtypeCode !== undefined, `Unsupported dtype ${dtype}`);

  let flags = 0;
  if (searchVectors) flags |= 1;
  if (clusteringVectors) flags |= 2;

  const metaBytes = Buffer.from(JSON.stringify(meta), 'utf8');
  const metaPadLen = (4 - ((20 + metaBytes.length) % 4)) % 4;
  const header = Buffer.alloc(20);
  header.write('BDVB', 0, 'ascii');
  header.writeUInt16LE(1, 4); // version
  header.writeUInt16LE(flags, 6);
  header.writeUInt32LE(numDocs, 8);
  header.writeUInt16LE(dim, 12);
  header.writeUInt8(dtypeCode, 14);
  header.writeUInt8(0, 15); // reserved
  header.writeUInt32LE(metaBytes.length, 16);

  const parts = [header, metaBytes, Buffer.alloc(metaPadLen)];
  if (searchVectors) {
    const norm = l2NormalizeRows(searchVectors, numDocs, dim);
    parts.push(packVectorBlock(norm, numDocs, dim, dtype));
  }
  if (clusteringVectors) {
    const norm = l2NormalizeRows(clusteringVectors, numDocs, dim);
    parts.push(packVectorBlock(norm, numDocs, dim, dtype));
  }
  return Buffer.concat(parts);
}

function vectorNorm(arr, offset, dim) {
  let sumSq = 0;
  for (let j = 0; j < dim; j++) {
    sumSq += arr[offset + j] * arr[offset + j];
  }
  return Math.sqrt(sumSq);
}

function makeDeterministicVectors(numDocs, dim, seed = 1337) {
  const raw = new Float32Array(numDocs * dim);
  let state = seed >>> 0;
  for (let i = 0; i < raw.length; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    raw[i] = (state / 0xffffffff) * 2 - 1;
  }
  return l2NormalizeRows(raw, numDocs, dim);
}

test('decodeFloat16 handles zero, -0, subnormals, normals, Inf, and NaN accurately', () => {
  assert.equal(Object.is(decodeFloat16(0x0000), 0), true);
  assert.equal(Object.is(decodeFloat16(0x8000), -0), true);

  assert.equal(decodeFloat16(0x3c00), 1.0);
  assert.equal(decodeFloat16(0xbc00), -1.0);
  assert.equal(decodeFloat16(0x3800), 0.5);
  assert.equal(decodeFloat16(0x7bff), 65504);

  // Subnormals: 2^-24 and 1023 * 2^-24
  assert.equal(decodeFloat16(0x0001), 2 ** -24);
  assert.equal(decodeFloat16(0x03ff), 1023 * 2 ** -24);
  assert.equal(decodeFloat16(0x8001), -(2 ** -24));

  // Smallest positive normal: 2^-14
  assert.equal(decodeFloat16(0x0400), 2 ** -14);

  // Inf and NaN
  assert.equal(decodeFloat16(0x7c00), Infinity);
  assert.equal(decodeFloat16(0xfc00), -Infinity);
  assert.equal(Number.isNaN(decodeFloat16(0x7e00)), true);
  assert.equal(Number.isNaN(decodeFloat16(0x7c01)), true);
  assert.equal(Number.isNaN(decodeFloat16(0xffff)), true);
});

test('BDVB round-trip for float32, float16, and int8 including odd alignment padding', () => {
  // dim=5, numDocs=3 -> 15 elements:
  // - float16 block = 30 bytes -> 2 pad bytes
  // - int8 block = 12 scale bytes + 15 q bytes -> 1 pad byte
  // meta length carefully not divisible by 4 to verify metadata alignment padding too
  const numDocs = 3;
  const dim = 5;
  const searchVecs = makeDeterministicVectors(numDocs, dim, 11);
  const clusterVecs = makeDeterministicVectors(numDocs, dim, 29);
  const meta = {
    tag: 'odd-len-13',
    docs: [
      { id: 0, title: 'Alpha' },
      { id: 1, title: 'Beta' },
      { id: 2, title: 'Gamma' },
    ],
  };
  assert.notEqual((20 + Buffer.byteLength(JSON.stringify(meta))) % 4, 0);

  for (const [dtype, tol] of [
    ['float32', 1e-6],
    ['float16', 2e-3],
    ['int8', 2.5e-2],
  ]) {
    const raw = encodeSyntheticBDVB({
      meta,
      searchVectors: searchVecs,
      clusteringVectors: clusterVecs,
      numDocs,
      dim,
      dtype,
    });
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const parsed = parseVectorBlob(ab);

    assert.equal(parsed.header.version, 1);
    assert.equal(parsed.header.flags, 3);
    assert.equal(parsed.header.numDocs, numDocs);
    assert.equal(parsed.header.dim, dim);
    assert.equal(parsed.header.dtype, dtype);
    assert.equal(parsed.rawBytes, raw.length);
    assert.ok(parsed.decodeMs >= 0);
    assert.deepEqual(parsed.meta, meta);
    assert.ok(parsed.searchVectors instanceof Float32Array);
    assert.ok(parsed.clusteringVectors instanceof Float32Array);
    assert.equal(parsed.searchVectors.length, numDocs * dim);
    assert.equal(parsed.clusteringVectors.length, numDocs * dim);

    for (let r = 0; r < numDocs; r++) {
      assert.ok(Math.abs(vectorNorm(parsed.searchVectors, r * dim, dim) - 1) < 1e-5);
      assert.ok(Math.abs(vectorNorm(parsed.clusteringVectors, r * dim, dim) - 1) < 1e-5);

      const cosSearch = cosineSimilarity(
        searchVecs,
        r * dim,
        parsed.searchVectors,
        r * dim,
        dim
      );
      const cosCluster = cosineSimilarity(
        clusterVecs,
        r * dim,
        parsed.clusteringVectors,
        r * dim,
        dim
      );
      assert.ok(cosSearch > 1 - tol, `${dtype} search cosine too low: ${cosSearch}`);
      assert.ok(cosCluster > 1 - tol, `${dtype} cluster cosine too low: ${cosCluster}`);
    }
  }
});

test('parseVectorBlob supports partial flags (search-only, clustering-only, metadata-only)', () => {
  const numDocs = 2;
  const dim = 4;
  const vecs = makeDeterministicVectors(numDocs, dim, 77);

  const searchOnly = parseVectorBlob(
    encodeSyntheticBDVB({ meta: { only: 'search' }, searchVectors: vecs, numDocs, dim, dtype: 'int8' })
  );
  assert.equal(searchOnly.header.flags, 1);
  assert.ok(searchOnly.searchVectors instanceof Float32Array);
  assert.equal(searchOnly.clusteringVectors, null);

  const clusterOnly = parseVectorBlob(
    encodeSyntheticBDVB({ meta: { only: 'cluster' }, clusteringVectors: vecs, numDocs, dim, dtype: 'float16' })
  );
  assert.equal(clusterOnly.header.flags, 2);
  assert.equal(clusterOnly.searchVectors, null);
  assert.ok(clusterOnly.clusteringVectors instanceof Float32Array);

  const metaOnly = parseVectorBlob(
    encodeSyntheticBDVB({ meta: { only: 'meta' }, numDocs: 0, dim: 128, dtype: 'float32' })
  );
  assert.equal(metaOnly.header.flags, 0);
  assert.equal(metaOnly.searchVectors, null);
  assert.equal(metaOnly.clusteringVectors, null);
});

test('gunzipIfNeeded and decodeCompressedVectorBlob handle gzipped and raw BDVB payloads', async () => {
  const numDocs = 8;
  const dim = 128;
  const vecs = makeDeterministicVectors(numDocs, dim, 99);
  const rawBuf = encodeSyntheticBDVB({
    meta: { docs: Array.from({ length: numDocs }, (_, id) => ({ id, title: `Doc ${id}` })) },
    searchVectors: vecs,
    clusteringVectors: vecs,
    numDocs,
    dim,
    dtype: 'int8',
  });
  const gzBuf = zlib.gzipSync(rawBuf, { level: 9 });

  const rawRes = await gunzipIfNeeded(
    rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength)
  );
  assert.equal(rawRes.wasGzipped, false);
  assert.equal(rawRes.buffer.byteLength, rawBuf.length);

  const gzRes = await gunzipIfNeeded(
    gzBuf.buffer.slice(gzBuf.byteOffset, gzBuf.byteOffset + gzBuf.byteLength)
  );
  assert.equal(gzRes.wasGzipped, true);
  assert.equal(gzRes.buffer.byteLength, rawBuf.length);
  assert.equal(Buffer.from(gzRes.buffer).equals(rawBuf), true);

  const decoded = await decodeCompressedVectorBlob(gzBuf);
  assert.equal(decoded.wasGzipped, true);
  assert.equal(decoded.compressedBytes, gzBuf.length);
  assert.equal(decoded.rawBytes, rawBuf.length);
  assert.equal(decoded.header.numDocs, numDocs);
  assert.equal(decoded.header.dim, dim);
});

test('parseVectorBlob and gunzipIfNeeded reject malformed headers and buffers', async () => {
  await assert.rejects(() => gunzipIfNeeded(new Uint8Array([1, 2]).buffer), /too short/i);
  await assert.rejects(() => gunzipIfNeeded(new Uint8Array([0, 1, 2, 3]).buffer), /magic/i);
  await assert.rejects(
    () => gunzipIfNeeded(new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff]).buffer),
    /gunzip/i
  );

  const valid = encodeSyntheticBDVB({
    meta: { ok: true },
    searchVectors: makeDeterministicVectors(2, 4),
    numDocs: 2,
    dim: 4,
    dtype: 'float32',
  });

  // Gzip passed directly to synchronous parseVectorBlob
  assert.throws(() => parseVectorBlob(zlib.gzipSync(valid)), /gzip-compressed/i);

  // Wrong magic
  const badMagic = Buffer.from(valid);
  badMagic.write('NOPE', 0, 'ascii');
  assert.throws(() => parseVectorBlob(badMagic), /Invalid BDVB magic/i);

  // Wrong version
  const badVersion = Buffer.from(valid);
  badVersion.writeUInt16LE(99, 4);
  assert.throws(() => parseVectorBlob(badVersion), /Unsupported BDVB version/i);

  // Unsupported dtypeCode
  const badDtype = Buffer.from(valid);
  badDtype.writeUInt8(7, 14);
  assert.throws(() => parseVectorBlob(badDtype), /Unsupported BDVB dtypeCode/i);

  // Truncated payload
  assert.throws(() => parseVectorBlob(valid.subarray(0, valid.length - 4)), /Truncated/i);

  // Unexpected trailing bytes
  const extraTrailing = Buffer.concat([valid, Buffer.from([0, 0, 0, 0])]);
  assert.throws(() => parseVectorBlob(extraTrailing), /trailing bytes/i);
});

test('loadVectorBlob fetches and parses gzipped BDVB over HTTP', async () => {
  const numDocs = 4;
  const dim = 16;
  const vecs = makeDeterministicVectors(numDocs, dim, 512);
  const raw = encodeSyntheticBDVB({
    meta: { test: 'http', docs: [] },
    searchVectors: vecs,
    clusteringVectors: vecs,
    numDocs,
    dim,
    dtype: 'float16',
  });
  const gz = zlib.gzipSync(raw);

  const server = http.createServer((req, res) => {
    if (req.url === '/ok.bin.gz') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(gz);
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const blob = await loadVectorBlob(`http://127.0.0.1:${port}/ok.bin.gz`);
    assert.equal(blob.wasGzipped, true);
    assert.equal(blob.compressedBytes, gz.length);
    assert.equal(blob.rawBytes, raw.length);
    assert.equal(blob.header.numDocs, numDocs);
    assert.equal(blob.header.dim, dim);
    assert.equal(blob.header.dtype, 'float16');
    assert.ok(blob.fetchMs >= 0);
    assert.ok(blob.decompressMs >= 0);
    assert.ok(blob.decodeMs >= 0);
    assert.ok(blob.totalMs >= 0);

    await assert.rejects(
      () => loadVectorBlob(`http://127.0.0.1:${port}/missing.bin.gz`),
      /HTTP 404/
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('truncateAndNormalize slices leading dimensions and produces unit vectors', () => {
  const full = new Float32Array([3, 4, 12, 100, -50, 25]);
  const trunc = truncateAndNormalize(full, 2);
  assert.ok(trunc instanceof Float32Array);
  assert.equal(trunc.length, 2);
  assert.ok(Math.abs(trunc[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(trunc[1] - 0.8) < 1e-6);
  assert.ok(Math.abs(vectorNorm(trunc, 0, 2) - 1) < 1e-6);

  const zero = truncateAndNormalize(new Float32Array([0, 0, 5, 5]), 2);
  assert.deepEqual(Array.from(zero), [0, 0]);

  assert.throws(() => truncateAndNormalize(full, 0), RangeError);
  assert.throws(() => truncateAndNormalize(full, 7), RangeError);
});

test('naiveSearchByVector and naiveSearchByDoc return exact cosine ranking and exclude query doc', () => {
  const dim = 4;
  // 4 unit basis/near-basis vectors
  const searchVectors = new Float32Array([
    1, 0, 0, 0,              // doc 0
    0.9, 0.4358899, 0, 0,    // doc 1 (closest to doc 0)
    0.5, 0.8660254, 0, 0,    // doc 2 (2nd closest to doc 0)
    0, 0, 1, 0,              // doc 3 (orthogonal)
  ]);
  const clusteringVectors = new Float32Array([
    0, 0, 1, 0,              // doc 0
    0, 0, 0, 1,              // doc 1
    0, 0, 0.96, 0.28,        // doc 2 (closest to doc 0 in clustering space!)
    1, 0, 0, 0,              // doc 3
  ]);

  const blob = parseVectorBlob(
    encodeSyntheticBDVB({
      meta: { docs: [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }] },
      searchVectors,
      clusteringVectors,
      numDocs: 4,
      dim,
      dtype: 'float32',
    })
  );

  // Unnormalized query vector near doc 1
  const q = new Float32Array([1.8, 0.8717798, 0, 0]);
  const byVec = naiveSearchByVector(q, blob.searchVectors, 4, dim, {
    topK: 2,
    excludeIdx: 1,
  });
  assert.equal(byVec.results.length, 2);
  assert.equal(byVec.results[0].docIndex, 0);
  assert.equal(byVec.results[1].docIndex, 2);
  assert.ok(byVec.scanMs >= 0);

  const byDocSearch = naiveSearchByDoc(0, blob, { space: 'search', topK: 3 });
  assert.deepEqual(
    byDocSearch.results.map((r) => r.docIndex),
    [1, 2, 3]
  );

  const byDocCluster = naiveSearchByDoc(0, blob, { space: 'clustering', topK: 2 });
  assert.deepEqual(
    byDocCluster.results.map((r) => r.docIndex),
    [2, 1]
  );
  assert.ok(Math.abs(byDocCluster.results[0].score - 0.96) < 1e-5);
});

test('naiveHybridSearch scores lexical fields, expands via vector centroid, and handles no-match queries', () => {
  const dim = 4;
  // Doc 0 matches lexically ("spaced repetition"); Doc 2 has NO matching words
  // but sits right next to Doc 0 in vector space!
  const searchVectors = new Float32Array([
    1, 0, 0, 0,          // doc 0: Spaced Repetition
    0, 1, 0, 0,          // doc 1: Clojure Macros
    0.94, 0, 0.341, 0,   // doc 2: Memory Retention (pure semantic neighbor of doc 0)
    0, 0, 0, 1,          // doc 3: Graph Theory
  ]);

  const blob = parseVectorBlob(
    encodeSyntheticBDVB({
      meta: {
        docs: [
          {
            id: 0,
            title: 'Spaced Repetition',
            tags: ['memory', 'learning'],
            aliases: ['srs'],
            excerpt: 'Active recall intervals improve long-term memory.',
          },
          {
            id: 1,
            title: 'Clojure Macros',
            tags: ['clj', 'lisp'],
            aliases: ['syntax-quote'],
            excerpt: 'Compile-time code transformation in Clojure.',
          },
          {
            id: 2,
            title: 'Forgetting Curve',
            tags: ['psychology'],
            aliases: [],
            excerpt: 'How human recall decays over days without review.',
          },
          {
            id: 3,
            title: 'Graph Theory',
            tags: ['math'],
            aliases: ['networks'],
            excerpt: 'Vertices and edges.',
          },
        ],
      },
      searchVectors,
      clusteringVectors: searchVectors,
      numDocs: 4,
      dim,
      dtype: 'float32',
    })
  );

  const hit = naiveHybridSearch('spaced repetition', blob, { topK: 4 });
  assert.equal(hit.mode, 'centroid');
  assert.ok(hit.scanMs >= 0);
  // Orthogonal docs 1 and 3 (cosine === 0, lexical === 0) are filtered out
  assert.equal(hit.results.length, 2);
  assert.equal(hit.results[0].docIndex, 0);
  assert.ok(hit.results[0].lexical > 0.8);
  assert.ok(hit.results[0].cosine > 0.99);
  assert.ok(hit.results[0].matchedBy.includes('title'));

  // Doc 2 should be surfaced #2 purely via centroid semantic similarity!
  assert.equal(hit.results[1].docIndex, 2);
  assert.equal(hit.results[1].lexical, 0);
  assert.ok(hit.results[1].cosine > 0.9);
  assert.deepEqual(hit.results[1].matchedBy, ['semantic']);

  // Alias / hyphen-normalized bigram match + prefix match
  const aliasHit = naiveHybridSearch('syntax quote', blob, { topK: 2 });
  assert.equal(aliasHit.results[0].docIndex, 1);
  assert.ok(aliasHit.results[0].matchedBy.includes('aliases'));

  const prefixHit = naiveHybridSearch('cloj', blob, { topK: 2 });
  assert.equal(prefixHit.results[0].docIndex, 1);
  assert.ok(prefixHit.results[0].matchedBy.includes('title'));

  // Empty & unmatched queries fail gracefully
  const emptyHit = naiveHybridSearch('   ', blob);
  assert.deepEqual(emptyHit.results, []);
  assert.equal(emptyHit.mode, 'centroid');

  const missHit = naiveHybridSearch('qwerty_zxcvbn_12345', blob);
  assert.deepEqual(missHit.results, []);
  assert.equal(missHit.mode, 'centroid');
});

test('Gemma2BrowserEmbedder performs selective text-only loading, prefixing, truncation, and L2 normalization', async () => {
  let capturedConfig = null;
  let capturedModelOpts = null;
  let capturedTokenizedInput = null;
  const progressEvents = [];

  const fakeModule = {
    AutoConfig: {
      async from_pretrained() {
        return {
          vision_config: { hidden_size: 1152 },
          audio_config: { hidden_size: 1024 },
          text_config: { hidden_size: 512 },
        };
      },
    },
    AutoTokenizer: {
      async from_pretrained() {
        return async (texts, opts) => {
          capturedTokenizedInput = { texts, opts };
          return { input_ids: [1, 2, 3], attention_mask: [1, 1, 1] };
        };
      },
    },
    AutoModel: {
      async from_pretrained(_modelId, opts) {
        capturedConfig = opts.config;
        capturedModelOpts = opts;
        if (typeof opts.progress_callback === 'function') {
          opts.progress_callback({ status: 'ready', progress: 100 });
        }
        return async () => {
          const data = new Float32Array(768);
          for (let i = 0; i < 768; i++) {
            data[i] = ((i % 13) - 6) * 0.1 + 0.5;
          }
          return { sentence_embedding: { data, dims: [1, 768] } };
        };
      },
    },
  };

  const embedder = new Gemma2BrowserEmbedder({
    dtype: 'q4',
    onProgress: (ev) => progressEvents.push(ev),
    _transformersLoader: async () => fakeModule,
  });

  assert.equal(embedder.isReady(), false);
  assert.equal(embedder.getDevice(), null);
  await assert.rejects(() => embedder.embedQuery('hello'), /not initialized/i);

  const initRes = await embedder.init();
  assert.equal(initRes.device, 'wasm'); // Node has no navigator.gpu
  assert.ok(initRes.loadMs >= 0);
  assert.equal(embedder.isReady(), true);
  assert.equal(embedder.getDevice(), 'wasm');
  assert.equal(capturedConfig.vision_config, null);
  assert.equal(capturedConfig.audio_config, null);
  assert.equal(capturedModelOpts.dtype, 'q4');
  assert.equal(progressEvents.length, 1);

  const vec256 = await embedder.embedQuery('functional programming', 256);
  assert.deepEqual(capturedTokenizedInput.texts, [
    'task: search result | query: functional programming',
  ]);
  assert.ok(vec256 instanceof Float32Array);
  assert.equal(vec256.length, 256);
  assert.ok(Math.abs(vectorNorm(vec256, 0, 256) - 1) < 1e-5);

  // Verify WebGPU selection when navigator.gpu.requestAdapter() resolves
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      get: () => ({
        gpu: {
          async requestAdapter() {
            return { name: 'mock-gpu' };
          },
        },
      }),
    });
    const gpuEmbedder = new Gemma2BrowserEmbedder({
      _transformersLoader: async () => fakeModule,
    });
    const gpuInit = await gpuEmbedder.init();
    assert.equal(gpuInit.device, 'webgpu');
    assert.equal(gpuEmbedder.getDevice(), 'webgpu');
  } finally {
    if (origNavDesc) {
      Object.defineProperty(globalThis, 'navigator', origNavDesc);
    }
  }
});

test('Conditional real-blob integration test across docs/graph/blobs/vectors_*.bin.gz', async (t) => {
  let entries = [];
  try {
    entries = await fs.readdir(BLOBS_DIR);
  } catch {
    t.skip('docs/graph/blobs/ does not exist yet');
    return;
  }

  const blobFiles = entries
    .filter((name) => name.startsWith('vectors_') && name.endsWith('.bin.gz'))
    .sort();
  if (blobFiles.length === 0) {
    t.skip('No vectors_*.bin.gz blobs generated yet in docs/graph/blobs/');
    return;
  }

  const semPath = path.join(REPO_ROOT, 'data', 'semantic_neighbors.json');
  const semRaw = await fs.readFile(semPath, 'utf8');
  const semJson = JSON.parse(semRaw);
  const expectedDocs = Object.keys(semJson.neighbors || {}).length;
  assert.ok(expectedDocs >= 75, `Expected at least 75 docs, got ${expectedDocs}`);

  const parsedByName = new Map();

  for (const fileName of blobFiles) {
    const filePath = path.join(BLOBS_DIR, fileName);
    const gzBytes = await fs.readFile(filePath);
    const blob = await decodeCompressedVectorBlob(gzBytes);
    parsedByName.set(fileName, blob);

    assert.equal(blob.wasGzipped, true, `${fileName} should be gzipped`);
    assert.equal(blob.header.version, 1);
    assert.equal(blob.header.flags, 3);
    assert.equal(blob.header.numDocs, expectedDocs, `${fileName} numDocs`);
    assert.equal(blob.meta.docs.length, expectedDocs, `${fileName} meta.docs length`);
    assert.ok(blob.searchVectors instanceof Float32Array);
    assert.ok(blob.clusteringVectors instanceof Float32Array);

    const { numDocs, dim } = blob.header;
    for (let i = 0; i < numDocs; i++) {
      const off = i * dim;
      for (let j = 0; j < dim; j++) {
        assert.ok(
          Number.isFinite(blob.searchVectors[off + j]),
          `${fileName} non-finite search vector at doc ${i} dim ${j}`
        );
        assert.ok(
          Number.isFinite(blob.clusteringVectors[off + j]),
          `${fileName} non-finite clustering vector at doc ${i} dim ${j}`
        );
      }
      const sNorm = vectorNorm(blob.searchVectors, off, dim);
      const cNorm = vectorNorm(blob.clusteringVectors, off, dim);
      assert.ok(Math.abs(sNorm - 1) < 1e-4, `${fileName} search norm doc ${i}: ${sNorm}`);
      assert.ok(Math.abs(cNorm - 1) < 1e-4, `${fileName} cluster norm doc ${i}: ${cNorm}`);
    }
  }

  // Exact top-5 check on 768d float32
  const fp32Blob = parsedByName.get('vectors_768d_float32.bin.gz');
  if (fp32Blob) {
    for (let i = 0; i < fp32Blob.header.numDocs; i++) {
      const expectedTop5 = fp32Blob.meta.docs[i].semantic_top5;
      assert.equal(expectedTop5.length, 5);
      const { results } = naiveSearchByDoc(i, fp32Blob, {
        space: 'clustering',
        topK: 5,
      });
      assert.deepEqual(
        results.map((r) => r.docIndex),
        expectedTop5.map(([id]) => id),
        `768d float32 top-5 mismatch for doc ${i}`
      );
      for (let k = 0; k < 5; k++) {
        assert.ok(
          Math.abs(results[k].score - expectedTop5[k][1]) < 5e-4,
          `768d float32 score mismatch at doc ${i} rank ${k}`
        );
      }
    }
  }

  // High Recall@5 check on 256d int8 vs baseline semantic_top5
  const int8Blob = parsedByName.get('vectors_256d_int8.bin.gz');
  if (int8Blob) {
    let totalHits = 0;
    let totalExpected = 0;
    for (let i = 0; i < int8Blob.header.numDocs; i++) {
      const expectedIds = new Set(
        int8Blob.meta.docs[i].semantic_top5.map(([id]) => id)
      );
      const { results } = naiveSearchByDoc(i, int8Blob, {
        space: 'clustering',
        topK: 5,
      });
      for (const r of results) {
        if (expectedIds.has(r.docIndex)) {
          totalHits += 1;
        }
      }
      totalExpected += expectedIds.size;
    }
    const recallAt5 = totalHits / totalExpected;
    assert.ok(
      recallAt5 >= 0.7,
      `Expected high Recall@5 on 256d int8, got ${recallAt5.toFixed(4)}`
    );
  }
});
