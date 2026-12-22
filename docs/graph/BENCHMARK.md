# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `81` Org-roam notes (`3,240` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`248,832` B single-matrix raw; `601,344` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 81 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 41,472 B (40.5 KB) | 38,600 B (37.7 KB) | 38,588 B | 38,341 B | 38,560 B | 38,584 B | 512.0 B | 476.5 B | **6.45×** |
| `128d float16` | 20,736 B (20.2 KB) | 19,302 B (18.8 KB) | 19,290 B | 18,457 B | 19,249 B | 18,940 B | 256.0 B | 238.3 B | **12.89×** |
| `128d int8` | 10,692 B (10.4 KB) | 8,227 B (8.0 KB) | 8,215 B | 7,932 B | 8,169 B | 8,156 B | 132.0 B | 101.6 B | **30.25×** |
| `256d float32` | 82,944 B (81.0 KB) | 77,128 B (75.3 KB) | 77,116 B | 76,375 B | 76,990 B | 76,980 B | 1024.0 B | 952.2 B | **3.23×** |
| `256d float16` | 41,472 B (40.5 KB) | 38,426 B (37.5 KB) | 38,414 B | 36,709 B | 38,343 B | 37,636 B | 512.0 B | 474.4 B | **6.48×** |
| `256d int8` | 21,060 B (20.6 KB) | 15,879 B (15.5 KB) | 15,867 B | 15,361 B | 15,714 B | 15,704 B | 260.0 B | 196.0 B | **15.67×** |
| `512d float32` | 165,888 B (162.0 KB) | 154,556 B (150.9 KB) | 154,544 B | 152,699 B | 154,298 B | 153,844 B | 2048.0 B | 1908.1 B | **1.61×** |
| `512d float16` | 82,944 B (81.0 KB) | 76,867 B (75.1 KB) | 76,855 B | 73,397 B | 76,603 B | 75,348 B | 1024.0 B | 949.0 B | **3.24×** |
| `512d int8` | 41,796 B (40.8 KB) | 30,584 B (29.9 KB) | 30,572 B | 29,448 B | 30,025 B | 30,024 B | 516.0 B | 377.6 B | **8.14×** |
| `768d float32` | 248,832 B (243.0 KB) | 231,593 B (226.2 KB) | 231,581 B | 228,700 B | 231,328 B | 230,868 B | 3072.0 B | 2859.2 B | **1.07×** |
| `768d float16` | 124,416 B (121.5 KB) | 115,251 B (112.5 KB) | 115,239 B | 109,955 B | 114,931 B | 113,020 B | 1536.0 B | 1422.8 B | **2.16×** |
| `768d int8` | 62,532 B (61.1 KB) | 45,158 B (44.1 KB) | 45,146 B | 43,420 B | 44,056 B | 44,116 B | 772.0 B | 557.5 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 81 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 81 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 186,624 B (182.2 KB) | 107,974 B (105.4 KB) | 107,962 B | 101,063 B | 105,565 B | 103,672 B | 5.57× | 7.16 | 1.50 | 0.0038 | Sweep only |
| `128d float16` | 145,152 B (141.8 KB) | 69,355 B (67.7 KB) | 69,343 B | 62,503 B | 66,843 B | 64,324 B | 8.67× | 5.77 | 1.39 | 0.0037 | Yes |
| `128d int8` | 125,060 B (122.1 KB) | 47,830 B (46.7 KB) | 47,818 B | 40,918 B | 45,276 B | 43,164 B | 12.57× | 5.16 | 1.38 | 0.0038 | Yes |
| `256d float32` | 269,568 B (263.2 KB) | 184,959 B (180.6 KB) | 184,947 B | 177,639 B | 182,861 B | 180,384 B | 3.25× | 9.97 | 1.80 | 0.0042 | Sweep only |
| `256d float16` | 186,624 B (182.2 KB) | 107,703 B (105.2 KB) | 107,691 B | 100,046 B | 105,194 B | 101,724 B | 5.58× | 7.13 | 1.58 | 0.0042 | Yes |
| `256d int8` | 145,796 B (142.4 KB) | 63,474 B (62.0 KB) | 63,462 B | 56,209 B | 60,969 B | 58,624 B | 9.47× | 5.72 | 1.48 | 0.0042 | Yes |
| `512d float32` | 435,456 B (425.2 KB) | 339,798 B (331.8 KB) | 339,786 B | 330,381 B | 338,181 B | 334,164 B | 1.77× | 15.38 | 2.40 | 0.0051 | Sweep only |
| `512d float16` | 269,568 B (263.2 KB) | 184,523 B (180.2 KB) | 184,511 B | 171,727 B | 182,129 B | 177,044 B | 3.26× | 9.73 | 2.00 | 0.0051 | Yes |
| `512d int8` | 187,268 B (182.9 KB) | 93,515 B (91.3 KB) | 93,503 B | 85,335 B | 91,370 B | 88,004 B | 6.43× | 6.99 | 1.75 | 0.0051 | Yes |
| `768d float32` | 601,344 B (587.2 KB) | 493,923 B (482.3 KB) | 493,911 B | 482,352 B | 492,911 B | 488,096 B | 1.22× | 20.96 | 2.97 | 0.0056 | Yes |
| `768d float16` | 352,512 B (344.2 KB) | 261,230 B (255.1 KB) | 261,218 B | 244,875 B | 259,017 B | 252,304 B | 2.30× | 12.36 | 2.38 | 0.0059 | Yes |
| `768d int8` | 228,740 B (223.4 KB) | 123,179 B (120.3 KB) | 123,167 B | 114,146 B | 121,108 B | 116,916 B | 4.88× | 8.03 | 1.95 | 0.0057 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 70.9% | 60.7% | 0.9931 | 0.9264 | 0.0857 | 0.1607 |
| `128d float16` | 70.9% | 60.7% | 0.9932 | 0.9265 | 0.0857 | 0.1606 |
| `128d int8` | 69.6% | 60.5% | 0.9930 | 0.9258 | 0.0854 | 0.1606 |
| `256d float32` | 82.2% | 79.5% | 0.9981 | 0.9833 | 0.0180 | 0.0527 |
| `256d float16` | 82.0% | 79.5% | 0.9981 | 0.9833 | 0.0180 | 0.0527 |
| `256d int8` | 82.0% | 80.0% | 0.9981 | 0.9830 | 0.0177 | 0.0524 |
| `512d float32` | 93.1% | 92.3% | 0.9997 | 0.9966 | 0.0041 | 0.0169 |
| `512d float16` | 92.8% | 92.3% | 0.9997 | 0.9966 | 0.0041 | 0.0169 |
| `512d int8` | 93.1% | 92.1% | 0.9997 | 0.9964 | 0.0041 | 0.0166 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.5% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 81 Docs (Vec Gz) | 81 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 37.7 KB | 105.4 KB | 465.4 KB | 4.54 MB | ~12.7 MB |
| `128d float16` | 18.8 KB | 67.7 KB | 232.7 KB | 2.27 MB | ~8.2 MB |
| `128d int8` | 8.0 KB | 46.7 KB | 99.2 KB | 0.97 MB | ~5.6 MB |
| `256d float32` | 75.3 KB | 180.6 KB | 929.9 KB | 9.08 MB | ~21.8 MB |
| `256d float16` | 37.5 KB | 105.2 KB | 463.3 KB | 4.52 MB | ~12.7 MB |
| `256d int8` | 15.5 KB | 62.0 KB | 191.4 KB | 1.87 MB | ~7.5 MB |
| `512d float32` | 150.9 KB | 331.8 KB | 1863.4 KB | 18.20 MB | ~40.0 MB |
| `512d float16` | 75.1 KB | 180.2 KB | 926.7 KB | 9.05 MB | ~21.7 MB |
| `512d int8` | 29.9 KB | 91.3 KB | 368.7 KB | 3.60 MB | ~11.0 MB |
| `768d float32` | 226.2 KB | 482.3 KB | 2792.2 KB | 27.27 MB | ~58.2 MB |
| `768d float16` | 112.5 KB | 255.1 KB | 1389.5 KB | 13.57 MB | ~30.8 MB |
| `768d int8` | 44.1 KB | 120.3 KB | 544.4 KB | 5.32 MB | ~14.5 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `248,832` B (`768d fp32` raw) down to `15,879` B gzipped (`196.0` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `63,474` B (`62.0 KB`).
   - Preserves **82.0%** clustering Recall@5, **80.0%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9830` (`MAE = 0.0177`).
   - Scales cleanly to `191.4 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.48 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `30,584` B vectors-only gzip (`377.6` B/doc, **8.14×** compression) and `91.3 KB` full BDVB bundle.
   - Jumps to **93.1%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9964` (`MAE = 0.0041`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`29.9 KB` vs `75.1 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,227` B vectors-only gzip (`101.6` B/doc, **30.25×** compression; just `0.97 MB` for 10,000 docs) and `46.7 KB` full BDVB bundle.
   - Trades top-5 exact match down to `69.6%` Recall@5, yet keeps `NDCG@5 = 0.9930` and `Spearman ρ = 0.9258` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `63,474` B gzip vs `56,209` B brotli vs `60,969` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
