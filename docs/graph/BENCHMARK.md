# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `85` Org-roam notes (`3,570` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`261,120` B single-matrix raw; `634,888` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 85 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 43,520 B (42.5 KB) | 40,506 B (39.6 KB) | 40,494 B | 40,258 B | 40,469 B | 40,496 B | 512.0 B | 476.5 B | **6.45×** |
| `128d float16` | 21,760 B (21.2 KB) | 20,249 B (19.8 KB) | 20,237 B | 19,360 B | 20,204 B | 19,880 B | 256.0 B | 238.2 B | **12.90×** |
| `128d int8` | 11,220 B (11.0 KB) | 8,633 B (8.4 KB) | 8,621 B | 8,346 B | 8,568 B | 8,520 B | 132.0 B | 101.6 B | **30.25×** |
| `256d float32` | 87,040 B (85.0 KB) | 80,914 B (79.0 KB) | 80,902 B | 80,162 B | 80,791 B | 80,792 B | 1024.0 B | 951.9 B | **3.23×** |
| `256d float16` | 43,520 B (42.5 KB) | 40,317 B (39.4 KB) | 40,305 B | 38,518 B | 40,229 B | 39,492 B | 512.0 B | 474.3 B | **6.48×** |
| `256d int8` | 22,100 B (21.6 KB) | 16,665 B (16.3 KB) | 16,653 B | 16,128 B | 16,495 B | 16,476 B | 260.0 B | 196.1 B | **15.67×** |
| `512d float32` | 174,080 B (170.0 KB) | 162,143 B (158.3 KB) | 162,131 B | 160,247 B | 161,904 B | 161,428 B | 2048.0 B | 1907.6 B | **1.61×** |
| `512d float16` | 87,040 B (85.0 KB) | 80,677 B (78.8 KB) | 80,665 B | 77,028 B | 80,386 B | 79,064 B | 1024.0 B | 949.1 B | **3.24×** |
| `512d int8` | 43,860 B (42.8 KB) | 32,107 B (31.4 KB) | 32,095 B | 30,913 B | 31,506 B | 31,512 B | 516.0 B | 377.7 B | **8.13×** |
| `768d float32` | 261,120 B (255.0 KB) | 242,980 B (237.3 KB) | 242,968 B | 239,991 B | 242,738 B | 242,224 B | 3072.0 B | 2858.6 B | **1.07×** |
| `768d float16` | 130,560 B (127.5 KB) | 120,915 B (118.1 KB) | 120,903 B | 115,369 B | 120,608 B | 118,592 B | 1536.0 B | 1422.5 B | **2.16×** |
| `768d int8` | 65,620 B (64.1 KB) | 47,408 B (46.3 KB) | 47,396 B | 45,565 B | 46,260 B | 46,300 B | 772.0 B | 557.7 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 85 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 85 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 199,688 B (195.0 KB) | 114,395 B (111.7 KB) | 114,383 B | 106,850 B | 111,495 B | 109,476 B | 5.55× | 9.13 | 2.04 | 0.0035 | Sweep only |
| `128d float16` | 156,168 B (152.5 KB) | 73,855 B (72.1 KB) | 73,843 B | 66,400 B | 70,881 B | 68,208 B | 8.60× | 7.41 | 1.89 | 0.0036 | Yes |
| `128d int8` | 135,084 B (131.9 KB) | 51,284 B (50.1 KB) | 51,272 B | 43,624 B | 48,169 B | 45,960 B | 12.38× | 6.63 | 1.90 | 0.0036 | Yes |
| `256d float32` | 286,728 B (280.0 KB) | 195,158 B (190.6 KB) | 195,146 B | 187,128 B | 192,628 B | 190,384 B | 3.25× | 13.17 | 2.49 | 0.0043 | Sweep only |
| `256d float16` | 199,688 B (195.0 KB) | 114,073 B (111.4 KB) | 114,061 B | 105,751 B | 111,128 B | 107,436 B | 5.57× | 9.12 | 2.15 | 0.0044 | Yes |
| `256d int8` | 156,844 B (153.2 KB) | 67,716 B (66.1 KB) | 67,704 B | 59,729 B | 64,674 B | 62,204 B | 9.38× | 7.43 | 2.06 | 0.0043 | Yes |
| `512d float32` | 460,808 B (450.0 KB) | 357,671 B (349.3 KB) | 357,659 B | 347,425 B | 355,632 B | 351,500 B | 1.78× | 19.84 | 3.28 | 0.0049 | Sweep only |
| `512d float16` | 286,728 B (280.0 KB) | 194,678 B (190.1 KB) | 194,666 B | 180,957 B | 191,877 B | 186,472 B | 3.26× | 12.42 | 2.61 | 0.0056 | Yes |
| `512d int8` | 200,364 B (195.7 KB) | 99,258 B (96.9 KB) | 99,246 B | 90,240 B | 96,433 B | 93,032 B | 6.40× | 8.93 | 2.38 | 0.0050 | Yes |
| `768d float32` | 634,888 B (620.0 KB) | 519,349 B (507.2 KB) | 519,337 B | 506,915 B | 517,984 B | 512,796 B | 1.22× | 27.00 | 4.14 | 0.0059 | Yes |
| `768d float16` | 373,768 B (365.0 KB) | 275,210 B (268.8 KB) | 275,198 B | 257,682 B | 272,578 B | 265,408 B | 2.31× | 15.75 | 3.12 | 0.0059 | Yes |
| `768d int8` | 243,884 B (238.2 KB) | 130,466 B (127.4 KB) | 130,454 B | 120,552 B | 127,654 B | 123,352 B | 4.87× | 10.41 | 2.71 | 0.0059 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 69.9% | 60.0% | 0.9928 | 0.9244 | 0.0864 | 0.1607 |
| `128d float16` | 69.9% | 60.0% | 0.9929 | 0.9245 | 0.0864 | 0.1606 |
| `128d int8` | 68.7% | 59.8% | 0.9925 | 0.9240 | 0.0861 | 0.1606 |
| `256d float32` | 82.3% | 79.5% | 0.9979 | 0.9829 | 0.0180 | 0.0527 |
| `256d float16` | 82.3% | 79.5% | 0.9980 | 0.9829 | 0.0180 | 0.0527 |
| `256d int8` | 81.9% | 79.5% | 0.9980 | 0.9825 | 0.0177 | 0.0524 |
| `512d float32` | 92.7% | 92.9% | 0.9997 | 0.9964 | 0.0041 | 0.0169 |
| `512d float16` | 92.5% | 92.9% | 0.9997 | 0.9964 | 0.0041 | 0.0169 |
| `512d int8` | 92.9% | 92.7% | 0.9998 | 0.9961 | 0.0041 | 0.0166 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.4% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 85 Docs (Vec Gz) | 85 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 39.6 KB | 111.7 KB | 465.4 KB | 4.54 MB | ~12.8 MB |
| `128d float16` | 19.8 KB | 72.1 KB | 232.6 KB | 2.27 MB | ~8.3 MB |
| `128d int8` | 8.4 KB | 50.1 KB | 99.2 KB | 0.97 MB | ~5.8 MB |
| `256d float32` | 79.0 KB | 190.6 KB | 929.6 KB | 9.08 MB | ~21.9 MB |
| `256d float16` | 39.4 KB | 111.4 KB | 463.2 KB | 4.52 MB | ~12.8 MB |
| `256d int8` | 16.3 KB | 66.1 KB | 191.5 KB | 1.87 MB | ~7.6 MB |
| `512d float32` | 158.3 KB | 349.3 KB | 1862.9 KB | 18.19 MB | ~40.1 MB |
| `512d float16` | 78.8 KB | 190.1 KB | 926.9 KB | 9.05 MB | ~21.8 MB |
| `512d int8` | 31.4 KB | 96.9 KB | 368.9 KB | 3.60 MB | ~11.1 MB |
| `768d float32` | 237.3 KB | 507.2 KB | 2791.6 KB | 27.26 MB | ~58.3 MB |
| `768d float16` | 118.1 KB | 268.8 KB | 1389.2 KB | 13.57 MB | ~30.9 MB |
| `768d int8` | 46.3 KB | 127.4 KB | 544.7 KB | 5.32 MB | ~14.6 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `261,120` B (`768d fp32` raw) down to `16,665` B gzipped (`196.1` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `67,716` B (`66.1 KB`).
   - Preserves **81.9%** clustering Recall@5, **79.5%** search Recall@5, `NDCG@5 = 0.9980`, and `Spearman ρ = 0.9825` (`MAE = 0.0177`).
   - Scales cleanly to `191.5 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~2.06 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `32,107` B vectors-only gzip (`377.7` B/doc, **8.13×** compression) and `96.9 KB` full BDVB bundle.
   - Jumps to **92.9%** Recall@5, `NDCG@5 = 0.9998`, and `Spearman ρ = 0.9961` (`MAE = 0.0041`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`31.4 KB` vs `78.8 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,633` B vectors-only gzip (`101.6` B/doc, **30.25×** compression; just `0.97 MB` for 10,000 docs) and `50.1 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.7%` Recall@5, yet keeps `NDCG@5 = 0.9925` and `Spearman ρ = 0.9240` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `67,716` B gzip vs `59,729` B brotli vs `64,674` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
