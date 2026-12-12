# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `76` Org-roam notes (`2,850` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`233,472` B single-matrix raw; `561,236` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 76 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 38,912 B (38.0 KB) | 36,230 B (35.4 KB) | 36,218 B | 35,986 B | 36,182 B | 36,212 B | 512.0 B | 476.7 B | **6.44×** |
| `128d float16` | 19,456 B (19.0 KB) | 18,120 B (17.7 KB) | 18,108 B | 17,317 B | 18,074 B | 17,788 B | 256.0 B | 238.4 B | **12.88×** |
| `128d int8` | 10,032 B (9.8 KB) | 7,725 B (7.5 KB) | 7,713 B | 7,448 B | 7,669 B | 7,660 B | 132.0 B | 101.6 B | **30.22×** |
| `256d float32` | 77,824 B (76.0 KB) | 72,322 B (70.6 KB) | 72,310 B | 71,687 B | 72,228 B | 72,252 B | 1024.0 B | 951.6 B | **3.23×** |
| `256d float16` | 38,912 B (38.0 KB) | 36,060 B (35.2 KB) | 36,048 B | 34,441 B | 35,962 B | 35,312 B | 512.0 B | 474.5 B | **6.47×** |
| `256d int8` | 19,760 B (19.3 KB) | 14,887 B (14.5 KB) | 14,875 B | 14,412 B | 14,742 B | 14,740 B | 260.0 B | 195.9 B | **15.68×** |
| `512d float32` | 155,648 B (152.0 KB) | 144,967 B (141.6 KB) | 144,955 B | 143,281 B | 144,772 B | 144,348 B | 2048.0 B | 1907.5 B | **1.61×** |
| `512d float16` | 77,824 B (76.0 KB) | 72,111 B (70.4 KB) | 72,099 B | 68,875 B | 71,891 B | 70,704 B | 1024.0 B | 948.8 B | **3.24×** |
| `512d int8` | 39,216 B (38.3 KB) | 28,679 B (28.0 KB) | 28,667 B | 27,615 B | 28,157 B | 28,164 B | 516.0 B | 377.4 B | **8.14×** |
| `768d float32` | 233,472 B (228.0 KB) | 217,317 B (212.2 KB) | 217,305 B | 214,601 B | 217,071 B | 216,632 B | 3072.0 B | 2859.4 B | **1.07×** |
| `768d float16` | 116,736 B (114.0 KB) | 108,199 B (105.7 KB) | 108,187 B | 103,182 B | 107,853 B | 106,068 B | 1536.0 B | 1423.7 B | **2.16×** |
| `768d int8` | 58,672 B (57.3 KB) | 42,334 B (41.3 KB) | 42,322 B | 40,718 B | 41,285 B | 41,360 B | 772.0 B | 557.0 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 76 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 76 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 172,116 B (168.1 KB) | 100,130 B (97.8 KB) | 100,118 B | 94,283 B | 98,441 B | 96,808 B | 5.61× | 5.48 | 1.23 | 0.0027 | Sweep only |
| `128d float16` | 133,204 B (130.1 KB) | 63,919 B (62.4 KB) | 63,907 B | 57,990 B | 62,149 B | 59,812 B | 8.78× | 4.36 | 1.13 | 0.0030 | Yes |
| `128d int8` | 114,352 B (111.7 KB) | 43,628 B (42.6 KB) | 43,616 B | 37,725 B | 41,930 B | 39,956 B | 12.86× | 3.90 | 1.12 | 0.0027 | Yes |
| `256d float32` | 249,940 B (244.1 KB) | 172,345 B (168.3 KB) | 172,333 B | 166,054 B | 170,877 B | 169,028 B | 3.26× | 7.78 | 1.53 | 0.0030 | Sweep only |
| `256d float16` | 172,116 B (168.1 KB) | 99,830 B (97.5 KB) | 99,818 B | 93,313 B | 98,156 B | 94,880 B | 5.62× | 5.43 | 1.27 | 0.0031 | Yes |
| `256d int8` | 133,808 B (130.7 KB) | 58,270 B (56.9 KB) | 58,258 B | 52,171 B | 56,837 B | 54,464 B | 9.63× | 4.41 | 1.26 | 0.0030 | Yes |
| `512d float32` | 405,588 B (396.1 KB) | 317,643 B (310.2 KB) | 317,631 B | 309,412 B | 316,658 B | 312,956 B | 1.77× | 12.23 | 2.06 | 0.0036 | Sweep only |
| `512d float16` | 249,940 B (244.1 KB) | 171,934 B (167.9 KB) | 171,922 B | 160,537 B | 170,302 B | 165,572 B | 3.26× | 7.52 | 1.61 | 0.0036 | Yes |
| `512d int8` | 172,720 B (168.7 KB) | 86,392 B (84.4 KB) | 86,380 B | 79,447 B | 85,049 B | 81,984 B | 6.50× | 5.38 | 1.48 | 0.0036 | Yes |
| `768d float32` | 561,236 B (548.1 KB) | 462,281 B (451.4 KB) | 462,269 B | 451,991 B | 461,862 B | 457,104 B | 1.21× | 16.80 | 2.61 | 0.0048 | Yes |
| `768d float16` | 327,764 B (320.1 KB) | 243,934 B (238.2 KB) | 243,922 B | 229,228 B | 242,458 B | 236,188 B | 2.30× | 9.67 | 1.92 | 0.0042 | Yes |
| `768d int8` | 211,632 B (206.7 KB) | 114,203 B (111.5 KB) | 114,191 B | 106,452 B | 113,198 B | 109,080 B | 4.91× | 6.29 | 1.69 | 0.0047 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 69.7% | 61.6% | 0.9931 | 0.9265 | 0.0853 | 0.1607 |
| `128d float16` | 70.0% | 61.6% | 0.9931 | 0.9266 | 0.0853 | 0.1606 |
| `128d int8` | 68.7% | 61.3% | 0.9929 | 0.9258 | 0.0850 | 0.1606 |
| `256d float32` | 82.1% | 81.3% | 0.9980 | 0.9846 | 0.0172 | 0.0522 |
| `256d float16` | 82.1% | 81.3% | 0.9981 | 0.9846 | 0.0172 | 0.0522 |
| `256d int8` | 81.8% | 81.8% | 0.9981 | 0.9843 | 0.0169 | 0.0523 |
| `512d float32` | 92.6% | 92.4% | 0.9997 | 0.9967 | 0.0040 | 0.0159 |
| `512d float16` | 92.4% | 92.4% | 0.9997 | 0.9967 | 0.0040 | 0.0160 |
| `512d int8` | 92.9% | 92.4% | 0.9997 | 0.9965 | 0.0040 | 0.0160 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.4% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 76 Docs (Vec Gz) | 76 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 35.4 KB | 97.8 KB | 465.5 KB | 4.55 MB | ~12.6 MB |
| `128d float16` | 17.7 KB | 62.4 KB | 232.8 KB | 2.27 MB | ~8.0 MB |
| `128d int8` | 7.5 KB | 42.6 KB | 99.3 KB | 0.97 MB | ~5.5 MB |
| `256d float32` | 70.6 KB | 168.3 KB | 929.3 KB | 9.07 MB | ~21.6 MB |
| `256d float16` | 35.2 KB | 97.5 KB | 463.4 KB | 4.53 MB | ~12.5 MB |
| `256d int8` | 14.5 KB | 56.9 KB | 191.3 KB | 1.87 MB | ~7.3 MB |
| `512d float32` | 141.6 KB | 310.2 KB | 1862.8 KB | 18.19 MB | ~39.9 MB |
| `512d float16` | 70.4 KB | 167.9 KB | 926.6 KB | 9.05 MB | ~21.6 MB |
| `512d int8` | 28.0 KB | 84.4 KB | 368.5 KB | 3.60 MB | ~10.8 MB |
| `768d float32` | 212.2 KB | 451.4 KB | 2792.4 KB | 27.27 MB | ~58.0 MB |
| `768d float16` | 105.7 KB | 238.2 KB | 1390.3 KB | 13.58 MB | ~30.6 MB |
| `768d int8` | 41.3 KB | 111.5 KB | 544.0 KB | 5.31 MB | ~14.3 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `233,472` B (`768d fp32` raw) down to `14,887` B gzipped (`195.9` B/doc, **15.68×** reduction), and full 2-space BDVB bundle to `58,270` B (`56.9 KB`).
   - Preserves **81.8%** clustering Recall@5, **81.8%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9843` (`MAE = 0.0169`).
   - Scales cleanly to `191.3 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.26 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `28,679` B vectors-only gzip (`377.4` B/doc, **8.14×** compression) and `84.4 KB` full BDVB bundle.
   - Jumps to **92.9%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9965` (`MAE = 0.0040`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`28.0 KB` vs `70.4 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `7,725` B vectors-only gzip (`101.6` B/doc, **30.22×** compression; just `0.97 MB` for 10,000 docs) and `42.6 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.7%` Recall@5, yet keeps `NDCG@5 = 0.9929` and `Spearman ρ = 0.9258` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `58,270` B gzip vs `52,171` B brotli vs `56,837` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
