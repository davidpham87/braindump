# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `75` Org-roam notes (`2,775` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`230,400` B single-matrix raw; `553,336` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 75 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 38,400 B (37.5 KB) | 35,753 B (34.9 KB) | 35,741 B | 35,540 B | 35,707 B | 35,736 B | 512.0 B | 476.7 B | **6.44×** |
| `128d float16` | 19,200 B (18.8 KB) | 17,888 B (17.5 KB) | 17,876 B | 17,097 B | 17,835 B | 17,560 B | 256.0 B | 238.5 B | **12.88×** |
| `128d int8` | 9,900 B (9.7 KB) | 7,624 B (7.4 KB) | 7,612 B | 7,347 B | 7,568 B | 7,564 B | 132.0 B | 101.7 B | **30.22×** |
| `256d float32` | 76,800 B (75.0 KB) | 71,379 B (69.7 KB) | 71,367 B | 70,744 B | 71,274 B | 71,300 B | 1024.0 B | 951.7 B | **3.23×** |
| `256d float16` | 38,400 B (37.5 KB) | 35,591 B (34.8 KB) | 35,579 B | 33,990 B | 35,493 B | 34,848 B | 512.0 B | 474.6 B | **6.47×** |
| `256d int8` | 19,500 B (19.0 KB) | 14,694 B (14.3 KB) | 14,682 B | 14,225 B | 14,551 B | 14,544 B | 260.0 B | 195.9 B | **15.68×** |
| `512d float32` | 153,600 B (150.0 KB) | 143,077 B (139.7 KB) | 143,065 B | 141,408 B | 142,879 B | 142,456 B | 2048.0 B | 1907.7 B | **1.61×** |
| `512d float16` | 76,800 B (75.0 KB) | 71,168 B (69.5 KB) | 71,156 B | 67,978 B | 70,944 B | 69,780 B | 1024.0 B | 948.9 B | **3.24×** |
| `512d int8` | 38,700 B (37.8 KB) | 28,294 B (27.6 KB) | 28,282 B | 27,260 B | 27,783 B | 27,788 B | 516.0 B | 377.2 B | **8.14×** |
| `768d float32` | 230,400 B (225.0 KB) | 214,420 B (209.4 KB) | 214,408 B | 211,778 B | 214,212 B | 213,768 B | 3072.0 B | 2858.9 B | **1.07×** |
| `768d float16` | 115,200 B (112.5 KB) | 106,712 B (104.2 KB) | 106,700 B | 101,822 B | 106,431 B | 104,676 B | 1536.0 B | 1422.8 B | **2.16×** |
| `768d int8` | 57,900 B (56.5 KB) | 41,735 B (40.8 KB) | 41,723 B | 40,174 B | 40,735 B | 40,812 B | 772.0 B | 556.5 B | **5.52×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 75 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 75 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 169,336 B (165.4 KB) | 98,552 B (96.2 KB) | 98,540 B | 92,926 B | 97,039 B | 95,300 B | 5.61× | 12.66 | 3.65 | 0.0092 | Sweep only |
| `128d float16` | 130,936 B (127.9 KB) | 62,818 B (61.3 KB) | 62,806 B | 57,082 B | 61,127 B | 58,924 B | 8.81× | 11.91 | 2.84 | 0.0094 | Yes |
| `128d int8` | 112,336 B (109.7 KB) | 42,741 B (41.7 KB) | 42,729 B | 37,149 B | 41,197 B | 39,276 B | 12.95× | 9.89 | 3.69 | 0.0096 | Yes |
| `256d float32` | 246,136 B (240.4 KB) | 169,826 B (165.8 KB) | 169,814 B | 163,712 B | 168,521 B | 166,664 B | 3.26× | 15.33 | 4.34 | 0.0104 | Sweep only |
| `256d float16` | 169,336 B (165.4 KB) | 98,250 B (95.9 KB) | 98,238 B | 91,955 B | 96,670 B | 93,488 B | 5.63× | 11.98 | 3.38 | 0.0105 | Yes |
| `256d int8` | 131,536 B (128.5 KB) | 57,184 B (55.8 KB) | 57,172 B | 51,325 B | 55,966 B | 53,564 B | 9.68× | 9.63 | 3.07 | 0.0102 | Yes |
| `512d float32` | 399,736 B (390.4 KB) | 313,192 B (305.9 KB) | 313,180 B | 305,159 B | 312,409 B | 308,672 B | 1.77× | 25.78 | 4.71 | 0.0124 | Sweep only |
| `512d float16` | 246,136 B (240.4 KB) | 169,399 B (165.4 KB) | 169,387 B | 158,270 B | 167,855 B | 163,228 B | 3.27× | 20.66 | 4.28 | 0.0123 | Yes |
| `512d int8` | 169,936 B (166.0 KB) | 84,931 B (82.9 KB) | 84,919 B | 78,258 B | 83,903 B | 80,772 B | 6.52× | 12.04 | 3.52 | 0.0155 | Yes |
| `768d float32` | 553,336 B (540.4 KB) | 455,920 B (445.2 KB) | 455,908 B | 445,896 B | 455,669 B | 450,876 B | 1.21× | 35.43 | 6.39 | 0.0169 | Yes |
| `768d float16` | 322,936 B (315.4 KB) | 240,388 B (234.8 KB) | 240,376 B | 226,035 B | 239,082 B | 232,940 B | 2.30× | 25.33 | 4.86 | 0.0131 | Yes |
| `768d int8` | 208,336 B (203.5 KB) | 112,363 B (109.7 KB) | 112,351 B | 104,906 B | 111,425 B | 107,472 B | 4.92× | 14.47 | 3.85 | 0.0130 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 70.1% | 61.3% | 0.9933 | 0.9273 | 0.0852 | 0.1607 |
| `128d float16` | 70.4% | 61.3% | 0.9933 | 0.9274 | 0.0852 | 0.1606 |
| `128d int8` | 68.8% | 61.1% | 0.9931 | 0.9266 | 0.0848 | 0.1606 |
| `256d float32` | 82.1% | 81.3% | 0.9981 | 0.9848 | 0.0173 | 0.0522 |
| `256d float16` | 82.1% | 81.3% | 0.9981 | 0.9848 | 0.0173 | 0.0522 |
| `256d int8` | 81.9% | 81.9% | 0.9981 | 0.9845 | 0.0170 | 0.0523 |
| `512d float32` | 92.5% | 92.3% | 0.9997 | 0.9969 | 0.0040 | 0.0159 |
| `512d float16` | 92.3% | 92.3% | 0.9997 | 0.9969 | 0.0040 | 0.0160 |
| `512d int8` | 92.8% | 92.3% | 0.9997 | 0.9967 | 0.0040 | 0.0160 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.4% | 99.5% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 75 Docs (Vec Gz) | 75 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 34.9 KB | 96.2 KB | 465.5 KB | 4.55 MB | ~12.5 MB |
| `128d float16` | 17.5 KB | 61.3 KB | 232.9 KB | 2.27 MB | ~8.0 MB |
| `128d int8` | 7.4 KB | 41.7 KB | 99.3 KB | 0.97 MB | ~5.4 MB |
| `256d float32` | 69.7 KB | 165.8 KB | 929.4 KB | 9.08 MB | ~21.6 MB |
| `256d float16` | 34.8 KB | 95.9 KB | 463.4 KB | 4.53 MB | ~12.5 MB |
| `256d int8` | 14.3 KB | 55.8 KB | 191.3 KB | 1.87 MB | ~7.3 MB |
| `512d float32` | 139.7 KB | 305.9 KB | 1863.0 KB | 18.19 MB | ~39.8 MB |
| `512d float16` | 69.5 KB | 165.4 KB | 926.7 KB | 9.05 MB | ~21.5 MB |
| `512d int8` | 27.6 KB | 82.9 KB | 368.4 KB | 3.60 MB | ~10.8 MB |
| `768d float32` | 209.4 KB | 445.2 KB | 2791.9 KB | 27.27 MB | ~58.0 MB |
| `768d float16` | 104.2 KB | 234.8 KB | 1389.5 KB | 13.57 MB | ~30.6 MB |
| `768d int8` | 40.8 KB | 109.7 KB | 543.4 KB | 5.31 MB | ~14.3 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `230,400` B (`768d fp32` raw) down to `14,694` B gzipped (`195.9` B/doc, **15.68×** reduction), and full 2-space BDVB bundle to `57,184` B (`55.8 KB`).
   - Preserves **81.9%** clustering Recall@5, **81.9%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9845` (`MAE = 0.0170`).
   - Scales cleanly to `191.3 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~3.07 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `28,294` B vectors-only gzip (`377.2` B/doc, **8.14×** compression) and `82.9 KB` full BDVB bundle.
   - Jumps to **92.8%** Recall@5, `NDCG@5 = 0.9997`, and `Spearman ρ = 0.9967` (`MAE = 0.0040`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`27.6 KB` vs `69.5 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `7,624` B vectors-only gzip (`101.7` B/doc, **30.22×** compression; just `0.97 MB` for 10,000 docs) and `41.7 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.8%` Recall@5, yet keeps `NDCG@5 = 0.9931` and `Spearman ρ = 0.9266` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `57,184` B gzip vs `51,325` B brotli vs `55,966` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
