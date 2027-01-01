#!/usr/bin/env bash
set -euo pipefail

# Mounts the hostPath data folder of the pods, $K3S_CLUSTER_PATH/volumes, with nosuid,nodev:
# a file that a container writes there cannot become a set-user-ID program or a device on
# the node. A bind mount of the folder onto itself carries the options, because the folder is
# on the system disk. Not noexec: the LLM agents run code from their /code folder in it.
#
# Media disks (/mnt/sdb1, /mnt/media) are mounted by hand with their own fstab lines, which
# carry nosuid,nodev too. See projects/2026-12-12-13-12-hostpath-security-hardening/README.md
#
# Idempotent: safe to run on every bootstrap.

LOG_PREFIX="[protect-volumes]"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
set -a; source "$SCRIPT_DIR/.env"; set +a

VOLUMES_PATH="$K3S_CLUSTER_PATH/volumes"
FSTAB_LINE="$VOLUMES_PATH $VOLUMES_PATH none bind,nosuid,nodev 0 0"

SUDO=""
if [[ "$(id -u)" -ne 0 ]]; then
  SUDO="sudo"
fi

$SUDO mkdir -p "$VOLUMES_PATH"

if grep -qF -- "$FSTAB_LINE" /etc/fstab; then
  echo "✅ $LOG_PREFIX fstab already mounts [$VOLUMES_PATH] with nosuid,nodev"
else
  echo "👉 $LOG_PREFIX Adding the nosuid,nodev bind mount of [$VOLUMES_PATH] to fstab"
  echo "$FSTAB_LINE" | $SUDO tee -a /etc/fstab >/dev/null
fi

if ! mountpoint -q "$VOLUMES_PATH"; then
  $SUDO mount "$VOLUMES_PATH"
fi
# A bind mount takes nosuid,nodev only on a remount; a no-op when they are already set.
$SUDO mount -o remount,bind,nosuid,nodev "$VOLUMES_PATH"

OPTIONS="$(findmnt -n -o OPTIONS --target "$VOLUMES_PATH")"
if [[ ",$OPTIONS," != *,nosuid,* || ",$OPTIONS," != *,nodev,* ]]; then
  echo "❌ $LOG_PREFIX [$VOLUMES_PATH] is mounted with [$OPTIONS], without nosuid,nodev"
  exit 1
fi
echo "✅ $LOG_PREFIX [$VOLUMES_PATH] is mounted with nosuid,nodev"
