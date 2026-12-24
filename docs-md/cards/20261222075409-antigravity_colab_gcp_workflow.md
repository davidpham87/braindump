---
title: "Antigravity Web, Google Colab, and GCP GPU Workflow"
date: 2026-12-22
aliases:
  - GCP L4 Spot
  - Antigravity GCP Colab
  - Cloud Batch Spot Workflow
tags:
  - gcp
  - google_cloud
  - cloud_batch
  - gcs
  - spot_vm
  - google_colab
  - colab_cli
  - antigravity
  - gdrive
  - gpu_computing
  - machine_learning
  - data_science
  - devops
  - tooling
refs:
  - "https://cloud.google.com/batch/docs"
id: 24060708-32af-45df-aeb7-438067079491
---

# Antigravity Web, Google Colab, and GCP GPU Workflow

A complete workflow pairs three layers for [Python](python.md) and ML work:

1. **Antigravity Web**: Control plane for code, Git, planning, and CLI orchestration.
2. **Google Colab**: Fast, bursty GPU or TPU kernels funded by Google AI compute units.
3. **GCP (Cloud Batch / GCE Spot)**: Unattended, auto-terminating NVIDIA L4 Spot jobs funded by GCP credits.

This note extends [Google Colab CLI and Antigravity Web Integration](20261216200111-google_colab_cli_antigravity_web.md) and [Data Science Work with Google AI Subscription](20261219064307-data_science_google_ai_subscription.md) for workloads like [gemma-decision](20261210092942-gemma_decision.md).

## Architecture

```text
+-------------------------------------------------------------------+
| Antigravity Web VM (Control Plane)                                |
| 2 vCPU, 7.8 GiB RAM, Ubuntu 24.04 (CPU only)                      |
| Code, Git, tests, orchestration (colab / gdrive / gcloud CLIs)    |
+---------------+----------------------------------+----------------+
                |                                  |
   google-colab-cli (compute units)      gcloud HTTPS APIs (credits)
                v                                  v
+-------------------------------+  +--------------------------------+
| Google Colab (Interactive)    |  | GCP Cloud Batch / GCE (Spot)   |
| T4 / L4 / A100 / v6e1         |  | g2-standard-4 (1x L4, 24 GB)   |
| Live remote kernel            |  | Auto-deletes VM on job exit    |
+---------------+---------------+  +---------------+----------------+
                |                                  |
         mount / sync                    same-region GCS (0 egress)
                v                                  v
+-------------------------------+  +--------------------------------+
| Google Drive (Durable I/O)    |  | GCS Bucket (EUROPE-WEST1)      |
| inputs/ datasets/             |  | runs/<RUN_ID>/ inputs, ckpts,  |
| checkpoints/ results/         |  | logs, and results.json         |
+-------------------------------+  +--------------------------------+
```

Keep the [UNIX](unix.md) control VM light. Pull only compact metrics, plots, and summaries back into Git.

## When to Use Each Layer

| Layer | Best For | Storage | Cost & Lifecycle |
|-------|----------|---------|------------------|
| Antigravity Web | Code, Git, tests, light analysis | Repo + small local files | Always-on CPU sandbox |
| Google Colab | Short interactive GPU/TPU bursts | Google Drive (`gdrive`) | Compute units; stop manually with `colab stop` |
| GCP Cloud Batch (Spot) | Repeatable, unattended GPU runs | Same-region GCS bucket | GCP credits; auto-deletes VM on exit |
| GCP GCE Spot VM | Interactive debugging or persistent disk | Same-region GCS + boot disk | GCP credits; use hard max-run fuse |

**Rule of thumb**: Use Colab for quick exploration and T4/A100/TPU checks. Use GCP Cloud Batch on `g2-standard-4` Spot for repeatable L4 jobs with automatic preemption retry and zero idle burn.

## Authentication and Project Modes

Antigravity Web avoids interactive browser logins for both compute backends:

