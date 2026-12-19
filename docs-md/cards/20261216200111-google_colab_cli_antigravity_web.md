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

[Google Colab CLI](https://github.com/googlecolab/google-colab-cli) (`google-colab-cli`, command `colab`) is Google's official Apache-2.0 command-line tool for provisioning and operating Google Colab CPU, GPU (`T4`, `L4`, `G4`, `A100`, `H100`), and TPU (`v5e1`, `v6e1`) runtimes directly from Linux or macOS shells. Combined with **Antigravity Web** (`antigravity.google.com`), it gives cloud-hosted coding agents a clean way to connect to Colab, allocate hardware accelerators on demand, run [Python](python.md) scripts or notebooks remotely, and pull results back without touching the browser notebook UI.

## How Google Colab CLI Interacts with Antigravity Web

- **Bridging CPU cloud sandboxes to Colab accelerators**: Antigravity Web runs **Remote Agents** inside an isolated, Google-managed cloud Linux VM (with attached GitHub repositories, Google Drive files, or uploaded files) and can also connect to local desktop or CLI instances via **Remote Control**. Because the Remote Agent sandbox is a standard [UNIX](unix.md) CPU container, running `colab` inside it lets the agent offload heavy training, evaluation, or inference workloads (such as GPU/TPU benchmarks for projects like [gemma-decision](20261210092942-gemma_decision.md)) onto provisioned Colab GPUs/TPUs while keeping code editing, Git, and orchestration inside Antigravity Web.
- **Official Google Antigravity plugin**: the `google-colab-cli` repository ships a native `.antigravity-plugin/plugin.json` manifest (`google-colab`) bundling two pieces:
    1. The `colab-operator` skill (`skills/colab-operator/SKILL.md`), which teaches agents the session mental model, authentication scopes, non-TTY execution patterns, and teardown hygiene.
    2. The [Colab MCP Server](https://github.com/googlecolab/colab-mcp) (`mcp_config.json`, launched via `uvx git+https://github.com/googlecolab/colab-mcp`) for interactive notebook-oriented agent workflows.
- **Two complementary directions (avoiding naming confusion)**:
    - **Antigravity Web / Agent -> Colab (`google-colab-cli`)**: an agent running in Antigravity Web (or a local terminal) provisions, drives, and tears down remote Colab VMs using `colab` commands.
    - **Antigravity CLI inside Colab (`agy` in Colab)**: Colab runtimes also embed the Antigravity CLI (`agy`) right beside the notebook kernel (via Colab's Terminal or Command Palette) for interactive, in-notebook agent sessions.
- **Browser handoff**: if a human wants to inspect a runtime that an Antigravity Web agent provisioned, `colab url -s <name>` prints a URL that attaches the Colab Web UI directly to that existing session instead of allocating a second VM. (Otherwise, CLI-created runtimes appear as "Unknown notebook" in Colab Web.)

## Mental Model & Core Commands

A `colab` session corresponds to a **live, billable Jupyter kernel** running on a rented Colab VM (default working directory `/content`). Each CLI command is fire-and-forget, but kernel state (imports, variables, loaded models) **persists** across `colab exec` invocations until `colab restart-kernel` or `colab stop` is called.

| Command | Purpose |
|---------|---------|
| `colab new -s NAME [--gpu GPU] [--tpu TPU] [--high-mem]` | Provision a CPU, GPU (`T4`, `L4`, `G4`, `A100`, `H100`), or TPU (`v5e1`, `v6e1`) runtime |
| `colab run [--gpu GPU] [--tpu TPU] [--keep] SCRIPT [ARGS...]` | Ephemeral one-shot job: `new` + `exec` + `stop` in one command, preserving CPython exit codes |
| `colab exec -s NAME -f FILE` | Stream a local `.py` script or `.ipynb` notebook to the remote kernel (no manual upload needed) |
| `colab ssh -s NAME -- CMD` | Run a one-shot remote shell command over WebSocket SSH with exact exit status |
| `colab install -s NAME [-r FILE \| PKG...]` | Install Python packages on the VM via `uv` (falls back to `pip`) |
| `colab upload / download / ls / rm` | Transfer and manage files via Colab's Jupyter Contents API |
| `colab sessions / status / usage` | List active backend assignments, inspect IDLE/BUSY hardware state, and check compute-unit balance |
| `colab log -s NAME -o out.ipynb` | Export structured session history as `.ipynb`, `.md`, `.txt`, or `.jsonl` |
| `colab stop -s NAME` | Terminate the VM and stop compute-unit billing |

## Authentication & Agent Safety in Antigravity Web

- **Headless authentication (`--auth=adc` vs. `--auth=oauth2`)**: the default `oauth2` flow opens a local browser consent screen and caches tokens in the OS keyring, which is inconvenient inside a headless Antigravity Web VM. For autonomous or remote-VM agents, pass global flag `--auth=adc` before the subcommand using Application Default Credentials minted with all four required scopes (`openid`, `cloud-platform`, `userinfo.email`, and `colaboratory`).
- **Verify credentials vs. VM-side auth**: check active identity and scopes with `colab whoami` or `colab sessions`. Do not confuse CLI authentication with `colab auth`, which injects **VM-side** GCP credentials into the remote kernel (for BigQuery/GCS) and requires an interactive TTY.
- **Non-TTY execution discipline**: autonomous agents should avoid interactive TTY commands (`colab repl`, bare `colab ssh`, `colab auth`, `colab drivemount`) and prefer `colab exec -s <name> -f script.py`, piped `colab exec`, or one-shot `colab ssh -s <name> -- <cmd>`.
- **Accelerator gotchas & cost hygiene**:
    - Always pass an explicit `-s <name>` (omitting it generates a random 6-hex name).
    - Unrecognized `--gpu` values silently fall back to `A100`, and HTTP 400 typically means missing tier quota/entitlement (fall back to `--gpu T4` or CPU).
    - Isolate concurrent or multi-agent runs with `--config /tmp/agent-sessions.json` so parallel agents do not collide on `~/.config/colab-cli/sessions.json` (good [Devops](devops.md) isolation).
    - Always run `colab stop -s <name>` (or use ephemeral `colab run` without `--keep`) so an idle Colab VM does not keep burning compute units after an Antigravity Web session pauses.

## Quickstart

```bash
# 1. Install Colab CLI (uv recommended) and the Antigravity plugin
uv tool install google-colab-cli
agy plugin install https://github.com/googlecolab/google-colab-cli

# 2. Headless auth via ADC (preferred inside remote/cloud agent VMs)
gcloud auth application-default login \
  --scopes=openid,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/colaboratory
colab --auth=adc whoami

# 3. Provision a GPU runtime, install deps, execute local code, pull artifacts, tear down
colab --auth=adc new -s train --gpu T4
colab --auth=adc install -s train torch transformers
colab --auth=adc exec -s train -f train.py
colab --auth=adc download -s train /content/checkpoints/model.pt ./model.pt
colab --auth=adc log -s train -o run_summary.ipynb
colab --auth=adc stop -s train

# 4. Or run an ephemeral one-shot GPU job (auto-provisions & auto-stops)
colab --auth=adc run --gpu L4 train.py --epochs 3 > train_stdout.txt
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

- [CLI Arguments](20200430154352-cli_arguments.md)
- [Data Science Work with Google AI Subscription](20261219064307-data_science_google_ai_subscription.md) *(similarity: 0.93)*
- [Devops](devops.md) *(similarity: 0.81)*
- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](20261210092942-gemma_decision.md) *(similarity: 0.80)*
- [Python](python.md) *(similarity: 0.80)*
- [TODO](../todo.md) *(similar: 0.80)*
