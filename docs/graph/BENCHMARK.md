# EmbeddingGemma 2 Matryoshka & Quantization Benchmark

- **Corpus**: `75` Org-roam notes (`2,775` unique pairwise comparisons)
- **Model**: `google/embeddinggemma-2` (`onnx-community/embeddinggemma-2-ONNX`, backend `onnx:q8`)
- **Baseline**: `768d float32` L2-normalized vectors (`230,400` B single-matrix raw; `553,352` B full 2-space BDVB raw)
- **Binary Format**: `BDVB` v1 (20-byte header + UTF-8 JSON metadata + aligned `search` & `clustering` vector blocks)

> **Measurement convention**: `vector_only_bytes` measures one packed vector block (`clustering` matrix, `N × D`, including per-row `int8` float32 scales + 4-byte alignment) so `bytes_per_doc_*` and `projected_gzip_*` reflect pure per-document vector storage. `bundle_bytes` measures the complete 2-space BDVB v1 payload (`meta` JSON + `search` block + `clustering` block), matching the actual `.bin.gz` files served to the browser.

## 1. Vector-Only Matrix Size Across Compressors (1 Matrix, 75 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | B/Doc (Raw) | B/Doc (Gz) | Ratio vs 768d FP32 Raw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 38,400 B (37.5 KB) | 35,754 B (34.9 KB) | 35,742 B | 35,512 B | 35,708 B | 35,808 B | 512.0 B | 476.7 B | **6.44×** |
| `128d float16` | 19,200 B (18.8 KB) | 17,885 B (17.5 KB) | 17,873 B | 17,096 B | 17,834 B | 17,560 B | 256.0 B | 238.5 B | **12.88×** |
| `128d int8` | 9,900 B (9.7 KB) | 7,625 B (7.4 KB) | 7,613 B | 7,350 B | 7,570 B | 7,556 B | 132.0 B | 101.7 B | **30.22×** |
| `256d float32` | 76,800 B (75.0 KB) | 71,374 B (69.7 KB) | 71,362 B | 70,726 B | 71,275 B | 71,388 B | 1024.0 B | 951.6 B | **3.23×** |
| `256d float16` | 38,400 B (37.5 KB) | 35,584 B (34.8 KB) | 35,572 B | 33,985 B | 35,488 B | 34,844 B | 512.0 B | 474.4 B | **6.47×** |
| `256d int8` | 19,500 B (19.0 KB) | 14,696 B (14.4 KB) | 14,684 B | 14,222 B | 14,554 B | 14,552 B | 260.0 B | 195.9 B | **15.68×** |
| `512d float32` | 153,600 B (150.0 KB) | 143,076 B (139.7 KB) | 143,064 B | 141,398 B | 142,880 B | 142,704 B | 2048.0 B | 1907.7 B | **1.61×** |
| `512d float16` | 76,800 B (75.0 KB) | 71,177 B (69.5 KB) | 71,165 B | 67,988 B | 70,957 B | 69,792 B | 1024.0 B | 949.0 B | **3.24×** |
| `512d int8` | 38,700 B (37.8 KB) | 28,292 B (27.6 KB) | 28,280 B | 27,260 B | 27,771 B | 27,780 B | 516.0 B | 377.2 B | **8.14×** |
| `768d float32` | 230,400 B (225.0 KB) | 214,423 B (209.4 KB) | 214,411 B | 211,777 B | 214,228 B | 211,772 B | 3072.0 B | 2859.0 B | **1.07×** |
| `768d float16` | 115,200 B (112.5 KB) | 106,706 B (104.2 KB) | 106,694 B | 101,826 B | 106,429 B | 104,664 B | 1536.0 B | 1422.8 B | **2.16×** |
| `768d int8` | 57,900 B (56.5 KB) | 41,728 B (40.8 KB) | 41,716 B | 40,197 B | 40,731 B | 40,808 B | 772.0 B | 556.4 B | **5.52×** |

## 2. Full BDVB v1 Bundle Size & Latency (2 Vector Spaces + Metadata JSON, 75 Docs)

