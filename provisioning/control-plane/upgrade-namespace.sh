#!/usr/bin/env bash
set -euo pipefail

# Upgrade helm chart in a given namespace.
# Usage: $0 <chart_path> <namespace_name> [helm args...]
if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <chart_path> <namespace_name> [helm args...]" >&2
  echo "Example: $0 senaev-com senaev-com" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
set -a; source "$SCRIPT_DIR/../common/.env"; set +a

HELM_PATH="$K3S_CLUSTER_PATH/provisioning/helm"
CHART_PATH="$HELM_PATH/$1"
RELEASE_NAME="${1##*/}"
NS="$2"
shift 2

GLOBAL_VALUES="$HELM_PATH/global-values.yaml"

LOG_PREFIX="[upgrade-namespace $RELEASE_NAME $NS]"

echo "👉 $LOG_PREFIX Checking namespace=[$NS]"
kubectl create namespace "$NS" --dry-run=client -o yaml | kubectl apply -f -
echo "✅ $LOG_PREFIX Namespace=[$NS] exists"

if [[ -d "$CHART_PATH/crds" ]]; then
  for f in "$CHART_PATH"/crds/*.yml "$CHART_PATH"/crds/*.yaml; do
    [[ -e "$f" ]] || continue

    echo "👉 $LOG_PREFIX Applying CRD=[$f]"
    kubectl apply -f "$f" --server-side=true
    echo "✅ $LOG_PREFIX CRD=[$f] applied"
  done
fi

echo "👉 $LOG_PREFIX Helm upgrade release=[$RELEASE_NAME] namespace=[$NS]"
# The default client limit of a few requests per second slows down a chart with many resources.
helm upgrade --install "$RELEASE_NAME" "$CHART_PATH" \
--qps 50 --burst-limit 200 \
-n "$NS" \
-f "$GLOBAL_VALUES" \
-f "$CHART_PATH/values.yaml" \
--take-ownership "$@"
echo "✅ $LOG_PREFIX Helm upgrade release=[$RELEASE_NAME] namespace=[$NS]"
