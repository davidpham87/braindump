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

A Google AI subscription provides a practical, low-cost stack for solo
[Python](python.md) and machine learning work
by splitting orchestration, accelerator compute, and durable storage across
three Google-managed services: **Antigravity Web** (control plane), **Google Colab**
(ephemeral GPU/TPU compute), and **Google Drive** (durable I/O exchange).

This note complements
[Google Colab CLI and Antigravity Web Integration](20261216200111-google_colab_cli_antigravity_web.md)
by focusing on observed sandbox sizing, persistent headless OAuth
authentication, and a Drive-backed data exchange pattern for workloads such as
[gemma-decision](20261210092942-gemma_decision.md).

## Architecture

```text
+-----------------------+       +-------------------------+
| Antigravity Web VM    |       | Google Drive            |
| 2 vCPU, 7.8 GiB RAM   |<----->| (Durable I/O Exchange)  |
| 98 GiB disk, Ubuntu   |gdrive | inputs/  datasets/      |
| Code, Git, prep, eval |  CLI  | checkpoints/  results/  |
+-----------+-----------+       +------------+------------+
            |                                ^
            | google-colab-cli               | mount / API sync
            | (colab new/exec/ssh/stop)      v
            |                   +-------------------------+
            +------------------>| Google Colab GPU / TPU  |
                                | T4 / L4 / A100 / v6e1   |
                                | Fast /content scratch   |
                                | Ephemeral compute units |
                                +-------------------------+
```

The three layers have distinct roles:

- **Antigravity Web VM**: always-on orchestration, code editing, Git, light
    data preparation, unit/property tests, and result summarization.
- **Google Colab**: bursty, billed-per-use GPU/TPU compute funded by Google AI
    subscription compute units.
- **Google Drive**: persistent artifact store decoupling short-lived compute
    sessions from datasets, checkpoints, and outputs.

## Antigravity Web App & VM Size

Observed remote Linux cloud sandbox specifications in Antigravity Web
(`antigravity.google.com`):

| Resource | Observed Spec |
|----------|---------------|
| CPU | `2 vCPU` (`Intel(R) Xeon(R) CPU @ 2.30GHz`, `x86_64`) |
| Memory | `7.8 GiB` RAM + `8.0 GiB` swap |
| Disk | `98 GiB` overlay root filesystem (`85 GiB` available, ~9% used) |
| OS | Ubuntu 24.04 (remote CPU VM managed by Google) |

Because the sandbox is a modest [UNIX](unix.md)
CPU container with no local GPU, keep it for editing, Git, light feature prep,
CPU benchmarks, and statistical evaluation (staying vigilant against
[Statistical Traps](20220427105143-statistical_traps.md) when comparing
small local samples against full runs). Offload training, embedding, and large
inference sweeps to Colab.

## Linking Google Colab with `google-colab-cli` (Cheap Compute)

`google-colab-cli` (`colab`) lets Antigravity Web agents allocate Colab
accelerators (`T4`, `L4`, `A100`, `v6e1`) using Google AI subscription compute
units instead of spinning up separate cloud GPU infrastructure.

| Task | Command |
|------|---------|
| Check compute units | `colab usage` |
| Provision GPU runtime | `colab new -s <name> --gpu T4` |
| Run local script on GPU | `colab exec -s <name> --timeout 0 -f script.py` |
| One-shot ephemeral job | `colab run --gpu T4 script.py` |
| Non-interactive shell check | `colab ssh -s <name> -- '<cmd>' </dev/null` |
| Stop billing & verify | `colab stop -s <name> && colab sessions` |

### Critical Gotchas

- **Always pass** `--timeout 0` on `colab exec`: the default 30-second silence
    timeout aborts long `pip install` calls, model downloads, or quiet training
    loops.
- **Use** `-f <script.py>`, never a positional shell string: `colab exec` reads
    from a file or piped stdin, not inline shell arguments.
- **Stream subprocess stdout with** `flush=True`: wrap long jobs in a small
    launcher using `subprocess.Popen(..., stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)`
    and print each line with `flush=True` so progress streams live.
- **Mandatory billing stop**: always run `colab stop -s <name> && colab sessions`
    once artifacts are saved (good [Devops](devops.md)
    cost hygiene). Leave pre-existing `[?]` user sessions untouched.

