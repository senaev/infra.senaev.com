#!/usr/bin/env bash
set -euo pipefail

# Cancels this GitHub Actions run and waits until GitHub stops the job.
# The request is repeated: a job that starts during a cancellation can miss it, and then it blocks
# the next deployment until it ends.

for _ in {1..30}; do
  gh run cancel "$GITHUB_RUN_ID" || true
  sleep 10
done

echo "❌ GitHub did not stop the job"
exit 1