- **Google Colab**: Load `COLAB_OAUTH_REFRESH_TOKEN` into `keyrings.alt` as described in [Data Science Work with Google AI Subscription](20261219064307-data_science_google_ai_subscription.md).
- **GCP**: Use the keyless OAuth plugin (`google-cloud-agy-remote-beta`) with preinstalled `gcloud`. Never run `gcloud auth login`, create service account keys, or write API keys into GCS, startup scripts, or Cloud Logging.
- **Project mode**:
    - **Starter Tier**: Billing-free sandbox for demos (pre-enabled Cloud Run, Firestore, Firebase Auth). Do not use it for GPU quota.
    - **Standard billed project**: Required for GPU quotas, Spot VMs, Cloud Batch, and regional GCS buckets.

Mandatory `gcloud` habits from automated agents (good [Devops](devops.md) practice):

- Pass `--quiet` on every command and `--limit=<N>` on `list` and `logging read`.
- Pass `--project="${PROJECT_ID}"` and `--billing-project="${PROJECT_ID}"` on project-scoped `compute`, `batch`, `storage`, `logging`, and `quotas` calls.
- Omit `--billing-project` on `gcloud projects`, `services`, `billing`, and `config`.
- Check creds with a boolean test (`test -n ...`) instead of printing token files.

## Preferred GCP Pattern: Cloud Batch L4 Spot

Hardware defaults in Belgium (`europe-west1`):

- Valid L4 zones: `europe-west1-b` and `europe-west1-c` (G2/L4 is unavailable in `europe-west1-d`).
- Default VM: `g2-standard-4` (1x NVIDIA L4 24 GB VRAM, 4 vCPU, 16 GiB RAM; `$0.466/hr` Spot vs. `$0.778/hr` on-demand). Use `g2-standard-8` only if data loading is CPU/RAM-bound.
- Storage: Private `EUROPE-WEST1` GCS bucket for zero intra-region egress.

### Pre-Flight Checks

Verify quotas (`GPUS_ALL_REGIONS >= 1` and regional `PREEMPTIBLE_NVIDIA_L4_GPUS >= 1`) and confirm zero orphaned jobs or VMs before starting a run:

```bash
gcloud compute project-info describe \
  --project="${PROJECT_ID}" --billing-project="${PROJECT_ID}" \
  --flatten="quotas[]" \
  --format="csv(quotas.metric,quotas.limit,quotas.usage)" --quiet

gcloud compute instances list \
  --project="${PROJECT_ID}" --billing-project="${PROJECT_ID}" \
  --limit=20 --quiet

gcloud batch jobs list --location="europe-west1" \
  --project="${PROJECT_ID}" --billing-project="${PROJECT_ID}" \
  --limit=20 --quiet
```

### Submit an Auto-Terminating Job

Cloud Batch uses HTTPS APIs (no SSH needed), schedules across `europe-west1-b` and `europe-west1-c`, retries on preemption (`maxRetryCount`), and deletes the VM immediately after exit.

```json
{
  "taskGroups": [{
    "taskSpec": {
      "runnables": [{
        "script": {
          "text": "set -eu\nnvidia-smi\ngcloud storage cp gs://${BUCKET}/runs/${RUN_ID}/run.py /tmp/run.py --quiet\npython3 /tmp/run.py\ngcloud storage cp /tmp/results.json gs://${BUCKET}/runs/${RUN_ID}/results.json --quiet"
        }
      }],
      "maxRunDuration": "7200s",
      "maxRetryCount": 2
    },
    "taskCount": 1,
    "parallelism": 1
  }],
  "allocationPolicy": {
    "instances": [{
      "installGpuDrivers": true,
      "policy": {
        "machineType": "g2-standard-4",
        "provisioningModel": "SPOT"
      }
    }],
    "location": {
      "allowedLocations": ["zones/europe-west1-b", "zones/europe-west1-c"]
    }
  },
  "logsPolicy": { "destination": "CLOUD_LOGGING" }
}
```

### Live-Tested Cloud Batch Gotchas

