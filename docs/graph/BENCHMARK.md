# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `78` Org-roam notes (`3,003` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`239,616` B single-matrix raw; `577,308` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 78 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 39,936 B (39.0 KB) | 37,174 B (36.3 KB) | 37,162 B | 36,919 B | 37,131 B | 37,160 B | 512.0 B | 476.6 B | **6.45×** |
| `128d float16` | 19,968 B (19.5 KB) | 18,594 B (18.2 KB) | 18,582 B | 17,783 B | 18,542 B | 18,248 B | 256.0 B | 238.4 B | **12.89×** |
| `128d int8` | 10,296 B (10.1 KB) | 7,926 B (7.7 KB) | 7,914 B | 7,636 B | 7,867 B | 7,860 B | 132.0 B | 101.6 B | **30.23×** |
| `256d float32` | 79,872 B (78.0 KB) | 74,219 B (72.5 KB) | 74,207 B | 73,560 B | 74,127 B | 74,136 B | 1024.0 B | 951.5 B | **3.23×** |
| `256d float16` | 39,936 B (39.0 KB) | 37,005 B (36.1 KB) | 36,993 B | 35,348 B | 36,910 B | 36,236 B | 512.0 B | 474.4 B | **6.48×** |
| `256d int8` | 20,280 B (19.8 KB) | 15,286 B (14.9 KB) | 15,274 B | 14,795 B | 15,133 B | 15,124 B | 260.0 B | 196.0 B | **15.68×** |
| `512d float32` | 159,744 B (156.0 KB) | 148,786 B (145.3 KB) | 148,774 B | 147,044 B | 148,583 B | 148,124 B | 2048.0 B | 1907.5 B | **1.61×** |
| `512d float16` | 79,872 B (78.0 KB) | 73,989 B (72.3 KB) | 73,977 B | 70,692 B | 73,769 B | 72,556 B | 1024.0 B | 948.6 B | **3.24×** |
| `512d int8` | 40,248 B (39.3 KB) | 29,445 B (28.8 KB) | 29,433 B | 28,361 B | 28,907 B | 28,908 B | 516.0 B | 377.5 B | **8.14×** |
| `768d float32` | 239,616 B (234.0 KB) | 222,986 B (217.8 KB) | 222,974 B | 220,233 B | 222,767 B | 222,324 B | 3072.0 B | 2858.8 B | **1.07×** |
| `768d float16` | 119,808 B (117.0 KB) | 110,995 B (108.4 KB) | 110,983 B | 105,883 B | 110,674 B | 108,836 B | 1536.0 B | 1423.0 B | **2.16×** |
| `768d int8` | 60,216 B (58.8 KB) | 43,472 B (42.5 KB) | 43,460 B | 41,804 B | 42,403 B | 42,464 B | 772.0 B | 557.3 B | **5.51×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 78 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 78 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 177,948 B (173.8 KB) | 103,211 B (100.8 KB) | 103,199 B | 96,956 B | 101,218 B | 99,452 B | 5.59× | 6.12 | 1.38 | 0.0029 | Sweep only |
| `128d float16` | 138,012 B (134.8 KB) | 66,064 B (64.5 KB) | 66,052 B | 59,753 B | 64,009 B | 61,568 B | 8.74× | 4.89 | 1.29 | 0.0031 | Yes |
| `128d int8` | 118,668 B (115.9 KB) | 45,272 B (44.2 KB) | 45,260 B | 38,953 B | 43,204 B | 41,192 B | 12.75× | 4.39 | 1.28 | 0.0030 | Yes |
| `256d float32` | 257,820 B (251.8 KB) | 177,326 B (173.2 KB) | 177,314 B | 170,643 B | 175,644 B | 173,668 B | 3.26× | 8.64 | 1.71 | 0.0033 | Sweep only |
| `256d float16` | 177,948 B (173.8 KB) | 102,902 B (100.5 KB) | 102,890 B | 95,948 B | 100,944 B | 97,564 B | 5.61× | 6.05 | 1.44 | 0.0033 | Yes |
| `256d int8` | 138,636 B (135.4 KB) | 60,331 B (58.9 KB) | 60,319 B | 53,730 B | 58,507 B | 56,068 B | 9.57× | 4.94 | 1.41 | 0.0034 | Yes |
| `512d float32` | 417,564 B (407.8 KB) | 326,474 B (318.8 KB) | 326,462 B | 317,718 B | 325,235 B | 321,276 B | 1.77× | 13.54 | 2.31 | 0.0043 | Sweep only |
| `512d float16` | 257,820 B (251.8 KB) | 176,882 B (172.7 KB) | 176,870 B | 165,014 B | 175,034 B | 170,092 B | 3.26× | 8.35 | 1.80 | 0.0044 | Yes |
| `512d int8` | 178,572 B (174.4 KB) | 89,212 B (87.1 KB) | 89,200 B | 81,712 B | 87,584 B | 84,368 B | 6.47× | 6.00 | 1.63 | 0.0040 | Yes |
| `768d float32` | 577,308 B (563.8 KB) | 474,898 B (463.8 KB) | 474,886 B | 464,071 B | 474,165 B | 469,496 B | 1.22× | 18.62 | 2.90 | 0.0053 | Yes |
| `768d float16` | 337,692 B (329.8 KB) | 250,744 B (244.9 KB) | 250,732 B | 235,432 B | 249,046 B | 242,560 B | 2.30× | 10.71 | 2.14 | 0.0053 | Yes |
| `768d int8` | 218,508 B (213.4 KB) | 117,769 B (115.0 KB) | 117,757 B | 109,484 B | 116,262 B | 112,160 B | 4.90× | 7.01 | 1.89 | 0.0053 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 70.0% | 61.0% | 0.9932 | 0.9266 | 0.0855 | 0.1607 |
| `128d float16` | 70.5% | 61.0% | 0.9933 | 0.9266 | 0.0856 | 0.1606 |
| `128d int8` | 68.7% | 60.8% | 0.9931 | 0.9259 | 0.0852 | 0.1606 |
| `256d float32` | 81.8% | 80.8% | 0.9981 | 0.9837 | 0.0177 | 0.0527 |
| `256d float16` | 81.8% | 80.8% | 0.9981 | 0.9837 | 0.0177 | 0.0527 |
| `256d int8` | 81.5% | 81.3% | 0.9981 | 0.9834 | 0.0174 | 0.0524 |
| `512d float32` | 92.8% | 92.6% | 0.9997 | 0.9967 | 0.0040 | 0.0159 |
| `512d float16` | 92.6% | 92.6% | 0.9997 | 0.9967 | 0.0040 | 0.0160 |
| `512d int8` | 93.1% | 92.6% | 0.9997 | 0.9965 | 0.0040 | 0.0160 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.5% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 78 Docs (Vec Gz) | 78 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 36.3 KB | 100.8 KB | 465.4 KB | 4.54 MB | ~12.6 MB |
| `128d float16` | 18.2 KB | 64.5 KB | 232.8 KB | 2.27 MB | ~8.1 MB |
| `128d int8` | 7.7 KB | 44.2 KB | 99.2 KB | 0.97 MB | ~5.5 MB |
| `256d float32` | 72.5 KB | 173.2 KB | 929.2 KB | 9.07 MB | ~21.7 MB |
| `256d float16` | 36.1 KB | 100.5 KB | 463.3 KB | 4.52 MB | ~12.6 MB |
| `256d int8` | 14.9 KB | 58.9 KB | 191.4 KB | 1.87 MB | ~7.4 MB |
| `512d float32` | 145.3 KB | 318.8 KB | 1862.8 KB | 18.19 MB | ~39.9 MB |
| `512d float16` | 72.3 KB | 172.7 KB | 926.3 KB | 9.05 MB | ~21.6 MB |
| `512d int8` | 28.8 KB | 87.1 KB | 368.6 KB | 3.60 MB | ~10.9 MB |
| `768d float32` | 217.8 KB | 463.8 KB | 2791.8 KB | 27.26 MB | ~58.1 MB |
| `768d float16` | 108.4 KB | 244.9 KB | 1389.7 KB | 13.57 MB | ~30.7 MB |
| `768d int8` | 42.5 KB | 115.0 KB | 544.3 KB | 5.32 MB | ~14.4 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `239,616` B (`768d fp32` raw) down to `15,286` B gzipped (`196.0` B/doc, **15.68×** reduction), and full 2-space BDVB bundle to `60,331` B (`58.9 KB`).
   - Preserves **81.5%** clustering Recall@5, **81.3%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9834` (`MAE = 0.0174`).
   - Scales cleanly to `191.4 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~1.41 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `29,445` B vectors-only gzip (`377.5` B/doc, **8.14×** compression) and `87.1 KB` full BDVB bundle.
   - Jumps to **93.1%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9965` (`MAE = 0.0040`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`28.8 KB` vs `72.3 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `7,926` B vectors-only gzip (`101.6` B/doc, **30.23×** compression; just `0.97 MB` for 10,000 docs) and `44.2 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.7%` Recall@5, yet keeps `NDCG@5 = 0.9931` and `Spearman ρ = 0.9259` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `60,331` B gzip vs `53,730` B brotli vs `58,507` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