| Config | Raw | Gzip | Zlib | Brotli | Zstd | LZMA | Bundle Ratio (Gz vs 768d Raw) | Encode (ms) | Decode (ms) | Scan 75 Docs (ms) | Pre-built Blob |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `128d float32` | 169,352 B (165.4 KB) | 98,535 B (96.2 KB) | 98,523 B | 92,918 B | 97,031 B | 95,284 B | 5.62× | 11.34 | 3.06 | 0.0078 | Sweep only |
| `128d float16` | 130,952 B (127.9 KB) | 62,798 B (61.3 KB) | 62,786 B | 57,097 B | 61,114 B | 58,872 B | 8.81× | 9.46 | 2.76 | 0.0079 | Yes |
| `128d int8` | 112,348 B (109.7 KB) | 42,724 B (41.7 KB) | 42,712 B | 37,086 B | 41,199 B | 39,284 B | 12.95× | 8.34 | 2.80 | 0.0083 | Yes |
| `256d float32` | 246,152 B (240.4 KB) | 169,807 B (165.8 KB) | 169,795 B | 163,748 B | 168,489 B | 166,676 B | 3.26× | 15.09 | 3.58 | 0.0090 | Sweep only |
| `256d float16` | 169,352 B (165.4 KB) | 98,228 B (95.9 KB) | 98,216 B | 91,928 B | 96,649 B | 93,500 B | 5.63× | 11.10 | 3.15 | 0.0087 | Yes |
| `256d int8` | 131,548 B (128.5 KB) | 57,165 B (55.8 KB) | 57,153 B | 51,288 B | 55,887 B | 53,592 B | 9.68× | 9.30 | 3.08 | 0.0086 | Yes |
| `512d float32` | 399,752 B (390.4 KB) | 313,187 B (305.8 KB) | 313,175 B | 305,146 B | 312,400 B | 308,848 B | 1.77× | 23.93 | 5.02 | 0.0107 | Sweep only |
| `512d float16` | 246,152 B (240.4 KB) | 169,384 B (165.4 KB) | 169,372 B | 158,291 B | 167,840 B | 163,256 B | 3.27× | 16.64 | 4.75 | 0.0105 | Yes |
| `512d int8` | 169,948 B (166.0 KB) | 84,924 B (82.9 KB) | 84,912 B | 78,229 B | 83,754 B | 80,768 B | 6.52× | 11.92 | 3.73 | 0.0100 | Yes |
| `768d float32` | 553,352 B (540.4 KB) | 455,910 B (445.2 KB) | 455,898 B | 445,862 B | 455,620 B | 450,800 B | 1.21× | 31.75 | 5.79 | 0.0120 | Yes |
| `768d float16` | 322,952 B (315.4 KB) | 240,362 B (234.7 KB) | 240,350 B | 226,041 B | 239,054 B | 232,944 B | 2.30× | 20.06 | 4.42 | 0.0119 | Yes |
| `768d int8` | 208,348 B (203.5 KB) | 112,337 B (109.7 KB) | 112,325 B | 104,885 B | 111,413 B | 107,480 B | 4.93× | 13.69 | 4.47 | 0.0120 | Yes |

## 3. Retrieval & Geometric Fidelity vs. 768d FP32 Ground Truth

| Config | Recall@5 (Clustering) | Recall@5 (Search) | NDCG@5 (Clustering) | Spearman ρ | Cosine MAE | Max Abs Err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 69.3% | 61.3% | 0.9932 | 0.9283 | 0.0850 | 0.1607 |
| `128d float16` | 69.6% | 61.3% | 0.9932 | 0.9283 | 0.0851 | 0.1606 |
| `128d int8` | 68.0% | 60.8% | 0.9930 | 0.9275 | 0.0847 | 0.1606 |
| `256d float32` | 82.7% | 81.1% | 0.9981 | 0.9848 | 0.0173 | 0.0522 |
| `256d float16` | 82.7% | 81.1% | 0.9981 | 0.9848 | 0.0173 | 0.0522 |
| `256d int8` | 82.7% | 82.1% | 0.9981 | 0.9844 | 0.0170 | 0.0523 |
| `512d float32` | 92.8% | 92.3% | 0.9997 | 0.9969 | 0.0040 | 0.0159 |
| `512d float16` | 92.8% | 92.3% | 0.9997 | 0.9969 | 0.0040 | 0.0160 |
| `512d int8` | 93.1% | 92.3% | 0.9998 | 0.9967 | 0.0039 | 0.0160 |
| `768d float32` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0000 |
| `768d float16` | 100.0% | 100.0% | 1.0000 | 1.0000 | 0.0000 | 0.0002 |
| `768d int8` | 98.4% | 98.9% | 1.0000 | 0.9999 | 0.0006 | 0.0030 |

## 4. Projected Corpus Footprint (Gzip Wire Size)

Vector-only projections scale linearly from `bytes_per_doc_gzip`. For full 2-space BDVB bundles at large `N`, add a second vector matrix (`2×` vector column) plus gzipped document metadata (~`370 B/doc` for rich excerpts, tags, clusters, and links; around `~370 KB` at 1k docs or `~3.7 MB` at 10k docs).

