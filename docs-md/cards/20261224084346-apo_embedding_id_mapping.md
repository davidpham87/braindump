---
title: "APO and Embeddings: Mapping Native IDs to Row Indices and Hashes"
date: 2026-12-24
aliases:
  - APO Embeddings ID Mapping
  - Embedding Row Index Mapping
  - APO Data Lookup
tags:
  - apo
  - embeddinggemma
  - data_engineering
  - data_science
  - machine_learning
  - determinism
  - python
  - sqlite
  - gemma_decision
id: 513dc6a6-cea8-4cdb-9f96-de3a45f949a5
---

# APO and Embeddings: Mapping Native IDs to Row Indices and Hashes

Matrix math strips identity. When you cache embeddings for Automatic Prompt Optimization (APO) in systems like [gemma-decision](20261210092942-gemma_decision.md), always keep a durable join table linking each **native ID** from the original dataset to both its **row index** and its **embedding hash**.

Without that link, fast vector math tells you **that** row `4182` failed, but you cannot reliably look up **which** original record failed.

## The Three Distinct Keys

Never collapse these three concepts into one field. Each answers a different question:

| Key | Role | Stability | Cardinality |
|-----|------|-----------|-------------|
| `native_id` | Primary key from the source dataset | Stable across runs | Unique per source record |
| `row_idx` | Offset into matrix `E[row_idx]` | Breaks on filter, sort, or append | Unique per snapshot matrix |
| `content_hash` | Hash of normalized input (or vector) | Stable for identical content | Many-to-one (deduplicates copies) |

```text
+--------------------+     +-----------------------+     +------------------+
| Original Dataset   |     | ID Manifest (Join)    |     | Embedding Cache  |
| native_id -> raw   | <-> | native_id  (identity) | <-> | content_hash ->  |
| text, image, label |     | row_idx    (matrix)   |     | vector E[row]    |
| split, metadata    |     | content_hash (value)  |     | (immutable)      |
+--------------------+     +-----------------------+     +------------------+
                                       |
                                       v
                         APO Error Analysis Loop:
                   FN/FP row_idx -> native_id -> raw item
```

## Why APO Needs Reverse Lookup

APO does not inspect float vectors. It inspects the original text, image, label, and metadata of failing examples:

- **FN/FP error analysis**: Turn misclassified matrix indices back into raw source records to see **why** a rule missed or fired.
- **Residual cluster snapshots**: When clustering false negatives or false positives in embedding space, pull the actual items inside each cluster before drafting new affirmative questions.
- **Counterfactual & LOO audits**: Trace how a prompt or rule edit flips specific named records, not anonymous offsets.
- **Split integrity**: Keep `native_id` tied to its locked train, dev, or test split to avoid leakage and [Statistical Traps](20220427105143-statistical_traps.md).

## Failure Modes Without a Manifest

- **Silent misalignment**: Filtering one bad row, dropping NaNs, or sorting a DataFrame shifts every later `row_idx` while the cached matrix keeps the old order.
- **Lost duplicates under hashing**: Two records with identical text share one `content_hash`. If you index only by hash, you lose distinct `native_id` entries, labels, or group memberships.
- **Multi-chunk ambiguity**: Long documents split into multiple chunks produce several vectors for one `native_id`. Without `(native_id, chunk_idx)`, you cannot aggregate or trace back to the offending chunk.
- **Stale embedder drift**: Vectors from two different model versions or runtimes can collide under the same input `content_hash` unless the manifest records `embedder_id`.

## Minimal Manifest Schema

Store one compact manifest (Parquet, SQLite table, or JSONL) alongside every saved matrix snapshot — easy to move between local [Python](python.md) tooling and cloud storage in [Antigravity Web, Google Colab, and GCP GPU Workflow](20261222075409-antigravity_colab_gcp_workflow.md):

| Column | Purpose |
|--------|---------|
| `native_id` | Exact primary key in the original dataset (always stored as string) |
| `chunk_idx` | Chunk offset (`0` if unchunked) |
| `row_idx` | Integer row in the companion embedding matrix (`0..N-1`) |
| `content_hash` | Hash of canonical input payload (or embedding blob) |
| `embedder_id` | Model name, quantization, runtime, and vector dimension |
| `dataset_version` | Snapshot tag so old APO audits remain reproducible |
| `split` | Locked `train`, `dev`, or `test` assignment |

## Lookup Pattern in Python

Keep raw payloads in the source dataset, vectors in dense arrays, and the manifest as the single bridge between them:

```python
def lookup_apo_examples(row_indices, manifest_by_row, raw_by_native_id):
    return [
        {
            "row_idx": idx,
            "native_id": (row := manifest_by_row[idx])["native_id"],
            "chunk_idx": row["chunk_idx"],
            "content_hash": row["content_hash"],
            "record": raw_by_native_id[row["native_id"]],
        }
        for idx in row_indices
    ]
```

## Safe Invariants to Check

Verify these assertions after every build or reload of an embedding cache:

- **Row count parity**: `len(manifest) == E.shape[0]` and `row_idx` values form exact `0..N-1` with no gaps or duplicates.
- **Uniqueness**: `(native_id, chunk_idx)` is unique within each `dataset_version`.
- **Round-trip spot check**: Re-hash a random sample of `raw[native_id]` records and confirm they match `content_hash` at the mapped `row_idx`.
- **One embedder per matrix**: All rows in one matrix share the same `embedder_id`.
- **String IDs**: Store `native_id` as text so leading zeros or 64-bit integer IDs are never corrupted by CSV/float coercion.

## Source

- Related repository: https://github.com/davidpham87/gemma-decision

## See also (generated)

- [AI Agentic Coding](../decks/ai_agentic_coding.md) *(similarity: 0.81)*
- [APO for Policies Classifier with Decision Models](../decks/apo_policies_decision_models.md) *(similarity: 0.90)*
- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](20261210092942-gemma_decision.md) *(similarity: 0.89)*
- [Micromaster Statistics and Data Science](20201012113409-micromaster_statistics_and_data_science.md)
- [Python](python.md)
- [Index](../decks/index.md) *(similar: 0.80)*
- [AI Coding: Best Practices and Tips](20261220130003-ai_coding_best_practices.md) *(similar: 0.80)*
