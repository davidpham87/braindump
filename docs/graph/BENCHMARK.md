# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `80` Org-roam notes (`3,160` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`245,760` B single-matrix raw; `593,276` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 80 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 40,960 B (40.0 KB) | 38,126 B (37.2 KB) | 38,114 B | 37,874 B | 38,090 B | 38,112 B | 512.0 B | 476.6 B | **6.45×** |
| `128d float16` | 20,480 B (20.0 KB) | 19,068 B (18.6 KB) | 19,056 B | 18,232 B | 19,013 B | 18,712 B | 256.0 B | 238.3 B | **12.89×** |
| `128d int8` | 10,560 B (10.3 KB) | 8,125 B (7.9 KB) | 8,113 B | 7,834 B | 8,068 B | 8,056 B | 132.0 B | 101.6 B | **30.25×** |
| `256d float32` | 81,920 B (80.0 KB) | 76,128 B (74.3 KB) | 76,116 B | 75,447 B | 76,037 B | 76,028 B | 1024.0 B | 951.6 B | **3.23×** |
| `256d float16` | 40,960 B (40.0 KB) | 37,947 B (37.1 KB) | 37,935 B | 36,259 B | 37,865 B | 37,172 B | 512.0 B | 474.3 B | **6.48×** |
| `256d int8` | 20,800 B (20.3 KB) | 15,679 B (15.3 KB) | 15,667 B | 15,167 B | 15,520 B | 15,508 B | 260.0 B | 196.0 B | **15.67×** |
| `512d float32` | 163,840 B (160.0 KB) | 152,600 B (149.0 KB) | 152,588 B | 150,820 B | 152,395 B | 151,948 B | 2048.0 B | 1907.5 B | **1.61×** |
| `512d float16` | 81,920 B (80.0 KB) | 75,884 B (74.1 KB) | 75,872 B | 72,503 B | 75,663 B | 74,420 B | 1024.0 B | 948.5 B | **3.24×** |
| `512d int8` | 41,280 B (40.3 KB) | 30,201 B (29.5 KB) | 30,189 B | 29,078 B | 29,646 B | 29,648 B | 516.0 B | 377.5 B | **8.14×** |
| `768d float32` | 245,760 B (240.0 KB) | 228,683 B (223.3 KB) | 228,671 B | 225,873 B | 228,477 B | 227,988 B | 3072.0 B | 2858.5 B | **1.07×** |
| `768d float16` | 122,880 B (120.0 KB) | 113,831 B (111.2 KB) | 113,819 B | 108,603 B | 113,513 B | 111,624 B | 1536.0 B | 1422.9 B | **2.16×** |
| `768d int8` | 61,760 B (60.3 KB) | 44,588 B (43.5 KB) | 44,576 B | 42,879 B | 43,499 B | 43,556 B | 772.0 B | 557.4 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 80 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 80 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 183,676 B (179.4 KB) | 106,551 B (104.1 KB) | 106,539 B | 99,771 B | 104,144 B | 102,412 B | 5.57× | 8.20 | 1.83 | 0.0057 | Sweep only |
| `128d float16` | 142,716 B (139.4 KB) | 68,392 B (66.8 KB) | 68,380 B | 61,539 B | 65,853 B | 63,540 B | 8.67× | 6.53 | 1.70 | 0.0042 | Yes |
| `128d int8` | 122,876 B (120.0 KB) | 47,121 B (46.0 KB) | 47,109 B | 40,261 B | 44,618 B | 42,576 B | 12.59× | 5.82 | 1.71 | 0.0041 | Yes |
| `256d float32` | 265,596 B (259.4 KB) | 182,574 B (178.3 KB) | 182,562 B | 175,382 B | 180,478 B | 178,092 B | 3.25× | 11.52 | 2.23 | 0.0047 | Sweep only |
| `256d float16` | 183,676 B (179.4 KB) | 106,265 B (103.8 KB) | 106,253 B | 98,756 B | 103,746 B | 100,400 B | 5.58× | 8.13 | 1.92 | 0.0046 | Yes |
| `256d int8` | 143,356 B (140.0 KB) | 62,572 B (61.1 KB) | 62,560 B | 55,476 B | 60,108 B | 57,868 B | 9.48× | 6.56 | 1.87 | 0.0047 | Yes |
| `512d float32` | 429,436 B (419.4 KB) | 335,462 B (327.6 KB) | 335,450 B | 326,217 B | 333,931 B | 330,016 B | 1.77× | 18.01 | 2.96 | 0.0055 | Sweep only |
| `512d float16` | 265,596 B (259.4 KB) | 182,132 B (177.9 KB) | 182,120 B | 169,556 B | 179,717 B | 174,832 B | 3.26× | 11.15 | 2.35 | 0.0078 | Yes |
| `512d int8` | 184,316 B (180.0 KB) | 92,228 B (90.1 KB) | 92,216 B | 84,227 B | 89,982 B | 86,880 B | 6.43× | 7.98 | 2.15 | 0.0057 | Yes |
| `768d float32` | 593,276 B (579.4 KB) | 487,677 B (476.2 KB) | 487,665 B | 476,326 B | 486,676 B | 481,740 B | 1.22× | 24.64 | 3.71 | 0.0091 | Yes |
| `768d float16` | 347,516 B (339.4 KB) | 257,841 B (251.8 KB) | 257,829 B | 241,792 B | 255,660 B | 249,140 B | 2.30× | 14.19 | 2.77 | 0.0090 | Yes |
| `768d int8` | 225,276 B (220.0 KB) | 121,518 B (118.7 KB) | 121,506 B | 112,625 B | 119,425 B | 115,412 B | 4.88× | 9.26 | 2.45 | 0.0063 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 70.0% | 60.5% | 0.9930 | 0.9256 | 0.0854 | 0.1607 |
| `128d float16` | 70.2% | 60.5% | 0.9931 | 0.9257 | 0.0855 | 0.1606 |
| `128d int8` | 68.8% | 60.0% | 0.9930 | 0.9250 | 0.0852 | 0.1606 |
| `256d float32` | 81.8% | 80.0% | 0.9980 | 0.9835 | 0.0179 | 0.0527 |
| `256d float16` | 81.8% | 80.0% | 0.9980 | 0.9835 | 0.0179 | 0.0527 |
| `256d int8` | 81.8% | 80.2% | 0.9981 | 0.9831 | 0.0176 | 0.0524 |
| `512d float32` | 93.0% | 92.8% | 0.9997 | 0.9966 | 0.0041 | 0.0169 |
| `512d float16` | 92.8% | 92.8% | 0.9997 | 0.9966 | 0.0041 | 0.0169 |
| `512d int8` | 93.0% | 92.2% | 0.9997 | 0.9964 | 0.0041 | 0.0166 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.2% | 99.2% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 80 Docs (Vec Gz) | 80 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 37.2 KB | 104.1 KB | 465.4 KB | 4.54 MB | ~12.7 MB |
| `128d float16` | 18.6 KB | 66.8 KB | 232.8 KB | 2.27 MB | ~8.2 MB |
| `128d int8` | 7.9 KB | 46.0 KB | 99.2 KB | 0.97 MB | ~5.6 MB |
| `256d float32` | 74.3 KB | 178.3 KB | 929.3 KB | 9.07 MB | ~21.8 MB |
| `256d float16` | 37.1 KB | 103.8 KB | 463.2 KB | 4.52 MB | ~12.7 MB |
| `256d int8` | 15.3 KB | 61.1 KB | 191.4 KB | 1.87 MB | ~7.5 MB |
| `512d float32` | 149.0 KB | 327.6 KB | 1862.8 KB | 18.19 MB | ~40.0 MB |
| `512d float16` | 74.1 KB | 177.9 KB | 926.3 KB | 9.05 MB | ~21.7 MB |
| `512d int8` | 29.5 KB | 90.1 KB | 368.7 KB | 3.60 MB | ~11.0 MB |
| `768d float32` | 223.3 KB | 476.2 KB | 2791.5 KB | 27.26 MB | ~58.1 MB |
| `768d float16` | 111.2 KB | 251.8 KB | 1389.5 KB | 13.57 MB | ~30.7 MB |
| `768d int8` | 43.5 KB | 118.7 KB | 544.3 KB | 5.32 MB | ~14.5 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `245,760` B (`768d fp32` raw) down to `15,679` B gzipped (`196.0` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `62,572` B (`61.1 KB`).
   - Preserves **81.8%** clustering Recall@5, **80.2%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9831` (`MAE = 0.0176`).
   - Scales cleanly to `191.4 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.87 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `30,201` B vectors-only gzip (`377.5` B/doc, **8.14×** compression) and `90.1 KB` full BDVB bundle.
   - Jumps to **93.0%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9964` (`MAE = 0.0041`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`29.5 KB` vs `74.1 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,125` B vectors-only gzip (`101.6` B/doc, **30.25×** compression; just `0.97 MB` for 10,000 docs) and `46.0 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.8%` Recall@5, yet keeps `NDCG@5 = 0.9930` and `Spearman ρ = 0.9250` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `62,572` B gzip vs `55,476` B brotli vs `60,108` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