| Config | 75 Docs (Vec Gz) | 75 Docs (Full Bundle Gz) | 1,000 Docs (Vec Gz) | 10,000 Docs (Vec Gz) | Est. 10k Docs (2-Space + Meta Gz) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `128d float32` | 34.9 KB | 96.2 KB | 465.6 KB | 4.55 MB | ~12.5 MB |
| `128d float16` | 17.5 KB | 61.3 KB | 232.9 KB | 2.27 MB | ~8.0 MB |
| `128d int8` | 7.4 KB | 41.7 KB | 99.3 KB | 0.97 MB | ~5.4 MB |
| `256d float32` | 69.7 KB | 165.8 KB | 929.4 KB | 9.08 MB | ~21.6 MB |
| `256d float16` | 34.8 KB | 95.9 KB | 463.3 KB | 4.53 MB | ~12.5 MB |
| `256d int8` | 14.4 KB | 55.8 KB | 191.3 KB | 1.87 MB | ~7.3 MB |
| `512d float32` | 139.7 KB | 305.8 KB | 1863.0 KB | 18.19 MB | ~39.8 MB |
| `512d float16` | 69.5 KB | 165.4 KB | 926.8 KB | 9.05 MB | ~21.5 MB |
| `512d int8` | 27.6 KB | 82.9 KB | 368.4 KB | 3.60 MB | ~10.8 MB |
| `768d float32` | 209.4 KB | 445.2 KB | 2792.0 KB | 27.27 MB | ~58.0 MB |
| `768d float16` | 104.2 KB | 234.7 KB | 1389.4 KB | 13.57 MB | ~30.6 MB |
| `768d int8` | 40.8 KB | 109.7 KB | 543.3 KB | 5.31 MB | ~14.3 MB |

## 5. Engineering Recommendations

1. **Default Browser Payload — `256d int8` (Best Overall Sweet Spot)**:
   - Shrinks single-matrix vector payload from `230,400` B (`768d fp32` raw) down to `14,696` B gzipped (`195.9` B/doc, **15.68×** reduction), and full 2-space BDVB bundle to `57,165` B (`55.8 KB`).
   - Preserves **82.7%** clustering Recall@5, **82.1%** search Recall@5, `NDCG@5 = 0.9981`, and `Spearman ρ = 0.9844` (`MAE = 0.0170`).
   - Scales cleanly to `191.3 KB` at 1,000 docs and `1.87 MB` at 10,000 docs (vectors-only gzip), decoding in `~3.08 ms`.

2. **High-Precision Option — `512d int8` (Near-Lossless Ranking at 8× Savings)**:
   - Doubles vector width to 512d while staying in `int8`: `28,292` B vectors-only gzip (`377.2` B/doc, **8.14×** compression) and `82.9 KB` full BDVB bundle.
   - Jumps to **93.1%** Recall@5, `NDCG@5 = 0.9998`, and `Spearman ρ = 0.9967` (`MAE = 0.0039`). Even outperforms `512d float16` in Recall@5 while being 2.5× smaller on wire (`27.6 KB` vs `69.5 KB`).

3. **Ultra-Compact Mobile / Edge Option — `128d int8` (10k Docs < 1 MB Vectors)**:
   - Only `7,625` B vectors-only gzip (`101.7` B/doc, **30.22×** compression; just `0.97 MB` for 10,000 docs) and `41.7 KB` full BDVB bundle.
   - Trades top-5 exact match down to `68.0%` Recall@5, yet keeps `NDCG@5 = 0.9930` and `Spearman ρ = 0.9275` — useful when bandwidth is severely constrained or as a coarse first-pass candidate filter.

4. **Full-Dimension Reference (`768d int8` & `768d float16`) & Wire Compression Takeaways**:
   - `int8` delivers almost all the savings *before* entropy coding: across all dimensions, `int8` quantization cuts raw vector bytes by nearly `4×` with `< 0.001` cosine MAE at `768d` (`98.4%` Recall@5 at `768d int8`, `100.0%` exact Recall@5 at `768d float16`).
   - Because quantized unit-sphere residuals still carry high mantissa/byte entropy, `gzip` removes `~7–28%` of raw vector bytes (`float32` ~`7%`, `int8` ~`25–28%`), while `brotli`, `zstd`, and `lzma` yield an additional `~5–10%` over `gzip` on `int8` bundles (e.g., `256d int8` full bundle: `57,165` B gzip vs `51,288` B brotli vs `55,887` B zstd). Shipping `.bin.gz` gives universal zero-dependency browser decoding via native `DecompressionStream('gzip')` with near-optimal size.
