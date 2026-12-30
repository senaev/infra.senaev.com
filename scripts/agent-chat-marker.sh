#!/usr/bin/env bash
set -euo pipefail

# Prints the line for the body of a pull request that names the chat of this agent, so that
# .github/workflows/notify-agent-chat.yml can send updates to the chat.

if [[ -z "${CLAUDE_CODE_SESSION_ID:-}" ]]; then
  if [[ "${CODEX_THREAD_ID:-}" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
    printf '<!-- agent-chat: codex:%s -->\n' "$CODEX_THREAD_ID"
  fi
  exit 0
fi

# Claude Code does not document these files. Each start of the chat leaves one; the newest wins.
chat_id="$(cat "$HOME"/.claude/sessions/*.json | jq -rs --arg id "$CLAUDE_CODE_SESSION_ID" \
  'map(select(.sessionId == $id and .bridgeSessionId != null)) | max_by(.updatedAt).bridgeSessionId // empty')"

[[ -z "$chat_id" ]] || echo "<!-- agent-chat: claude:$chat_id -->"
