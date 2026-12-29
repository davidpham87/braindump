---
title: AI Agentic Coding
date: 2026-12-24
aliases:
  - AI Agentic Coding
  - Agentic Coding Deck
  - Managing Complexity with AI Agents
tags:
  - ai
  - ai_coding
  - simplicity
  - determinism
  - design
  - property_based_testing
  - problem-solving
  - devops
  - tooling
id: 7694b2d7-6fa5-418d-a369-6ad2d0830e2a
---

# AI Agentic Coding

LLMs write code faster than a human can read it. The bottleneck is no longer typing speed — it is **controlling complexity** inside a limited context window.

This deck connects practical agent workflows to the design, reasoning, and testing cards in this vault. Start with [AI Coding: Best Practices and Tips](../cards/20261220130003-ai_coding_best_practices.md).

## The Agentic Control Loop

```text
+------------------+     +-------------------+     +---------------------+
| 1. Frame & Bound | --> | 2. Small Pieces   | --> | 3. Verify & Falsify |
| scope, contracts |     | pure data, <20L   |     | PBT, types, LSP     |
+------------------+     +-------------------+     +----------+----------+
         ^                                                    |
         |                                                    v
+--------+---------+                               +----------+----------+
| 5. Distill       | <---------------------------- | 4. Fresh Review     |
| skills & scripts |                               | simplicity, diffs   |
+------------------+                               +---------------------+
```

Keep each loop tight and deterministic. Move repeated checks out of prompts and into runnable scripts, linters, and skills.

## Dealing with Complexity

### Separate Concerns (Un-Complect First)

- [Simple Made Easy](../cards/20200502122138-simple_made_easy.md) — distinguish **simple** (unbraided) from **easy** (familiar). Agents default to easy-but-complected code unless constrained.
- [Effective Programs - 10 years of clojure](../cards/20200504213118-effective_programs_10_years_of_clojure.md) — favor small, composable building blocks over monolithic frameworks.
- [Design](../cards/20200430190921-design.md) — agree on boundaries and data contracts before parallel edits.
- [Rich Hickey](../cards/20200504213225-rich_hickey.md) — values over mutable state, open maps over rigid class trees.

### Constrain Size and Surface Area

- Enforce small blast radius per commit: one focused goal, disjoint owned files, minimal diffs.
- Keep functions short and modules focused so both humans and subagents fit them cleanly in context.
- Capture deterministic rules as code (formatters, AST checks, static analyzers) instead of repeating prose reminders.

### Separate Control from Compute

- Keep planning, Git, editing, and light tests on a small control sandbox.
- Offload heavy GPU/TPU or batch runs to ephemeral compute with durable storage exchange:
    - [Google Colab CLI and Antigravity Web Integration](../cards/20261216200111-google_colab_cli_antigravity_web.md)
    - [Data Science Work with Google AI Subscription](../cards/20261219064307-data_science_google_ai_subscription.md)
    - [Antigravity Web, Google Colab, and GCP GPU Workflow](../cards/20261222075409-antigravity_colab_gcp_workflow.md)

## Reasoning, Skepticism, and Independent Review

- [How to Solve it](../cards/20220104113109-how_to_solve_it.md) — understand the problem, devise a plan, carry it out, review the result.
- [Problem Solving](../blog/20220103-how_i_solve_problems.md) — practical debugging and decomposition workflow.
- [Scientific Method: Skepticism](../cards/20220103-skepticism.md) — guard against confirmation bias and premature conclusions in agent outputs.
- [Bad Science](../cards/20220104115124-bad_science.md) — demand evidence, logs, and reproducible commands, not confident summaries.
- [Postmortem](../cards/20200517212936-postmortem.md) — turn failures into durable invariants and harness rules.

**Rule of thumb**: Split execution (fast System 1 worker) from audit (slower System 2 reviewer). A fresh reviewer escapes the implementation tunnel vision.

## Specs, Testing, and Verification

