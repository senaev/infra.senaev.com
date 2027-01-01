#!/usr/bin/env bash
set -euo pipefail

# Upgrades the charts of a deployment plan, then restarts the workloads that use rebuilt images.
# Usage: deploy-charts.sh < plan.json, with the output of scripts/deployment_plan.py.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
plan="$(cat)"
jq -en 'input | (.builds | type == "array") and (.charts | length > 0)' <<< "$plan" > /dev/null || { echo "❌ Invalid deployment plan" >&2; exit 1; }
failed=()

mapfile -t namespaces < <(jq -r '.charts[].namespace' <<< "$plan")

# One after another: controllers and webhooks must be ready before the charts that depend on them.
for namespace in "${namespaces[@]}"; do
  mapfile -t charts < <(jq -r --arg namespace "$namespace" \
    '.charts[] | select(.namespace == $namespace) | .charts[]' <<< "$plan")

  # A failed chart does not block the others, but nothing in its namespace is restarted.
  namespace_failed=false
  for chart in "${charts[@]}"; do
    if ! "$SCRIPT_DIR/upgrade-namespace.sh" "$chart" "$namespace" --wait --timeout 300s < /dev/null; then
      echo "❌ Helm upgrade of $chart failed, continuing with the other charts"
      failed+=("$chart")
      namespace_failed=true
    fi
  done
  [[ "$namespace_failed" == false ]] || continue

  resources="$(kubectl -n "$namespace" get deployments,statefulsets,daemonsets -o json)"
  workload_lines="$(jq -r --argjson plan "$plan" '
    [$plan.builds[].repository + ":latest"] as $images |
    .items[] | select(any((.spec.template.spec.containers + (.spec.template.spec.initContainers // []))[];
      .image as $image | $images | index($image))) |
    (.kind | ascii_downcase) + "/" + .metadata.name' <<< "$resources")"
  [[ -n "$workload_lines" ]] || continue
  mapfile -t workloads <<< "$workload_lines"

  kubectl -n "$namespace" rollout restart "${workloads[@]}"
  for workload in "${workloads[@]}"; do
    if ! kubectl -n "$namespace" rollout status "$workload" --timeout=180s; then
      echo "❌ Rollout of $workload in $namespace failed"
      failed+=("$workload")
    fi
  done
done

if [[ ${#failed[@]} -gt 0 ]]; then
  echo "❌ Failed: ${failed[*]}"
  exit 1
fi
