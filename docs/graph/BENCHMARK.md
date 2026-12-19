# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `78` Org-roam notes (`3,003` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`239,616` B single-matrix raw; `577,308` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 78 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 39,936 B (39.0 KB) | 37,177 B (36.3 KB) | 37,165 B | 36,934 B | 37,130 B | 37,156 B | 512.0 B | 476.6 B | **6.45×** |
| `128d float16` | 19,968 B (19.5 KB) | 18,594 B (18.2 KB) | 18,582 B | 17,771 B | 18,543 B | 18,248 B | 256.0 B | 238.4 B | **12.89×** |
| `128d int8` | 10,296 B (10.1 KB) | 7,925 B (7.7 KB) | 7,913 B | 7,640 B | 7,868 B | 7,864 B | 132.0 B | 101.6 B | **30.24×** |
| `256d float32` | 79,872 B (78.0 KB) | 74,221 B (72.5 KB) | 74,209 B | 73,577 B | 74,128 B | 74,136 B | 1024.0 B | 951.5 B | **3.23×** |
| `256d float16` | 39,936 B (39.0 KB) | 37,012 B (36.1 KB) | 37,000 B | 35,339 B | 36,917 B | 36,236 B | 512.0 B | 474.5 B | **6.47×** |
| `256d int8` | 20,280 B (19.8 KB) | 15,290 B (14.9 KB) | 15,278 B | 14,792 B | 15,140 B | 15,128 B | 260.0 B | 196.0 B | **15.67×** |
| `512d float32` | 159,744 B (156.0 KB) | 148,781 B (145.3 KB) | 148,769 B | 147,061 B | 148,583 B | 148,128 B | 2048.0 B | 1907.5 B | **1.61×** |
| `512d float16` | 79,872 B (78.0 KB) | 74,000 B (72.3 KB) | 73,988 B | 70,685 B | 73,786 B | 72,560 B | 1024.0 B | 948.7 B | **3.24×** |
| `512d int8` | 40,248 B (39.3 KB) | 29,441 B (28.8 KB) | 29,429 B | 28,360 B | 28,904 B | 28,904 B | 516.0 B | 377.4 B | **8.14×** |
| `768d float32` | 239,616 B (234.0 KB) | 223,007 B (217.8 KB) | 222,995 B | 220,242 B | 222,773 B | 222,252 B | 3072.0 B | 2859.1 B | **1.07×** |
| `768d float16` | 119,808 B (117.0 KB) | 111,030 B (108.4 KB) | 111,018 B | 105,900 B | 110,690 B | 108,856 B | 1536.0 B | 1423.5 B | **2.16×** |
| `768d int8` | 60,216 B (58.8 KB) | 43,467 B (42.4 KB) | 43,455 B | 41,797 B | 42,394 B | 42,460 B | 772.0 B | 557.3 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 78 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 78 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 177,948 B (173.8 KB) | 103,254 B (100.8 KB) | 103,242 B | 97,004 B | 101,248 B | 99,508 B | 5.59× | 7.88 | 1.79 | 0.0048 | Sweep only |
| `128d float16` | 138,012 B (134.8 KB) | 66,095 B (64.5 KB) | 66,083 B | 59,709 B | 64,058 B | 61,640 B | 8.73× | 6.34 | 1.67 | 0.0048 | Yes |
| `128d int8` | 118,664 B (115.9 KB) | 45,302 B (44.2 KB) | 45,290 B | 38,925 B | 43,247 B | 41,232 B | 12.74× | 5.71 | 1.68 | 0.0047 | Yes |
| `256d float32` | 257,820 B (251.8 KB) | 177,355 B (173.2 KB) | 177,343 B | 170,687 B | 175,671 B | 173,300 B | 3.26× | 10.89 | 2.12 | 0.0051 | Sweep only |
| `256d float16` | 177,948 B (173.8 KB) | 102,939 B (100.5 KB) | 102,927 B | 96,001 B | 100,989 B | 97,608 B | 5.61× | 7.90 | 1.86 | 0.0053 | Yes |
| `256d int8` | 138,632 B (135.4 KB) | 60,361 B (58.9 KB) | 60,349 B | 53,869 B | 58,542 B | 56,128 B | 9.56× | 6.35 | 1.78 | 0.0054 | Yes |
| `512d float32` | 417,564 B (407.8 KB) | 326,509 B (318.9 KB) | 326,497 B | 317,786 B | 325,256 B | 321,456 B | 1.77× | 16.93 | 2.79 | 0.0060 | Sweep only |
| `512d float16` | 257,820 B (251.8 KB) | 176,920 B (172.8 KB) | 176,908 B | 165,003 B | 175,060 B | 170,164 B | 3.26× | 10.61 | 2.29 | 0.0062 | Yes |
| `512d int8` | 178,568 B (174.4 KB) | 89,231 B (87.1 KB) | 89,219 B | 81,844 B | 87,564 B | 84,392 B | 6.47× | 7.66 | 2.04 | 0.0065 | Yes |
| `768d float32` | 577,308 B (563.8 KB) | 474,939 B (463.8 KB) | 474,927 B | 464,090 B | 474,216 B | 470,044 B | 1.22× | 22.95 | 3.45 | 0.0084 | Yes |
| `768d float16` | 337,692 B (329.8 KB) | 250,812 B (244.9 KB) | 250,800 B | 235,478 B | 249,106 B | 242,616 B | 2.30× | 13.66 | 2.70 | 0.0080 | Yes |
| `768d int8` | 218,504 B (213.4 KB) | 117,793 B (115.0 KB) | 117,781 B | 109,543 B | 116,198 B | 112,196 B | 4.90× | 8.91 | 2.31 | 0.0071 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 70.0% | 60.5% | 0.9931 | 0.9257 | 0.0856 | 0.1607 |
| `128d float16` | 70.3% | 60.5% | 0.9932 | 0.9257 | 0.0856 | 0.1606 |
| `128d int8` | 68.7% | 60.3% | 0.9929 | 0.9250 | 0.0852 | 0.1606 |
| `256d float32` | 81.8% | 80.3% | 0.9980 | 0.9834 | 0.0176 | 0.0566 |
| `256d float16` | 81.8% | 80.3% | 0.9980 | 0.9834 | 0.0176 | 0.0566 |
| `256d int8` | 81.3% | 80.8% | 0.9980 | 0.9830 | 0.0173 | 0.0566 |
| `512d float32` | 92.3% | 92.0% | 0.9997 | 0.9967 | 0.0040 | 0.0159 |
| `512d float16` | 92.0% | 92.0% | 0.9997 | 0.9967 | 0.0040 | 0.0160 |
| `512d int8` | 92.6% | 92.0% | 0.9997 | 0.9965 | 0.0040 | 0.0160 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.5% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 78 Docs (Vec Gz) | 78 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 36.3 KB | 100.8 KB | 465.5 KB | 4.54 MB | ~12.6 MB |
| `128d float16` | 18.2 KB | 64.5 KB | 232.8 KB | 2.27 MB | ~8.1 MB |
| `128d int8` | 7.7 KB | 44.2 KB | 99.2 KB | 0.97 MB | ~5.5 MB |
| `256d float32` | 72.5 KB | 173.2 KB | 929.2 KB | 9.07 MB | ~21.7 MB |
| `256d float16` | 36.1 KB | 100.5 KB | 463.4 KB | 4.53 MB | ~12.6 MB |
| `256d int8` | 14.9 KB | 58.9 KB | 191.4 KB | 1.87 MB | ~7.4 MB |
| `512d float32` | 145.3 KB | 318.9 KB | 1862.7 KB | 18.19 MB | ~39.9 MB |
| `512d float16` | 72.3 KB | 172.8 KB | 926.5 KB | 9.05 MB | ~21.6 MB |
| `512d int8` | 28.8 KB | 87.1 KB | 368.6 KB | 3.60 MB | ~10.9 MB |
| `768d float32` | 217.8 KB | 463.8 KB | 2792.1 KB | 27.27 MB | ~58.1 MB |
| `768d float16` | 108.4 KB | 244.9 KB | 1390.1 KB | 13.57 MB | ~30.7 MB |
| `768d int8` | 42.4 KB | 115.0 KB | 544.2 KB | 5.32 MB | ~14.4 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `239,616` B (`768d fp32` raw) down to `15,290` B gzipped (`196.0` B/doc, **15.67×** reduction), and full 2-space BDVB bundle to `60,361` B (`58.9 KB`).
   - Preserves **81.3%** clustering Recall@5, **80.8%** search Recall@5, `NDCG@5 = 0.9980`, and `Spearman ρ = 0.9830` (`MAE = 0.0173`).
   - Scales cleanly to `191.4 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.78 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `29,441` B vectors-only gzip (`377.4` B/doc, **8.14×** compression) and `87.1 KB` full BDVB bundle.
   - Jumps to **92.6%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9965` (`MAE = 0.0040`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`28.8 KB` vs `72.3 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `7,925` B vectors-only gzip (`101.6` B/doc, **30.24×** compression; just `0.97 MB` for 10,000 docs) and `44.2 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.7%` Recall@5, yet keeps `NDCG@5 = 0.9929` and `Spearman ρ = 0.9250` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `60,361` B gzip vs `53,869` B brotli vs `58,542` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
