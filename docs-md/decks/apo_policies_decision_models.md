---
title: APO for Policies Classifier with Decision Models
date: 2026-12-24
aliases:
  - APO Policies Classifier
  - Decision Models APO Deck
  - Schema CEL APO
tags:
  - apo
  - cel
  - embeddinggemma
  - gemma_decision
  - machine_learning
  - data_science
  - data_engineering
  - determinism
  - gpu_computing
  - sqlite
id: 457e7022-f045-4477-97c0-83e1e4a9bdcb
---

# APO for Policies Classifier with Decision Models

Automatic Prompt Optimization (APO) works best when you separate **perception** (cached embeddings and typed extraction schemas) from **decision logic** (compiled Common Expression Language rules).

This deck brings together the core cards, co-evolution strategies, and promotion gates for policy classifiers built on [gemma-decision](../cards/20261210092942-gemma_decision.md).

## Architecture: Cached Perception + Compiled Policy

```text
Input -> [Pre-CEL Gate] --(fast path, us)--> Label (skips model)
              |
         (needs model)
              v
      [Embedder / Schema] <--> [ID Manifest: native_id, row_idx, hash]
       (run once, cached)       (reverse lookup for APO error audits)
              |
              v
      [Compiled Post-CEL] --> Label / Abstain / Escalate (us)
              ^
              |
    APO Loop (train/eval only; test stays locked)
```

Stage 1 turns raw inputs into immutable vectors once. Stage 2 evaluates questions, linear heads, and CEL policies in milliseconds without loading the heavy model runtime.

## Core Vault Foundations

- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](../cards/20261210092942-gemma_decision.md) — two-stage architecture, SoA columns, and native C99 CEL compilation.
- [APO and Embeddings: Mapping Native IDs to Row Indices and Hashes](../cards/20261224084346-apo_embedding_id_mapping.md) — durable manifest table keeping `native_id`, `row_idx`, and `content_hash` linked for reverse lookup.
- [Statistical Traps](../cards/20220427105143-statistical_traps.md) — keep `train`, `eval`, and `test` strictly disjoint; never tune thresholds or prompts on `test`.
- [Micromaster Statistics and Data Science](../cards/20201012113409-micromaster_statistics_and_data_science.md) and [Social Science and Machine Learning](../cards/20201020215418-micromaster_statistics_and_data_science_social_science_and_machine_learning.md) — statistical foundations.
- [Scientific Method: Skepticism](../cards/20220103-skepticism.md) and [Generative Testing](../cards/20200516171955-generative_testing.md) — falsify policy assumptions and test invariants.

## Step 1: Attribute Errors Before Editing

Inspect misclassifications on the **eval** split using the ID manifest to look up raw records. Never re-prompt or retrain for a boundary problem that a CEL rule fixes deterministically:

| Failure Type | Signal | Action |
|--------------|--------|--------|
| Extraction / Schema Error | Extracted facts are wrong, noisy, or missing a discriminating signal | Edit schema or add atomic question, then re-score |
| Decision / Boundary Error | Extracted facts are right, but thresholds or boolean logic misclassified | Edit CEL rules and replay offline on cached outputs |

## Step 2: Co-Evolve Typed Schemas and Layered CEL

### Schema Design Rules

- Decompose subjective judgments into **atomic, verifiable facts**.
- Use **zero-negation, affirmative questions** describing what is present (negations confuse embedding similarity).
- Constrain types strictly (closed enums with explicit `UNKNOWN`, booleans, bounded numerics).
- Prune unused fields not referenced in compiled CEL ASTs.
- Version `(schema_version, cel_bundle_version)` as an immutable pair.

### Layered CEL and Hot-Path Speed

