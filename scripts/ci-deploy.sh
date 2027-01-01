#!/usr/bin/env bash
set -euo pipefail

# Publishes the built images as `latest`, syncs provisioning/ and deploys the plan. Run by
# deploy.yml after all checks and builds passed, with a login to ghcr.io.
# Environment: PLAN (output of scripts/deployment_plan.py), SSH_KEY.

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOST=root@senaev.com
REMOTE_PROVISIONING=/k3s-cluster/provisioning

jq -en 'input | (.builds | type == "array") and (.charts | length > 0)' <<< "$PLAN" > /dev/null || { echo "❌ Invalid deployment plan" >&2; exit 1; }

key_file="$(mktemp)"
trap 'rm -f "$key_file"' EXIT
printf '%s\n' "$SSH_KEY" > "$key_file"
ssh_command=(ssh -i "$key_file" -o StrictHostKeyChecking=yes
  -o UserKnownHostsFile="$REPO_ROOT/scripts/ci-known-hosts" -o ServerAliveInterval=30)

mapfile -t repositories < <(jq -r '.builds[].repository' <<< "$PLAN")
for repository in "${repositories[@]}"; do
  echo "👉 Publishing $repository:latest"
  docker buildx imagetools create --tag "$repository:latest" "$repository:next"
done

rsync -az --delete -e "${ssh_command[*]}" "$REPO_ROOT/provisioning/" "$HOST:$REMOTE_PROVISIONING/"

"${ssh_command[@]}" "$HOST" "$REMOTE_PROVISIONING/control-plane/deploy-charts.sh" <<< "$PLAN"