- **Omit** `reservation: NO_RESERVATION` when `provisioningModel` is `SPOT`. Including it triggers `CODE_GCE_UNSUPPORTED_OPERATION` before VM creation.
- **Use POSIX** `set -eu` inside `script.text`. Cloud Batch runs inline scripts under `/bin/sh` (`dash`), where `set -o pipefail` fails immediately with exit code 2.
- **Account for driver install time**: `installGpuDrivers: true` takes about 3 minutes before switching from `SCHEDULED` to `RUNNING`.
- **Checkpoint to GCS**: Save intermediate state to `gs://${BUCKET}/runs/${RUN_ID}/` so Spot preemption never loses long progress.
- **Container GCS access**: Default Batch host images include `gcloud`; isolated `container` runnables should mount GCS via Batch `volumes`.

## Interactive Fallback: GCE Spot VM

Use a standalone Spot VM only when you need interactive debugging or a persistent disk. Always attach a hard auto-kill duration and use IAP tunneling instead of a public SSH port:

```bash
gcloud compute instances create "l4-spot-dev" \
  --project="${PROJECT_ID}" --billing-project="${PROJECT_ID}" \
  --zone="europe-west1-b" --machine-type="g2-standard-4" \
  --provisioning-model="SPOT" --instance-termination-action="DELETE" \
  --max-run-duration="2h" --maintenance-policy="TERMINATE" \
  --image-family="ubuntu-accelerator-2404-amd64-with-nvidia-580" \
  --image-project="ubuntu-os-accelerator-images" \
  --boot-disk-size="100GB" --boot-disk-type="pd-balanced" \
  --scopes="cloud-platform" --quiet

gcloud compute ssh "l4-spot-dev" \
  --project="${PROJECT_ID}" --billing-project="${PROJECT_ID}" \
  --zone="europe-west1-b" --tunnel-through-iap \
  --command="nvidia-smi" --quiet
```

Retry in `europe-west1-c` if `europe-west1-b` has a Spot stockout. Delete the VM and disk immediately after saving results to GCS.

## Zero-Leak Cost Checklist

- Colab: Run `colab stop -s <name> && colab sessions` after uploading outputs to Drive.
- GCP Batch: Verify `gcloud batch jobs list` has no stuck jobs and read final output from Cloud Logging or GCS.
- GCP GCE: Run `gcloud compute instances delete ... --delete-disks="all"` and confirm `instances list` is empty.
- Storage handoff: Keep large datasets in Drive (for Colab) or regional GCS (for GCP); pull only compact reports into Antigravity Web and Git.

## Source

- https://cloud.google.com/batch/docs
- https://cloud.google.com/compute/docs/instances/spot
- https://github.com/googlecolab/google-colab-cli
- https://antigravity.google/docs/remote-agents/

```bibtex
@misc{googlecloudbatch2026,
  author       = {{Google Cloud}},
  title        = {Google Cloud Batch and Compute Engine Spot VMs Documentation},
  year         = {2026},
  howpublished = {\url{https://cloud.google.com/batch/docs}},
  note         = {Reference for auto-terminating Spot GPU jobs on g2-standard-4}
}
```

## See also (generated)

- [AI Agentic Coding](../decks/ai_agentic_coding.md)
- [APO and Embeddings: Mapping Native IDs to Row Indices and Hashes](20261224084346-apo_embedding_id_mapping.md)
- [APO for Policies Classifier with Decision Models](../decks/apo_policies_decision_models.md)
- [Devops](devops.md)
- [Google Colab CLI and Antigravity Web Integration](20261216200111-google_colab_cli_antigravity_web.md) *(similarity: 0.94)*
- [Micromaster Statistics and Data Science](20201012113409-micromaster_statistics_and_data_science.md)
- [Python](python.md)
- [Data Science Work with Google AI Subscription](20261219064307-data_science_google_ai_subscription.md) *(similar: 0.94)*
- [gemma-decision: Cached EmbeddingGemma 2 & Compiled CEL Inference](20261210092942-gemma_decision.md) *(similar: 0.81)*
- [TODO](../todo.md) *(similar: 0.80)*
- [Multipass](20200505093126-multipass.md) *(similar: 0.80)*
