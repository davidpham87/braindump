---
title: Data Science Work with Google AI Subscription
date: 2026-12-19
aliases:
  - Google AI Subscription Data Science
  - Antigravity Colab Workflow
tags:
  - data_science
  - google_colab
  - colab_cli
  - antigravity
  - machine_learning
  - python
  - gpu_computing
  - devops
  - tooling
  - gdrive
refs:
  - "https://github.com/googlecolab/google-colab-cli"
id: c729e6ac-3560-4d2a-951f-39bdb51b065e
---

# Data Science Work with Google AI Subscription

A Google AI subscription supports low-cost [Python](python.md) and machine learning work by splitting three independent roles:

1. **Antigravity Web**: Control plane for code, Git, planning, and light analysis.
2. **Google Colab**: Cheap, bursty GPU or TPU compute when a job needs accelerators.
3. **Google Drive**: Durable storage that connects the other two layers.

This note pairs with [Google Colab CLI and Antigravity Web Integration](20261216200111-google_colab_cli_antigravity_web.md) and supports projects like [gemma-decision](20261210092942-gemma_decision.md).

## Architecture

```text
+-----------------------+       +-------------------------+
| Antigravity Web VM    |       | Google Drive            |
| 2 vCPU, 7.8 GiB RAM   |<----->| (Durable I/O Exchange)  |
| 98 GiB disk, Ubuntu   |gdrive | inputs/  datasets/      |
| Code, Git, prep, eval |  CLI  | checkpoints/  results/  |
+-----------+-----------+       +------------+------------+
            |                                ^
            | google-colab-cli               | mount / sync
            | (new / exec / ssh / stop)      v
            |                   +-------------------------+
            +------------------>| Google Colab GPU / TPU  |
                                | T4 / L4 / A100 / v6e1   |
                                | Ephemeral compute units |
                                +-------------------------+
```

Each layer has one job. Compute is temporary. Storage is durable. Orchestration stays light.

## Antigravity Web VM Size

Observed specs for the remote cloud sandbox in Antigravity Web (`antigravity.google.com`):

| Resource | Observed Spec |
|----------|---------------|
| CPU | 2 vCPU (`Intel Xeon @ 2.30GHz`, `x86_64`) |
| Memory | 7.8 GiB RAM + 8.0 GiB swap |
| Disk | 98 GiB root disk (85 GiB free) |
| OS | Ubuntu 24.04 (CPU only) |

Use this [UNIX](unix.md) sandbox for editing, Git, light data prep, and result checks. Always watch for [Statistical Traps](20220427105143-statistical_traps.md) when you test on small samples here. Send heavy GPU or TPU jobs to Colab.

## Linking Google Colab for Cheap Compute

Use `google-colab-cli` (`colab`) to borrow Colab accelerators using compute units from your Google AI plan.

| Goal | Command |
|------|---------|
| Check balance | `colab usage` |
| Start a GPU VM | `colab new -s job --gpu T4` |
| Run a script | `colab exec -s job --timeout 0 -f script.py` |
| One-shot job | `colab run --gpu T4 script.py` |
| Stop billing | `colab stop -s job && colab sessions` |

Key habits:

- Pass `--timeout 0` on `colab exec` so quiet downloads or training do not time out.
- Pass a script file with `-f <script.py>`, not inline shell strings.
- Flush progress logs (`flush=True`) from long jobs so you can monitor them.
- Always stop the VM when done (good [Devops](devops.md) cost hygiene).

## Always-Available Auth with a Refresh Token

Headless Linux containers have no desktop keyring daemon. Without one, plain `keyring` drops tokens after each command.

Install `keyrings.alt` with `google-colab-cli` so credentials persist on disk:

```bash
pip install -q google-colab-cli keyrings.alt
```

Store your refresh token in the `COLAB_OAUTH_REFRESH_TOKEN` environment variable. Never print tokens or paste them into chat.

1. **Get the token once locally** after one interactive login:

```bash
python3 -c 'import json, keyring; print(json.loads(keyring.get_password("google-colab-cli", "oauth_token"))["refresh_token"])'
```

2. **Load the token on any fresh VM** with an expired timestamp so the client refreshes silently on the next `colab` command:

```python
import json, os
from importlib import resources
import keyring
from colab_cli.auth import KEYRING_SERVICE_NAME, KEYRING_USERNAME, PUBLIC_SCOPES

raw = os.environ["COLAB_OAUTH_REFRESH_TOKEN"].strip()
cfg = json.loads(
    resources.files("colab_cli").joinpath("oauth_config.json").read_text()
)["installed"]
payload = {
    "token": None,
    "refresh_token": raw,
    "token_uri": cfg["token_uri"],
    "client_id": cfg["client_id"],
    "client_secret": cfg["client_secret"],
    "scopes": list(PUBLIC_SCOPES),
    "expiry": "1970-01-01T00:00:00Z",
}
keyring.set_password(KEYRING_SERVICE_NAME, KEYRING_USERNAME, json.dumps(payload))
```

## Google Drive as Exchange for I/O

Use Google Drive as the shared folder between Antigravity Web and Colab. Do not push large datasets through the small agent sandbox.

Keep four simple folders:

- `inputs/` — configs and job parameters.
- `datasets/` — versioned Parquet or tarball bundles.
- `checkpoints/` — saved weights from long runs.
- `results/` — compact metrics, logs, and plots.

Workflow:

1. Upload inputs to Drive from Antigravity Web with `gdrive`.
2. Start a Colab GPU VM, copy inputs to local `/content` disk, run the job, and save checkpoints and `results/` back to Drive.
3. Pull compact `results/` into Antigravity Web for review and Git commits.
4. Stop the Colab VM right after the upload finishes.

This pattern keeps artifacts safe when Colab VMs stop, avoids filling the 98 GiB sandbox disk, and ensures you only pay for GPU time while jobs actually run.

## Source

- https://github.com/googlecolab/google-colab-cli
- https://antigravity.google/docs/remote-agents/
- https://colab.research.google.com/

```bibtex
@misc{google2026colabcli,
  author       = {{Google Colab Team}},
  title        = {Google Colab CLI: A Command-Line Interface for Google Colab},
  year         = {2026},
  howpublished = {\url{https://github.com/googlecolab/google-colab-cli}},
  note         = {Apache-2.0 open-source CLI for remote Colab runtimes}
}
```

## See also (generated)

- [AI Agentic Coding](../decks/ai_agentic_coding.md)
- [Antigravity Web, Google Colab, and GCP GPU Workflow](20261222075409-antigravity_colab_gcp_workflow.md) *(similarity: 0.94)*
- [APO for Policies Classifier with Decision Models](../decks/apo_policies_decision_models.md)
- [Devops](devops.md)
- [Google Colab CLI and Antigravity Web Integration](20261216200111-google_colab_cli_antigravity_web.md) *(similarity: 0.93)*
- [Micromaster Statistics and Data Science](20201012113409-micromaster_statistics_and_data_science.md)
- [Python](python.md)
- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](20261210092942-gemma_decision.md) *(similar: 0.81)*
- [TODO](../todo.md) *(similar: 0.79)*
- [Clojure for Data Science](20210409170511-clojure_for_data_science.md) *(similar: 0.79)*
