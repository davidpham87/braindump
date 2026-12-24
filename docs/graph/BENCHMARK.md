# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `84` Org-roam notes (`3,486` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`258,048` B single-matrix raw; `626,840` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 84 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 43,008 B (42.0 KB) | 40,033 B (39.1 KB) | 40,021 B | 39,769 B | 39,991 B | 40,020 B | 512.0 B | 476.6 B | **6.45×** |
| `128d float16` | 21,504 B (21.0 KB) | 20,016 B (19.5 KB) | 20,004 B | 19,137 B | 19,966 B | 19,648 B | 256.0 B | 238.3 B | **12.89×** |
| `128d int8` | 11,088 B (10.8 KB) | 8,532 B (8.3 KB) | 8,520 B | 8,235 B | 8,470 B | 8,448 B | 132.0 B | 101.6 B | **30.24×** |
| `256d float32` | 86,016 B (84.0 KB) | 79,971 B (78.1 KB) | 79,959 B | 79,206 B | 79,841 B | 79,840 B | 1024.0 B | 952.0 B | **3.23×** |
| `256d float16` | 43,008 B (42.0 KB) | 39,848 B (38.9 KB) | 39,836 B | 38,064 B | 39,766 B | 39,028 B | 512.0 B | 474.4 B | **6.48×** |
| `256d int8` | 21,840 B (21.3 KB) | 16,468 B (16.1 KB) | 16,456 B | 15,935 B | 16,299 B | 16,280 B | 260.0 B | 196.1 B | **15.67×** |
| `512d float32` | 172,032 B (168.0 KB) | 160,238 B (156.5 KB) | 160,226 B | 158,350 B | 160,000 B | 159,556 B | 2048.0 B | 1907.6 B | **1.61×** |
| `512d float16` | 86,016 B (84.0 KB) | 79,738 B (77.9 KB) | 79,726 B | 76,122 B | 79,445 B | 78,140 B | 1024.0 B | 949.3 B | **3.24×** |
| `512d int8` | 43,344 B (42.3 KB) | 31,730 B (31.0 KB) | 31,718 B | 30,547 B | 31,145 B | 31,140 B | 516.0 B | 377.7 B | **8.13×** |
| `768d float32` | 258,048 B (252.0 KB) | 240,132 B (234.5 KB) | 240,120 B | 237,154 B | 239,887 B | 239,388 B | 3072.0 B | 2858.7 B | **1.07×** |
| `768d float16` | 129,024 B (126.0 KB) | 119,495 B (116.7 KB) | 119,483 B | 114,021 B | 119,182 B | 117,196 B | 1536.0 B | 1422.6 B | **2.16×** |
| `768d int8` | 64,848 B (63.3 KB) | 46,845 B (45.7 KB) | 46,833 B | 45,033 B | 45,706 B | 45,752 B | 772.0 B | 557.7 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 84 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 84 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 196,760 B (192.1 KB) | 112,818 B (110.2 KB) | 112,806 B | 105,377 B | 110,022 B | 108,008 B | 5.56× | 6.86 | 1.54 | 0.0031 | Sweep only |
| `128d float16` | 153,752 B (150.1 KB) | 72,763 B (71.1 KB) | 72,751 B | 65,393 B | 69,869 B | 67,252 B | 8.61× | 5.50 | 1.43 | 0.0031 | Yes |
| `128d int8` | 132,916 B (129.8 KB) | 50,442 B (49.3 KB) | 50,430 B | 42,857 B | 47,415 B | 45,248 B | 12.43× | 4.95 | 1.41 | 0.0031 | Yes |
| `256d float32` | 282,776 B (276.1 KB) | 192,630 B (188.1 KB) | 192,618 B | 184,748 B | 190,183 B | 187,488 B | 3.25× | 9.54 | 1.90 | 0.0033 | Sweep only |
| `256d float16` | 196,760 B (192.1 KB) | 112,506 B (109.9 KB) | 112,494 B | 104,311 B | 109,648 B | 105,968 B | 5.57× | 6.78 | 1.61 | 0.0034 | Yes |
| `256d int8` | 154,420 B (150.8 KB) | 66,686 B (65.1 KB) | 66,674 B | 58,805 B | 63,778 B | 61,284 B | 9.40× | 5.53 | 1.56 | 0.0033 | Yes |
| `512d float32` | 454,808 B (444.1 KB) | 353,251 B (345.0 KB) | 353,239 B | 343,141 B | 351,263 B | 347,008 B | 1.77× | 14.78 | 2.52 | 0.0040 | Sweep only |
| `512d float16` | 282,776 B (276.1 KB) | 192,166 B (187.7 KB) | 192,154 B | 178,649 B | 189,440 B | 184,080 B | 3.26× | 9.20 | 1.98 | 0.0045 | Yes |
| `512d int8` | 197,428 B (192.8 KB) | 97,854 B (95.6 KB) | 97,842 B | 89,033 B | 95,231 B | 91,752 B | 6.41× | 6.67 | 1.80 | 0.0042 | Yes |
| `768d float32` | 626,840 B (612.1 KB) | 513,031 B (501.0 KB) | 513,019 B | 500,774 B | 511,715 B | 506,392 B | 1.22× | 20.14 | 3.15 | 0.0054 | Yes |
| `768d float16` | 368,792 B (360.1 KB) | 271,700 B (265.3 KB) | 271,688 B | 254,457 B | 269,177 B | 262,124 B | 2.31× | 11.73 | 2.35 | 0.0048 | Yes |
| `768d int8` | 240,436 B (234.8 KB) | 128,683 B (125.7 KB) | 128,671 B | 118,999 B | 126,221 B | 121,740 B | 4.87× | 7.74 | 2.07 | 0.0048 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 70.0% | 60.7% | 0.9930 | 0.9234 | 0.0861 | 0.1607 |
| `128d float16` | 70.0% | 60.7% | 0.9931 | 0.9235 | 0.0861 | 0.1606 |
| `128d int8` | 68.8% | 60.5% | 0.9927 | 0.9230 | 0.0858 | 0.1606 |
| `256d float32` | 82.4% | 80.0% | 0.9980 | 0.9828 | 0.0180 | 0.0527 |
| `256d float16` | 82.4% | 80.0% | 0.9980 | 0.9827 | 0.0180 | 0.0527 |
| `256d int8` | 81.9% | 80.2% | 0.9980 | 0.9824 | 0.0177 | 0.0524 |
| `512d float32` | 92.9% | 93.1% | 0.9997 | 0.9963 | 0.0041 | 0.0169 |
| `512d float16` | 92.6% | 93.1% | 0.9997 | 0.9963 | 0.0041 | 0.0169 |
| `512d int8` | 93.1% | 92.9% | 0.9998 | 0.9961 | 0.0041 | 0.0166 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.6% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 84 Docs (Vec Gz) | 84 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 39.1 KB | 110.2 KB | 465.4 KB | 4.54 MB | ~12.8 MB |
| `128d float16` | 19.5 KB | 71.1 KB | 232.7 KB | 2.27 MB | ~8.3 MB |
| `128d int8` | 8.3 KB | 49.3 KB | 99.2 KB | 0.97 MB | ~5.7 MB |
| `256d float32` | 78.1 KB | 188.1 KB | 929.7 KB | 9.08 MB | ~21.9 MB |
| `256d float16` | 38.9 KB | 109.9 KB | 463.3 KB | 4.52 MB | ~12.8 MB |
| `256d int8` | 16.1 KB | 65.1 KB | 191.4 KB | 1.87 MB | ~7.6 MB |
| `512d float32` | 156.5 KB | 345.0 KB | 1862.9 KB | 18.19 MB | ~40.1 MB |
| `512d float16` | 77.9 KB | 187.7 KB | 927.0 KB | 9.05 MB | ~21.8 MB |
| `512d int8` | 31.0 KB | 95.6 KB | 368.9 KB | 3.60 MB | ~11.1 MB |
| `768d float32` | 234.5 KB | 501.0 KB | 2791.7 KB | 27.26 MB | ~58.2 MB |
| `768d float16` | 116.7 KB | 265.3 KB | 1389.2 KB | 13.57 MB | ~30.8 MB |
| `768d int8` | 45.7 KB | 125.7 KB | 544.6 KB | 5.32 MB | ~14.6 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `258,048` B (`768d fp32` raw) down to `16,468` B gzipped (`196.1` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `66,686` B (`65.1 KB`).
   - Preserves **81.9%** clustering Recall@5, **80.2%** search Recall@5, `NDCG@5 = 0.9980`, and `Spearman ρ = 0.9824` (`MAE = 0.0177`).
   - Scales cleanly to `191.4 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.56 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `31,730` B vectors-only gzip (`377.7` B/doc, **8.13×** compression) and `95.6 KB` full BDVB bundle.
   - Jumps to **93.1%** Recall@5, `NDCG@5 = 0.9998`, and `Spearman ρ = 0.9961` (`MAE = 0.0041`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`31.0 KB` vs `77.9 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `8,532` B vectors-only gzip (`101.6` B/doc, **30.24×** compression; just `0.97 MB` for 10,000 docs) and `49.3 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.8%` Recall@5, yet keeps `NDCG@5 = 0.9927` and `Spearman ρ = 0.9230` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `66,686` B gzip vs `58,805` B brotli vs `63,778` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
