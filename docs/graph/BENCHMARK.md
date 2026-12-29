# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `85` Org-roam notes (`3,570` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`261,120` B single-matrix raw; `634,892` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 85 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 43,520 B (42.5 KB) | 40,508 B (39.6 KB) | 40,496 B | 40,246 B | 40,464 B | 40,496 B | 512.0 B | 476.6 B | **6.45×** |
| `128d float16` | 21,760 B (21.2 KB) | 20,253 B (19.8 KB) | 20,241 B | 19,372 B | 20,205 B | 19,880 B | 256.0 B | 238.3 B | **12.89×** |
| `128d int8` | 11,220 B (11.0 KB) | 8,638 B (8.4 KB) | 8,626 B | 8,324 B | 8,575 B | 8,524 B | 132.0 B | 101.6 B | **30.23×** |
| `256d float32` | 87,040 B (85.0 KB) | 80,915 B (79.0 KB) | 80,903 B | 80,154 B | 80,787 B | 80,780 B | 1024.0 B | 951.9 B | **3.23×** |
| `256d float16` | 43,520 B (42.5 KB) | 40,321 B (39.4 KB) | 40,309 B | 38,511 B | 40,237 B | 39,484 B | 512.0 B | 474.4 B | **6.48×** |
| `256d int8` | 22,100 B (21.6 KB) | 16,665 B (16.3 KB) | 16,653 B | 16,126 B | 16,496 B | 16,476 B | 260.0 B | 196.1 B | **15.67×** |
| `512d float32` | 174,080 B (170.0 KB) | 162,150 B (158.3 KB) | 162,138 B | 160,229 B | 161,914 B | 161,448 B | 2048.0 B | 1907.7 B | **1.61×** |
| `512d float16` | 87,040 B (85.0 KB) | 80,677 B (78.8 KB) | 80,665 B | 77,029 B | 80,390 B | 79,068 B | 1024.0 B | 949.1 B | **3.24×** |
| `512d int8` | 43,860 B (42.8 KB) | 32,114 B (31.4 KB) | 32,102 B | 30,915 B | 31,526 B | 31,516 B | 516.0 B | 377.8 B | **8.13×** |
| `768d float32` | 261,120 B (255.0 KB) | 242,974 B (237.3 KB) | 242,962 B | 239,988 B | 242,730 B | 242,220 B | 3072.0 B | 2858.5 B | **1.07×** |
| `768d float16` | 130,560 B (127.5 KB) | 120,912 B (118.1 KB) | 120,900 B | 115,374 B | 120,599 B | 118,584 B | 1536.0 B | 1422.5 B | **2.16×** |
| `768d int8` | 65,620 B (64.1 KB) | 47,414 B (46.3 KB) | 47,402 B | 45,569 B | 46,260 B | 46,308 B | 772.0 B | 557.8 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 85 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 85 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 199,692 B (195.0 KB) | 114,391 B (111.7 KB) | 114,379 B | 106,879 B | 111,463 B | 109,508 B | 5.55× | 7.56 | 1.74 | 0.0030 | Sweep only |
| `128d float16` | 156,172 B (152.5 KB) | 73,859 B (72.1 KB) | 73,847 B | 66,413 B | 70,838 B | 68,188 B | 8.60× | 6.11 | 1.60 | 0.0030 | Yes |
| `128d int8` | 135,088 B (131.9 KB) | 51,284 B (50.1 KB) | 51,272 B | 43,632 B | 48,207 B | 45,952 B | 12.38× | 5.47 | 1.59 | 0.0028 | Yes |
| `256d float32` | 286,732 B (280.0 KB) | 195,156 B (190.6 KB) | 195,144 B | 187,146 B | 192,579 B | 190,396 B | 3.25× | 10.54 | 2.10 | 0.0036 | Sweep only |
| `256d float16` | 199,692 B (195.0 KB) | 114,074 B (111.4 KB) | 114,062 B | 105,816 B | 111,086 B | 107,420 B | 5.57× | 7.47 | 1.60 | 0.0029 | Yes |
| `256d int8` | 156,848 B (153.2 KB) | 67,718 B (66.1 KB) | 67,706 B | 59,768 B | 64,694 B | 62,180 B | 9.38× | 5.37 | 1.53 | 0.0031 | Yes |
| `512d float32` | 460,812 B (450.0 KB) | 357,668 B (349.3 KB) | 357,656 B | 347,421 B | 355,613 B | 351,276 B | 1.78× | 14.33 | 2.79 | 0.0041 | Sweep only |
| `512d float16` | 286,732 B (280.0 KB) | 194,676 B (190.1 KB) | 194,664 B | 180,986 B | 191,867 B | 186,480 B | 3.26× | 8.92 | 1.95 | 0.0036 | Yes |
| `512d int8` | 200,368 B (195.7 KB) | 99,261 B (96.9 KB) | 99,249 B | 90,342 B | 96,487 B | 93,040 B | 6.40× | 6.50 | 1.83 | 0.0036 | Yes |
| `768d float32` | 634,892 B (620.0 KB) | 519,342 B (507.2 KB) | 519,330 B | 506,911 B | 517,890 B | 512,752 B | 1.22× | 19.51 | 3.27 | 0.0049 | Yes |
| `768d float16` | 373,772 B (365.0 KB) | 275,217 B (268.8 KB) | 275,205 B | 257,690 B | 272,504 B | 265,408 B | 2.31× | 11.84 | 2.31 | 0.0050 | Yes |
| `768d int8` | 243,888 B (238.2 KB) | 130,467 B (127.4 KB) | 130,455 B | 120,599 B | 127,670 B | 123,356 B | 4.87× | 7.52 | 2.03 | 0.0043 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 69.7% | 60.5% | 0.9926 | 0.9240 | 0.0864 | 0.1607 |
| `128d float16` | 69.7% | 60.5% | 0.9927 | 0.9240 | 0.0864 | 0.1606 |
| `128d int8` | 68.7% | 60.2% | 0.9925 | 0.9235 | 0.0861 | 0.1606 |
| `256d float32` | 82.3% | 79.8% | 0.9980 | 0.9827 | 0.0181 | 0.0527 |
| `256d float16` | 82.3% | 79.8% | 0.9980 | 0.9827 | 0.0181 | 0.0527 |
| `256d int8` | 81.9% | 79.8% | 0.9980 | 0.9823 | 0.0178 | 0.0524 |
| `512d float32` | 92.7% | 92.9% | 0.9997 | 0.9963 | 0.0041 | 0.0169 |
| `512d float16` | 92.5% | 92.9% | 0.9997 | 0.9963 | 0.0041 | 0.0169 |
| `512d int8` | 92.9% | 92.9% | 0.9998 | 0.9961 | 0.0041 | 0.0166 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.6% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 85 Docs (Vec Gz) | 85 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 39.6 KB | 111.7 KB | 465.4 KB | 4.54 MB | ~12.8 MB |
| `128d float16` | 19.8 KB | 72.1 KB | 232.7 KB | 2.27 MB | ~8.3 MB |
| `128d int8` | 8.4 KB | 50.1 KB | 99.2 KB | 0.97 MB | ~5.8 MB |
| `256d float32` | 79.0 KB | 190.6 KB | 929.6 KB | 9.08 MB | ~21.9 MB |
| `256d float16` | 39.4 KB | 111.4 KB | 463.2 KB | 4.52 MB | ~12.8 MB |
| `256d int8` | 16.3 KB | 66.1 KB | 191.5 KB | 1.87 MB | ~7.6 MB |
| `512d float32` | 158.3 KB | 349.3 KB | 1862.9 KB | 18.19 MB | ~40.1 MB |
| `512d float16` | 78.8 KB | 190.1 KB | 926.9 KB | 9.05 MB | ~21.8 MB |
| `512d int8` | 31.4 KB | 96.9 KB | 369.0 KB | 3.60 MB | ~11.1 MB |
| `768d float32` | 237.3 KB | 507.2 KB | 2791.5 KB | 27.26 MB | ~58.3 MB |
| `768d float16` | 118.1 KB | 268.8 KB | 1389.2 KB | 13.57 MB | ~30.9 MB |
| `768d int8` | 46.3 KB | 127.4 KB | 544.7 KB | 5.32 MB | ~14.6 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `261,120` B (`768d fp32` raw) down to `16,665` B gzipped (`196.1` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `67,718` B (`66.1 KB`).
   - Preserves **81.9%** clustering Recall@5, **79.8%** search Recall@5, `NDCG@5 = 0.9980`, and `Spearman ρ = 0.9823` (`MAE = 0.0178`).
   - Scales cleanly to `191.5 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.53 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `32,114` B vectors-only gzip (`377.8` B/doc, **8.13×** compression) and `96.9 KB` full BDVB bundle.
   - Jumps to **92.9%** Recall@5, `NDCG@5 = 0.9998`, and `Spearman ρ = 0.9961` (`MAE = 0.0041`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`31.4 KB` vs `78.8 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,638` B vectors-only gzip (`101.6` B/doc, **30.23×** compression; just `0.97 MB` for 10,000 docs) and `50.1 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.7%` Recall@5, yet keeps `NDCG@5 = 0.9925` and `Spearman ρ = 0.9235` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `67,718` B gzip vs `59,768` B brotli vs `64,694` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
