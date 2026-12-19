# Worklog

## 2026-12-19 12:03 — Resume CLI in both images; project created

The user asked (in the Claude Code chat, 2026-12-19) for a project and, in the same pull request,
the infrastructure to resume a session with a message without a public API, to test it through
node-shell. It should work for Codex as well as Claude Code, so the built-in PR subscription of
Claude Code on the web is not used.

Decision (agent, 2026-12-19): no change to `senaev-utils` in this PR. The images pin it from npm,
so a change there needs a publish first. The argument parser is a copy in each image until step 3
moves it to `senaev-utils` together with `sessionId` in the prompt API contract.

`claude -p --resume` from another folder, on a throwaway session, in the claude-code container
(Claude Code 2.1.325):

```
sid=98c99010-0d60-436d-b52a-4b126a0b7fd3
{"result":"PELICAN","session_id":"98c99010-0d60-436d-b52a-4b126a0b7fd3","is_error":false}
```

The resume works from any folder and keeps the session ID. The new CLI on the same session:

```
$ tsx prompt-api/resumeSession.ts 98c99010-0d60-436d-b52a-4b126a0b7fd3 "Which word did I ask you to remember? One word."
{
  "result": "PELICAN",
  "isError": false,
  "durationMs": 5588,
  "numTurns": 1,
  "costUsd": 0.08036026
}
$ tsx prompt-api/resumeSession.ts --help x   # exit 2
Usage: resumeSession.ts <session UUID> <message up to 100000 characters>
```

`codex exec resume --help` (0.170.0) lists `--json`, `--skip-git-repo-check`,
`--dangerously-bypass-approvals-and-sandbox`, `--output-schema` and `[SESSION_ID] [PROMPT]`, with
`-` for stdin. The Codex binary holds the strings `CODEX_THREAD_ID` and `CODEX_SESSION_ID`. Codex
is not logged in here, so its resume is tested only through node-shell.
