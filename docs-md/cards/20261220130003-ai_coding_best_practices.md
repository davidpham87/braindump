---
title: "AI Coding: Best Practices and Tips"
date: 2026-12-20
aliases:
  - ai-coding
  - ai-coding-best-practices
  - AI coding best practices
tags:
  - braindump
  - ai
  - ai_coding
  - simplicity
  - determinism
  - property_based_testing
id: a5e42c00-34ca-495e-99e5-0069f75232e5
---

# AI Coding: Best Practices and Tips

LLM throughput and feedback loops produce code faster than I can write it manually. Limited context still makes it hard for one model to enforce every constraint. Split work across focused subagents: each solves one part; others check independent constraints.

## Practices

- **Fundamentals first**: apply [How to Solve It](20220104113109-how_to_solve_it.md) and [Simple Made Easy](20200502122138-simple_made_easy.md). Prefer simplicity over complecting and composition over inheritance; design pieces that can reconstruct the whole.
- **Determinism over randomness**: capture repeated work in skills, scripts, and references. The same input should produce the same output with less context loaded.
- **System 1 and System 2**: spend thinking budget and subagents only where many constraints need verification; prefer workflows that need no System 2 check.
- **Constraints enable simplicity**: in [Clojure](../decks/clojure.md), keep functions below 20 lines and namespaces below 500 lines. For documents, use Simplified Technical English and fixed formats: tweet-like notes, 90-second YouTube Shorts scripts with image cues, and audience-specific blog posts.
- **Independent review**: always request a separate abstraction and simplicity review. A fresh agent with different constraints can escape the implementation funnel view.
- **Grounding**: use LSP and local RAG with Gemini/EmbeddingGemma embeddings to save tokens and search local content; see [gemma-decision](20261210092942-gemma_decision.md) for cached embeddings.
- **Property-based testing**: ask agents to discover invariants and intelligent properties, not only example tests; see [Generative Testing](20200516171955-generative_testing.md).

## See also

- [Rich Hickey](20200504213225-rich_hickey.md)
- [Design](20200430190921-design.md)
- [easy-cv: Local-First CV Fact Archive](20261220061225-easy_cv.md)

## See also (generated)

- [AI Agentic Coding](../decks/ai_agentic_coding.md)
- [Simple Made Easy](20200502122138-simple_made_easy.md) *(similarity: 0.84)*
- [Design](20200430190921-design.md) *(similar: 0.85)*
- [Effective Programs - 10 years of clojure](20200504213118-effective_programs_10_years_of_clojure.md) *(similar: 0.85)*
- [Generative Testing](20200516171955-generative_testing.md) *(similar: 0.84)*
- [Clojure Functional Programming Principles](20200524185034-clojure_functional_programming_principles.md) *(similar: 0.83)*