- [Specs](../cards/20200430235013-specs.md) — explicit data contracts catch drift before integration.
- [Generative Testing](../cards/20200516171955-generative_testing.md) and [John Hughes](../cards/20200516210112-john_hughes.md) — ask agents to invent invariants and round-trip properties, not only happy-path examples.
- [Web App Testing](../cards/20210131100641-webapp_testing.md) — verify rendered UI state and user flows end to end.
- [Statistical Traps](../cards/20220427105143-statistical_traps.md) — watch for small-sample illusions and overfitting during evaluation.

## Data-First Codebases Help Agents

Plain immutable data reduces hidden state an agent must simulate mentally:

- [Clojure](clojure.md) — deck on functional design, specs, and indirection.
- [Why Clojure?](../cards/20200504204808-why_clojure.md) and [Clojure Functional Programming Principles](../cards/20200524185034-clojure_functional_programming_principles.md)
- [edn and transit](../cards/20200504212017-edn_and_transit.md) and [Datascript](../cards/20200823205222-datascript.md) — portable, queryable plain data.
- [Clojure Debug](../cards/20200514104809-clojure_debug.md) — REPL-driven interactive inspection.
- [easy-cv: Local-First CV Fact Archive](../cards/20261220061225-easy_cv.md) — real local-first data-driven app example.
- [gemma-decision](../cards/20261210092942-gemma_decision.md) — separating expensive Stage 1 perception from cheap Stage 2 rules.

## Quick Card Map

| Concern | Key Cards |
|---------|-----------|
| Complexity & design | [Simple Made Easy](../cards/20200502122138-simple_made_easy.md), [Design](../cards/20200430190921-design.md), [Effective Programs](../cards/20200504213118-effective_programs_10_years_of_clojure.md) |
| Agent workflow | [AI Coding Best Practices](../cards/20261220130003-ai_coding_best_practices.md), [CLI Arguments](../cards/20200430154352-cli_arguments.md), [Multiple Environment](../cards/20200430154528-multiple_environment.md) |
| Reasoning & audits | [How to Solve it](../cards/20220104113109-how_to_solve_it.md), [Skepticism](../cards/20220103-skepticism.md), [Postmortem](../cards/20200517212936-postmortem.md) |
| Specs & testing | [Specs](../cards/20200430235013-specs.md), [Generative Testing](../cards/20200516171955-generative_testing.md), [Web App Testing](../cards/20210131100641-webapp_testing.md) |
| Control vs. compute | [Colab CLI](../cards/20261216200111-google_colab_cli_antigravity_web.md), [Google AI Subscription](../cards/20261219064307-data_science_google_ai_subscription.md), [GCP GPU Workflow](../cards/20261222075409-antigravity_colab_gcp_workflow.md) |
| Applied projects | [gemma-decision](../cards/20261210092942-gemma_decision.md), [easy-cv](../cards/20261220061225-easy_cv.md), [APO ID Mapping](../cards/20261224084346-apo_embedding_id_mapping.md) |

## See also (generated)

- [AI Coding: Best Practices and Tips](../cards/20261220130003-ai_coding_best_practices.md) *(similarity: 0.95)*
- [Applied Clojure](../cards/20200430155637-applied_clojure.md)
- [Design](../cards/20200430190921-design.md)
- [Devops](../cards/devops.md)
- [Fact-Check: Emerald Book on "Rogue AI" Incidents](../cards/20261229075633-fact_check_emerald_book_rogue_ai_incidents.md)
- [Index](index.md) *(similarity: 0.86)*
- [Simple Made Easy](../cards/20200502122138-simple_made_easy.md)
- [Generative Testing](../cards/20200516171955-generative_testing.md) *(similar: 0.85)*
- [APO for Policies Classifier with Decision Models](apo_policies_decision_models.md) *(similar: 0.84)*
- [Effective Programs - 10 years of clojure](../cards/20200504213118-effective_programs_10_years_of_clojure.md) *(similar: 0.84)*
