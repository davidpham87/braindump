# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `85` Org-roam notes (`3,570` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`261,120` B single-matrix raw; `634,892` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 85 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 43,520 B (42.5 KB) | 40,505 B (39.6 KB) | 40,493 B | 40,250 B | 40,465 B | 40,496 B | 512.0 B | 476.5 B | **6.45×** |
| `128d float16` | 21,760 B (21.2 KB) | 20,257 B (19.8 KB) | 20,245 B | 19,365 B | 20,205 B | 19,880 B | 256.0 B | 238.3 B | **12.89×** |
| `128d int8` | 11,220 B (11.0 KB) | 8,635 B (8.4 KB) | 8,623 B | 8,335 B | 8,571 B | 8,524 B | 132.0 B | 101.6 B | **30.24×** |
| `256d float32` | 87,040 B (85.0 KB) | 80,917 B (79.0 KB) | 80,905 B | 80,150 B | 80,789 B | 80,776 B | 1024.0 B | 952.0 B | **3.23×** |
| `256d float16` | 43,520 B (42.5 KB) | 40,319 B (39.4 KB) | 40,307 B | 38,510 B | 40,223 B | 39,488 B | 512.0 B | 474.3 B | **6.48×** |
| `256d int8` | 22,100 B (21.6 KB) | 16,668 B (16.3 KB) | 16,656 B | 16,128 B | 16,493 B | 16,476 B | 260.0 B | 196.1 B | **15.67×** |
| `512d float32` | 174,080 B (170.0 KB) | 162,147 B (158.3 KB) | 162,135 B | 160,203 B | 161,911 B | 161,440 B | 2048.0 B | 1907.6 B | **1.61×** |
| `512d float16` | 87,040 B (85.0 KB) | 80,677 B (78.8 KB) | 80,665 B | 77,018 B | 80,389 B | 79,060 B | 1024.0 B | 949.1 B | **3.24×** |
| `512d int8` | 43,860 B (42.8 KB) | 32,111 B (31.4 KB) | 32,099 B | 30,914 B | 31,516 B | 31,512 B | 516.0 B | 377.8 B | **8.13×** |
| `768d float32` | 261,120 B (255.0 KB) | 242,978 B (237.3 KB) | 242,966 B | 239,990 B | 242,728 B | 242,224 B | 3072.0 B | 2858.6 B | **1.07×** |
| `768d float16` | 130,560 B (127.5 KB) | 120,910 B (118.1 KB) | 120,898 B | 115,373 B | 120,607 B | 118,588 B | 1536.0 B | 1422.5 B | **2.16×** |
| `768d int8` | 65,620 B (64.1 KB) | 47,410 B (46.3 KB) | 47,398 B | 45,569 B | 46,256 B | 46,304 B | 772.0 B | 557.8 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 85 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 85 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 199,692 B (195.0 KB) | 114,413 B (111.7 KB) | 114,401 B | 106,876 B | 111,470 B | 109,492 B | 5.55× | 9.00 | 2.05 | 0.0046 | Sweep only |
| `128d float16` | 156,172 B (152.5 KB) | 73,886 B (72.2 KB) | 73,874 B | 66,301 B | 70,849 B | 68,268 B | 8.59× | 7.36 | 1.91 | 0.0044 | Yes |
| `128d int8` | 135,088 B (131.9 KB) | 51,304 B (50.1 KB) | 51,292 B | 43,589 B | 48,194 B | 45,976 B | 12.38× | 6.63 | 1.91 | 0.0045 | Yes |
| `256d float32` | 286,732 B (280.0 KB) | 195,171 B (190.6 KB) | 195,159 B | 187,175 B | 192,627 B | 190,404 B | 3.25× | 12.40 | 2.42 | 0.0052 | Sweep only |
| `256d float16` | 199,692 B (195.0 KB) | 114,092 B (111.4 KB) | 114,080 B | 105,884 B | 111,087 B | 107,428 B | 5.56× | 8.97 | 2.16 | 0.0052 | Yes |
| `256d int8` | 156,848 B (153.2 KB) | 67,740 B (66.2 KB) | 67,728 B | 59,741 B | 64,689 B | 62,212 B | 9.37× | 7.33 | 2.04 | 0.0053 | Yes |
| `512d float32` | 460,812 B (450.0 KB) | 357,688 B (349.3 KB) | 357,676 B | 347,448 B | 355,578 B | 351,604 B | 1.77× | 19.68 | 3.16 | 0.0067 | Sweep only |
| `512d float16` | 286,732 B (280.0 KB) | 194,700 B (190.1 KB) | 194,688 B | 181,018 B | 191,862 B | 186,504 B | 3.26× | 12.54 | 2.64 | 0.0069 | Yes |
| `512d int8` | 200,368 B (195.7 KB) | 99,285 B (97.0 KB) | 99,273 B | 90,318 B | 96,480 B | 93,072 B | 6.39× | 8.74 | 2.31 | 0.0071 | Yes |
| `768d float32` | 634,892 B (620.0 KB) | 519,368 B (507.2 KB) | 519,356 B | 506,918 B | 517,934 B | 512,800 B | 1.22× | 25.65 | 3.86 | 0.0084 | Yes |
| `768d float16` | 373,772 B (365.0 KB) | 275,240 B (268.8 KB) | 275,228 B | 257,723 B | 272,519 B | 265,440 B | 2.31× | 15.28 | 3.08 | 0.0085 | Yes |
| `768d int8` | 243,888 B (238.2 KB) | 130,489 B (127.4 KB) | 130,477 B | 120,587 B | 127,654 B | 123,404 B | 4.87× | 10.11 | 2.59 | 0.0079 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 69.9% | 60.5% | 0.9928 | 0.9238 | 0.0863 | 0.1607 |
| `128d float16` | 69.9% | 60.5% | 0.9929 | 0.9239 | 0.0863 | 0.1606 |
| `128d int8` | 68.7% | 60.2% | 0.9925 | 0.9234 | 0.0860 | 0.1606 |
| `256d float32` | 82.6% | 79.8% | 0.9980 | 0.9827 | 0.0179 | 0.0527 |
| `256d float16` | 82.6% | 79.8% | 0.9980 | 0.9827 | 0.0179 | 0.0527 |
| `256d int8` | 82.1% | 80.0% | 0.9980 | 0.9823 | 0.0176 | 0.0524 |
| `512d float32` | 92.9% | 93.2% | 0.9997 | 0.9963 | 0.0041 | 0.0169 |
| `512d float16` | 92.7% | 93.2% | 0.9997 | 0.9963 | 0.0041 | 0.0169 |
| `512d int8` | 93.2% | 92.9% | 0.9998 | 0.9961 | 0.0040 | 0.0166 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.6% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 85 Docs (Vec Gz) | 85 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 39.6 KB | 111.7 KB | 465.4 KB | 4.54 MB | ~12.8 MB |
| `128d float16` | 19.8 KB | 72.2 KB | 232.7 KB | 2.27 MB | ~8.3 MB |
| `128d int8` | 8.4 KB | 50.1 KB | 99.2 KB | 0.97 MB | ~5.8 MB |
| `256d float32` | 79.0 KB | 190.6 KB | 929.6 KB | 9.08 MB | ~21.9 MB |
| `256d float16` | 39.4 KB | 111.4 KB | 463.2 KB | 4.52 MB | ~12.8 MB |
| `256d int8` | 16.3 KB | 66.2 KB | 191.5 KB | 1.87 MB | ~7.6 MB |
| `512d float32` | 158.3 KB | 349.3 KB | 1862.9 KB | 18.19 MB | ~40.1 MB |
| `512d float16` | 78.8 KB | 190.1 KB | 926.9 KB | 9.05 MB | ~21.8 MB |
| `512d int8` | 31.4 KB | 97.0 KB | 368.9 KB | 3.60 MB | ~11.1 MB |
| `768d float32` | 237.3 KB | 507.2 KB | 2791.6 KB | 27.26 MB | ~58.3 MB |
| `768d float16` | 118.1 KB | 268.8 KB | 1389.1 KB | 13.57 MB | ~30.9 MB |
| `768d int8` | 46.3 KB | 127.4 KB | 544.7 KB | 5.32 MB | ~14.6 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `261,120` B (`768d fp32` raw) down to `16,668` B gzipped (`196.1` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `67,740` B (`66.2 KB`).
   - Preserves **82.1%** clustering Recall@5, **80.0%** search Recall@5, `NDCG@5 = 0.9980`, and `Spearman ρ = 0.9823` (`MAE = 0.0176`).
   - Scales cleanly to `191.5 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~2.04 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `32,111` B vectors-only gzip (`377.8` B/doc, **8.13×** compression) and `97.0 KB` full BDVB bundle.
   - Jumps to **93.2%** Recall@5, `NDCG@5 = 0.9998`, and `Spearman ρ = 0.9961` (`MAE = 0.0040`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`31.4 KB` vs `78.8 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,635` B vectors-only gzip (`101.6` B/doc, **30.24×** compression; just `0.97 MB` for 10,000 docs) and `50.1 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.7%` Recall@5, yet keeps `NDCG@5 = 0.9925` and `Spearman ρ = 0.9234` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `67,740` B gzip vs `59,741` B brotli vs `64,689` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
