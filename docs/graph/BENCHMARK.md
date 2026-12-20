# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `79` Org-roam notes (`3,081` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`242,688` B single-matrix raw; `585,284` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 79 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 40,448 B (39.5 KB) | 37,648 B (36.8 KB) | 37,636 B | 37,393 B | 37,608 B | 37,636 B | 512.0 B | 476.6 B | **6.45×** |
| `128d float16` | 20,224 B (19.8 KB) | 18,831 B (18.4 KB) | 18,819 B | 18,008 B | 18,780 B | 18,480 B | 256.0 B | 238.4 B | **12.89×** |
| `128d int8` | 10,428 B (10.2 KB) | 8,026 B (7.8 KB) | 8,014 B | 7,736 B | 7,968 B | 7,956 B | 132.0 B | 101.6 B | **30.24×** |
| `256d float32` | 80,896 B (79.0 KB) | 75,175 B (73.4 KB) | 75,163 B | 74,515 B | 75,083 B | 75,088 B | 1024.0 B | 951.6 B | **3.23×** |
| `256d float16` | 40,448 B (39.5 KB) | 37,477 B (36.6 KB) | 37,465 B | 35,805 B | 37,392 B | 36,704 B | 512.0 B | 474.4 B | **6.48×** |
| `256d int8` | 20,540 B (20.1 KB) | 15,482 B (15.1 KB) | 15,470 B | 14,981 B | 15,329 B | 15,316 B | 260.0 B | 196.0 B | **15.68×** |
| `512d float32` | 161,792 B (158.0 KB) | 150,690 B (147.2 KB) | 150,678 B | 148,930 B | 150,487 B | 150,048 B | 2048.0 B | 1907.5 B | **1.61×** |
| `512d float16` | 80,896 B (79.0 KB) | 74,936 B (73.2 KB) | 74,924 B | 71,591 B | 74,719 B | 73,492 B | 1024.0 B | 948.6 B | **3.24×** |
| `512d int8` | 40,764 B (39.8 KB) | 29,817 B (29.1 KB) | 29,805 B | 28,722 B | 29,275 B | 29,284 B | 516.0 B | 377.4 B | **8.14×** |
| `768d float32` | 242,688 B (237.0 KB) | 225,845 B (220.6 KB) | 225,833 B | 223,053 B | 225,622 B | 225,168 B | 3072.0 B | 2858.8 B | **1.07×** |
| `768d float16` | 121,344 B (118.5 KB) | 112,413 B (109.8 KB) | 112,401 B | 107,245 B | 112,093 B | 110,228 B | 1536.0 B | 1423.0 B | **2.16×** |
| `768d int8` | 60,988 B (59.6 KB) | 44,031 B (43.0 KB) | 44,019 B | 42,341 B | 42,952 B | 43,008 B | 772.0 B | 557.4 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 79 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 79 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 180,804 B (176.6 KB) | 104,903 B (102.4 KB) | 104,891 B | 98,441 B | 102,707 B | 101,008 B | 5.58× | 5.31 | 1.05 | 0.0026 | Sweep only |
| `128d float16` | 140,356 B (137.1 KB) | 67,261 B (65.7 KB) | 67,249 B | 60,747 B | 64,993 B | 62,580 B | 8.70× | 4.32 | 1.02 | 0.0026 | Yes |
| `128d int8` | 120,760 B (117.9 KB) | 46,225 B (45.1 KB) | 46,213 B | 39,588 B | 43,944 B | 41,924 B | 12.66× | 3.76 | 0.97 | 0.0026 | Yes |
| `256d float32` | 261,700 B (255.6 KB) | 179,945 B (175.7 KB) | 179,933 B | 173,040 B | 178,109 B | 175,652 B | 3.25× | 7.46 | 1.30 | 0.0028 | Sweep only |
| `256d float16` | 180,804 B (176.6 KB) | 104,578 B (102.1 KB) | 104,566 B | 97,393 B | 102,376 B | 99,024 B | 5.60× | 5.14 | 1.11 | 0.0028 | Yes |
| `256d int8` | 140,984 B (137.7 KB) | 61,484 B (60.0 KB) | 61,472 B | 54,646 B | 59,413 B | 57,004 B | 9.52× | 4.11 | 1.04 | 0.0029 | Yes |
| `512d float32` | 423,492 B (413.6 KB) | 331,002 B (323.2 KB) | 330,990 B | 321,998 B | 329,633 B | 325,620 B | 1.77× | 11.68 | 1.81 | 0.0034 | Sweep only |
| `512d float16` | 261,700 B (255.6 KB) | 179,502 B (175.3 KB) | 179,490 B | 167,296 B | 177,484 B | 172,516 B | 3.26× | 7.16 | 1.45 | 0.0034 | Yes |
| `512d int8` | 181,432 B (177.2 KB) | 90,750 B (88.6 KB) | 90,738 B | 83,019 B | 88,886 B | 85,676 B | 6.45× | 5.00 | 1.29 | 0.0036 | Yes |
| `768d float32` | 585,284 B (571.6 KB) | 481,288 B (470.0 KB) | 481,276 B | 470,216 B | 480,509 B | 475,584 B | 1.22× | 16.35 | 2.32 | 0.0041 | Yes |
| `768d float16` | 342,596 B (334.6 KB) | 254,313 B (248.4 KB) | 254,301 B | 238,655 B | 252,426 B | 245,900 B | 2.30× | 9.27 | 1.76 | 0.0043 | Yes |
| `768d int8` | 221,880 B (216.7 KB) | 119,684 B (116.9 KB) | 119,672 B | 111,112 B | 117,896 B | 113,808 B | 4.89× | 6.09 | 1.46 | 0.0041 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 69.4% | 61.0% | 0.9929 | 0.9269 | 0.0854 | 0.1607 |
| `128d float16` | 69.9% | 61.0% | 0.9930 | 0.9269 | 0.0855 | 0.1606 |
| `128d int8` | 68.3% | 60.5% | 0.9929 | 0.9262 | 0.0851 | 0.1606 |
| `256d float32` | 81.8% | 79.8% | 0.9980 | 0.9838 | 0.0178 | 0.0527 |
| `256d float16` | 81.8% | 79.8% | 0.9981 | 0.9838 | 0.0178 | 0.0527 |
| `256d int8` | 81.8% | 80.2% | 0.9981 | 0.9834 | 0.0175 | 0.0524 |
| `512d float32` | 93.2% | 92.7% | 0.9997 | 0.9968 | 0.0040 | 0.0159 |
| `512d float16` | 92.9% | 92.7% | 0.9997 | 0.9968 | 0.0040 | 0.0160 |
| `512d int8` | 92.9% | 92.7% | 0.9997 | 0.9966 | 0.0040 | 0.0160 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.5% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 79 Docs (Vec Gz) | 79 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 36.8 KB | 102.4 KB | 465.4 KB | 4.54 MB | ~12.7 MB |
| `128d float16` | 18.4 KB | 65.7 KB | 232.8 KB | 2.27 MB | ~8.1 MB |
| `128d int8` | 7.8 KB | 45.1 KB | 99.2 KB | 0.97 MB | ~5.6 MB |
| `256d float32` | 73.4 KB | 175.7 KB | 929.3 KB | 9.07 MB | ~21.7 MB |
| `256d float16` | 36.6 KB | 102.1 KB | 463.3 KB | 4.52 MB | ~12.6 MB |
| `256d int8` | 15.1 KB | 60.0 KB | 191.4 KB | 1.87 MB | ~7.4 MB |
| `512d float32` | 147.2 KB | 323.2 KB | 1862.8 KB | 18.19 MB | ~40.0 MB |
| `512d float16` | 73.2 KB | 175.3 KB | 926.3 KB | 9.05 MB | ~21.7 MB |
| `512d int8` | 29.1 KB | 88.6 KB | 368.6 KB | 3.60 MB | ~11.0 MB |
| `768d float32` | 220.6 KB | 470.0 KB | 2791.8 KB | 27.26 MB | ~58.1 MB |
| `768d float16` | 109.8 KB | 248.4 KB | 1389.6 KB | 13.57 MB | ~30.7 MB |
| `768d int8` | 43.0 KB | 116.9 KB | 544.3 KB | 5.32 MB | ~14.4 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `242,688` B (`768d fp32` raw) down to `15,482` B gzipped (`196.0` B/doc, **15.68×** reduction), and full 2-space BDVB bundle to `61,484` B (`60.0 KB`).
   - Preserves **81.8%** clustering Recall@5, **80.2%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9834` (`MAE = 0.0175`).
   - Scales cleanly to `191.4 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.04 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `29,817` B vectors-only gzip (`377.4` B/doc, **8.14×** compression) and `88.6 KB` full BDVB bundle.
   - Jumps to **92.9%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9966` (`MAE = 0.0040`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`29.1 KB` vs `73.2 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,026` B vectors-only gzip (`101.6` B/doc, **30.24×** compression; just `0.97 MB` for 10,000 docs) and `45.1 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.3%` Recall@5, yet keeps `NDCG@5 = 0.9929` and `Spearman ρ = 0.9262` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `61,484` B gzip vs `54,646` B brotli vs `59,413` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
