#!/usr/bin/env bash
set -euo pipefail

# Prints "true" when the branch of this GitHub Actions run has a newer commit, else "false".

current="$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$GITHUB_REF_NAME" --jq .object.sha)"
if [[ "$current" == "$GITHUB_SHA" ]]; then
  echo false
else
  echo true
fi
