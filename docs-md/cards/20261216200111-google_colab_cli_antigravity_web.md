---
title: Google Colab CLI and Antigravity Web Integration
date: 2026-12-16
aliases:
  - colab-cli
  - google-colab-cli
  - Google Colab CLI
  - Antigravity Web Colab
tags:
  - colab_cli
  - google_colab
  - antigravity
  - cli
  - python
  - gpu_computing
  - machine_learning
  - devops
  - tooling
refs:
  - "https://github.com/googlecolab/google-colab-cli"
id: 2c5bd851-efe1-428c-b92a-dce1a232affd
---

# Google Colab CLI and Antigravity Web Integration

[Google Colab CLI](https://github.com/googlecolab/google-colab-cli) (`colab`) lets you start and control Google Colab CPU, GPU, and TPU runtimes from a Linux or macOS shell.

With **Antigravity Web**, this separates two jobs: the agent works inside a small cloud CPU sandbox, and Colab provides on-demand accelerators when heavy compute is needed.

## How They Fit Together

- **Control vs. compute**: Antigravity Web handles code, Git, planning, and light [Python](python.md) work on a standard [UNIX](unix.md) CPU VM. When a task needs a GPU or TPU (for example, Stage 1 embedding work in [gemma-decision](20261210092942-gemma_decision.md)), the agent calls `colab` to run that step remotely.
- **Two separate directions**:
    - **Agent to Colab (`google-colab-cli`)**: An external agent creates, runs, and stops remote Colab VMs from its shell.
    - **Agent inside Colab (`agy`)**: The Antigravity CLI also runs inside a Colab notebook runtime next to the kernel.
- **Optional browser view**: Run `colab url -s <name>` to open the Colab web UI on an existing CLI session instead of starting a new VM.

## Mental Model

A `colab` session is a **live, billed remote kernel**.

- Each CLI call runs one action and exits.
- Python state (imports and variables) stays alive inside the remote kernel until you restart the kernel or stop the VM.
- Stop the VM when work ends so it does not waste compute units.

| Command | Action |
|---------|--------|
| `colab new -s NAME --gpu T4` | Start a GPU or TPU runtime |
| `colab run --gpu T4 script.py` | Start, run one script, and stop automatically |
| `colab exec -s NAME --timeout 0 -f script.py` | Run a local Python script on the VM |
| `colab ssh -s NAME -- CMD` | Run one shell command on the VM |
| `colab install -s NAME PKG...` | Install packages on the VM |
| `colab upload / download` | Copy files to or from the VM |
| `colab sessions / usage` | Check active runtimes and compute units |
| `colab stop -s NAME` | Stop the VM and end billing |

## Safe Habits for Automated Agents

- **Keep auth headless**: Use Application Default Credentials (`--auth=adc`) or a stored refresh token instead of interactive browser logins. See [Data Science Work with Google AI Subscription](20261219064307-data_science_google_ai_subscription.md) for the refresh-token setup.
- **Avoid interactive commands**: Do not run interactive REPLs, mounts, or bare SSH sessions from automated scripts. Pass commands explicitly instead.
- **Always name sessions**: Pass `-s <name>` so commands target the right VM.
- **Isolate parallel runs**: Use `--config <path>` when multiple agents run at the same time (good [Devops](devops.md) practice).
- **Stop what you start**: Always run `colab stop -s <name>` after saving outputs.

## Quickstart

```bash
# Install the CLI and Antigravity plugin
uv tool install google-colab-cli
agy plugin install https://github.com/googlecolab/google-colab-cli

# Run a one-shot GPU job (starts VM, runs script, stops VM)
colab run --gpu T4 train.py

# Or manage a named session directly
colab new -s train --gpu T4
colab install -s train torch transformers
colab exec -s train --timeout 0 -f train.py
colab download -s train /content/model.pt ./model.pt
colab stop -s train
```

## Source

- https://github.com/googlecolab/google-colab-cli
- https://antigravity.google/docs/remote-agents/
- https://antigravity.google/docs/getting-started/

```bibtex
@misc{google2026colabcli,
  author       = {{Google Colab Team}},
  title        = {Google Colab CLI: A Command-Line Interface for Google Colab},
  year         = {2026},
  howpublished = {\url{https://github.com/googlecolab/google-colab-cli}},
  note         = {Apache-2.0 open-source CLI and Google Antigravity plugin}
}
```

## See also (generated)

- [AI Agentic Coding](../decks/ai_agentic_coding.md)
- [Antigravity Web, Google Colab, and GCP GPU Workflow](20261222075409-antigravity_colab_gcp_workflow.md) *(similarity: 0.94)*
- [APO for Policies Classifier with Decision Models](../decks/apo_policies_decision_models.md)
- [CLI Arguments](20200430154352-cli_arguments.md)
- [Data Science Work with Google AI Subscription](20261219064307-data_science_google_ai_subscription.md) *(similarity: 0.93)*
- [Devops](devops.md) *(similarity: 0.81)*
- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](20261210092942-gemma_decision.md) *(similarity: 0.82)*
- [Python](python.md)
- [Multipass](20200505093126-multipass.md) *(similar: 0.81)*
