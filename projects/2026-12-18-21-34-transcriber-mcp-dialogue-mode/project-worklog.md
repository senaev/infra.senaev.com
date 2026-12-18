# Project worklog

## 2026-12-18 21:34 — Project added to the pull request

The owner asked in the chat to add this project to PR #511, with what we are doing, what is
done and the goal. Next: the owner's approval and merge (auto-merge is on, squash), then the
deploy and the end-to-end check in [`README.md`](README.md#verification).

## 2026-12-18 21:30 — Review loop finished, auto-merge on

Codex reviewed 9 rounds and left 12 comments; all were accepted, fixed, answered and resolved.
Codex did not review the last commit `d8f9d413` within 12 minutes, so the loop ended there.
All CI checks pass, including the build of the transcriber image:

```
build (transcriber, ., transcriber/Dockerfile, ghcr.io/senaev/transcriber) / build	pass	42s
check / Lint, Typecheck, Test, Syntax	pass	1m32s
d8f9d413 BLOCKED REVIEW_REQUIRED
```

Auto-merge (squash) is on; the merge waits for the owner's approval on GitHub.

Fixes from the review that change behavior:

- An uploaded file is claimed when its transcription is queued, so the cleanup of expired
  uploads cannot remove it while the job waits; a retry with the same `requestId` passes.
- A failed upload's file is removed before its slot accepts a retry.
- All uploads together stay within a storage budget, so they cannot fill the 3 GiB work volume.
- Transcriptions run one at a time; `executionPolicy` other than `queued` is refused, so
  parallel jobs cannot exceed the memory limit or the Groq free tier.

The other comments were coding-guideline fixes: shared semantic types (`Seconds`,
`Milliseconds`, `Bytes`), the shared range-merging helper, named-object parameters.

## 2026-12-18 14:39 — Implementation pushed, PR #511 opened

The first commit `433032f7` adds the service, the tools, the cluster-helper endpoint, Helm and
Traefik. `npm run simple-checks` passed. A local run of the real `diarize()` child process:

```
5804 ms 4 speakers [
  { start: 0.3178437650203705, end: 6.865344047546387, speaker: 0 },
  { start: 7.017219066619873, end: 10.746594429016113, speaker: 1 },
  ...
]
```

It found the 4 speakers of the sherpa-onnx sample recording. ffmpeg and Docker were not
available locally, and there was no Groq key, so those parts are first checked after the deploy.

## 2026-12-18 — Design decisions (owner, in the chat)

- File intake: both A (a one-time upload URL for `curl`) and B (a ChatGPT file reference).
- A free service; the main language is English.
- No renaming of the speakers in the MCP: the `Speaker N` labels stay as found.
- Only the Claude Code of the `senaev` workspace gets the MCP in config; the owner adds the
  ChatGPT connector by hand. No attachment test.
- Engine: of the options proposed (Groq + local speaker separation, Gemini free tier, others),
  the owner chose "Groq + local speaker separation — let's implement".
- Defaults proposed by the agent and kept: up to 3 hours and 500 MB per file, a timestamp on
  each turn.

Why sherpa-onnx with 3D-Speaker embeddings: on the 4-speaker sample it found 4 speakers, while
the WeSpeaker English model found 5. Speed with 4 threads: 3412 s of audio in 351 s, about 10x
real time.
