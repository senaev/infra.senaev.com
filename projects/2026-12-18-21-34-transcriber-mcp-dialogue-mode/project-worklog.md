# Project worklog

## 2026-12-30 18:10 — #511 split into stacked pull requests

The owner asked in the chat: "This pull request is too big. Read the rules from the latest main
branch and split it semantically into a set of pull requests that would be easier to read and
approve." `AGENTS.md` on main sets the target size of a pull request to up to 250 changed lines,
with larger changes split into stacked pull requests, and a move of code in a pull request of its
own. The 16 parts are listed in [`README.md`](README.md#plan); each part has the tests of its code.
The code is the reviewed code of #511; #511 is closed in favor of the stack. Two parts stay above
the target, the upload store (about 590 lines) and the transcription pipeline with its tool (about
490): each is one piece of logic with its tests, and a cut would leave untested halves.

## 2026-12-29 15:19 — Keep Groq Whisper; tinyasr not taken

The owner asked whether [tinyasr](https://github.com/dkaraush/tinyasr) (Apache-2.0, int4
Zipformer, local, ~32 MiB for English) would work for us, and then decided in the chat: "let's
keep grok for now". tinyasr has no speaker separation (sherpa-onnx stays either way), takes one
fixed language per run, has only a C API and WASM (no Node.js bindings), and is less accurate
in English than Whisper large-v3. English WER from its own benchmark:

```
English · FLEURS · tinyasr: 7.77% WER
English · FLEURS · whisper_large_v3: 4.09% WER
English · FLEURS · parakeet_v3: 4.85% WER
English · AMI (IHM) · tinyasr: 27.70% WER
English · AMI (IHM) · whisper_large_v3: 38.52% WER
English · AMI (IHM) · parakeet_v3: 18.26% WER
```

Open option, not planned: Parakeet v3 through sherpa-onnx, which the transcriber already ships,
for a fully local pipeline; its speed and memory on senaev-madrid are not measured.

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
