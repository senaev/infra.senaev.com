#!/usr/bin/env bash
set -euo pipefail

# Prints the line for the body of a pull request that names the chat of this agent, so that
# .github/workflows/notify-agent-chat.yml can tell the chat about the merge.
# Prints nothing outside a Claude Code chat: messages to Codex are not supported yet.

[[ -n "${CLAUDE_CODE_SESSION_ID:-}" ]] || exit 0

# Claude Code does not document these files. Each start of the chat leaves one; the newest wins.
chat_id="$(cat "$HOME"/.claude/sessions/*.json | jq -rs --arg id "$CLAUDE_CODE_SESSION_ID" \
  'map(select(.sessionId == $id and .bridgeSessionId != null)) | max_by(.updatedAt).bridgeSessionId // empty')"

[[ -z "$chat_id" ]] || echo "<!-- agent-chat: claude:$chat_id -->"