## Always-Available Auth (`COLAB_OAUTH_REFRESH_TOKEN` + `keyrings.alt`)

On headless Linux containers (no GNOME SecretService or D-Bus keyring daemon),
plain `keyring` falls back to `fail.Keyring` and discards OAuth tokens after
every command. Install `keyrings.alt` alongside `google-colab-cli` so
`PlaintextKeyring` persists credentials at
`~/.local/share/python_keyring/keyring_pass.cfg`:

```bash
pip install -q google-colab-cli keyrings.alt
```

Never print tokens or paste them into chat. Store your refresh token in the
`COLAB_OAUTH_REFRESH_TOKEN` environment variable (for example via an
Antigravity secure secret prompt).

### Extract Refresh Token Once Locally

After completing one interactive local sign-in, extract the refresh token:

```bash
python3 -c 'import json, keyring; print(json.loads(keyring.get_password("google-colab-cli", "oauth_token"))["refresh_token"])'
```

### Headless Bootstrap Into Keyring

Inject `COLAB_OAUTH_REFRESH_TOKEN` into `keyring` under
`KEYRING_SERVICE_NAME` (`"google-colab-cli"`) and `KEYRING_USERNAME`
(`"oauth_token"`) using `colab_cli`'s bundled `oauth_config.json` and
`PUBLIC_SCOPES`. Setting `"expiry": "1970-01-01T00:00:00Z"` forces
`google.oauth2.credentials.Credentials` to silently refresh the access token on
the next `colab` command:

```python
import json, os
from importlib import resources
import keyring
from colab_cli.auth import KEYRING_SERVICE_NAME, KEYRING_USERNAME, PUBLIC_SCOPES

raw = os.environ["COLAB_OAUTH_REFRESH_TOKEN"].strip()
if raw.startswith("{"):
    payload = json.loads(raw)
else:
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
print("Colab CLI OAuth token bootstrapped into keyring.")
```

## Google Drive as Exchange for I/O

Use Google Drive as the durable exchange layer between Antigravity Web (via the
`gdrive` plugin CLI) and Colab (via Drive mount or API sync), rather than
piping large files directly through the agent sandbox.

Recommended folder layout (prefer tarball or Parquet bundles over thousands of
tiny files):

- `inputs/` — configs, manifests, and experiment parameters.
- `datasets/` — versioned Parquet/tarball training and evaluation splits.
- `checkpoints/` — periodic model weights saved during long runs.
- `results/` — metrics JSON, predictions, logs, and summary plots.

### Concrete Workflow

1. **Stage inputs**: upload configs and dataset bundles to Drive from
    Antigravity Web using `gdrive`.
2. **Provision & run on Colab**: start a runtime (`colab new -s job --gpu T4`),
    copy inputs from Drive to Colab's fast local `/content` disk, train or run
    inference, and sync checkpoints and `results/` back to Drive.
3. **Inspect locally**: download lightweight `results/` artifacts into
    Antigravity Web via `gdrive` for analysis, plotting, and Git commits.
4. **Stop compute**: run `colab stop -s job && colab sessions` immediately after
    the Drive sync completes.

### Why This Pattern Works

- **Survives ephemeral VMs**: Drive artifacts persist through Colab idle
    timeouts, preemptions, and forced session resets.
- **Avoids sandbox bottlenecks**: large datasets bypass the 2-vCPU Antigravity
    Web VM and its 98 GiB root filesystem.
- **Decouples billing from retention**: GPU compute units are only spent while
    training or evaluating, never while inspecting results or drafting reports.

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

- [Devops](devops.md)
- [Google Colab CLI and Antigravity Web Integration](20261216200111-google_colab_cli_antigravity_web.md) *(similarity: 0.93)*
- [Micromaster Statistics and Data Science](20201012113409-micromaster_statistics_and_data_science.md)
- [Python](python.md) *(similarity: 0.80)*
- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](20261210092942-gemma_decision.md) *(similar: 0.81)*
- [TODO](../todo.md) *(similar: 0.80)*
- [Clojure for Data Science](20210409170511-clojure_for_data_science.md) *(similar: 0.79)*