- **Layer 1 — Deterministic Overrides**: high-precision allowlists, blocklists, and hard policy invariants (move into **Pre-CEL** when possible).
- **Layer 2 — Composed Signal Rules**: boolean and threshold logic over typed schema fields and calibrated scores.
- **Layer 3 — Uncertainty / Cascade**: accept confident predictions cheaply; escalate borderline cases.
- **AOT compile once**: never parse or compile CEL per request. Put O(1) checks before regexes, keep regexes literal, and use residual AST partial evaluation for static tenant config.

## Step 3: Advanced APO Strategies

### Strategy A: Orthogonal Residual & Stability-Preserving APO

- **Gram-Schmidt filtering**: project candidate axes orthogonal to the active basis in both embedding space and sample space; require strong orthogonality ratio and residual correlation on `train`.
- **Domain-scoped prompt mining**: mine contrastive pairs strictly inside the target domain pool, enforcing zero-negation linting.
- **Newton-damped log-odds residual trees**: update probabilities with small regularized leaf deltas in log-odds space to preserve over 99.5% of previously correct predictions.
- **Periodic FN/FP cluster snapshots**: run Spherical K-Means on `train` errors every 10–25 rounds to surface coherent topic clusters before drafting new heads.

### Strategy B: GA Ex-Ante Multi-Mutation & Causal Audits

- **SoA memoization + parallel GA**: memoize scored feature columns once per generation; evolve multi-edit genomes (add/drop nodes, nested rubrics, sibling heads, tree params) with single-threaded BLAS workers (`OPENBLAS_NUM_THREADS=1`).
- **1-minimal delta-debugging**: prune non-contributing hitchhiker edits in parallel and log exact causal flips (`FP->TN`, `FN->TP`, regressions) per surviving edit.
- **Milestone LOO counterfactuals**: ablate each active node to measure log-loss/AUC delta and inspect named records that flip when the node is removed.
- **Per-node 2x2 diagnostics**: calibrate quadrants on `train` only (`Choice + / -` by `High / Low Confidence`) to catch fuzzy boundaries and pole inversions before promotion.

## Compute and Data Hygiene

- Run heavy Stage 1 embedding jobs once on cheap ephemeral GPUs via [Google Colab CLI and Antigravity Web Integration](../cards/20261216200111-google_colab_cli_antigravity_web.md), [Data Science Work with Google AI Subscription](../cards/20261219064307-data_science_google_ai_subscription.md), or [Antigravity Web, Google Colab, and GCP GPU Workflow](../cards/20261222075409-antigravity_colab_gcp_workflow.md).
- Pull compact vectors and the manifest back to [Python](../cards/python.md) / CPU for fast Stage 2 APO sweeps.
- Keep artifacts versioned and reproducible (good [Devops](../cards/devops.md) practice).

## Promotion Gates Checklist

- All CEL expressions compile and type-check cleanly against the target schema (including negative compile tests).
- Edge cases (`UNKNOWN`, missing fields, Pre-CEL fast-path, escalation branches) and disjoint `train / eval / test` splits pass tests.
- Manifest invariants pass: row parity, unique `(native_id, chunk_idx)`, string IDs, single `embedder_id`, and random re-hash spot checks.
- Hot-path audit confirms zero per-request parsing or compilation; microbenchmark reports p50/p95 latency and fast-path skip rate.
- Final promotion metrics (precision, recall, F1, critical slices) are measured once on the locked **test** split.

## See also (generated)

- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](../cards/20261210092942-gemma_decision.md) *(similarity: 0.92)*
- [Index](index.md) *(similarity: 0.84)*
- [Micromaster Statistics and Data Science](../cards/20201012113409-micromaster_statistics_and_data_science.md)
- [Python](../cards/python.md)
- [APO and Embeddings: Mapping Native IDs to Row Indices and Hashes](../cards/20261224084346-apo_embedding_id_mapping.md) *(similar: 0.90)*
- [AI Agentic Coding](ai_agentic_coding.md) *(similar: 0.84)*
- [AI Coding: Best Practices and Tips](../cards/20261220130003-ai_coding_best_practices.md) *(similar: 0.83)*
