# Transcriber MCP in dialogue mode

- [ ] An agent sends an audio file from the chat to an MCP and gets back its transcript as a dialogue with speaker labels

## Goal

An agent in a chat (Claude Code, ChatGPT/Codex) gets an audio file from the user, sends it to an
MCP, and gets back the text as a dialogue, one line per turn with the speaker:

```
[00:00:00] Speaker 1: How are you?
[00:00:03] Speaker 2: Fine.
```

Requirements, from the owner:

- Dialogue mode is the main point: the transcriber must separate the speakers.
- Free to use. The main language is English.
- The MCP does not name the speakers; it keeps `Speaker N` from speaker separation, and the
  client can rename them later.
- Reuse what exists: the file upload tooling, the async tools with a request ID and statuses,
  and the OAuth login of `auth.senaev.com`.
- Connected to the Claude Code of the `senaev` LLM workspace only. The owner adds the ChatGPT
  connector (account-wide, used by Codex too) by hand: it needs only the public URL and a
  working OAuth.

## Context

- MCP endpoints of cluster-helper, one OAuth resource per path:
  [`cluster-helper/src/mcpEndpoints.ts`](../../cluster-helper/src/mcpEndpoints.ts).
- Async tools (operation ID, status, result, cancel): `createManagedToolService` /
  `OperationManager` in `senaev-utils/src/operations/`.
- ChatGPT file references (`openai/fileParams`), first used by the `obsidian-upload` tool.
- Internal mTLS between the Node.js services, one port per service: see "Internal mTLS" in
  [`AGENTS.md`](../../AGENTS.md).
- Groq free tier (checked 2026-12-18): Whisper large-v3, 25 MB per request, 20 requests/min,
  7200 audio seconds/hour, 28800 audio seconds/day. `GROQ_API_KEY` is already in Vault.

## Plan

Engine: Whisper on the free Groq tier for the text, and speaker separation in our own pod with
sherpa-onnx (pyannote segmentation 3.0 + 3D-Speaker ERes2Net embeddings). Each word goes to the
speaker who talks at its time.

1. [x] New service [`transcriber/`](../../transcriber/) on senaev-madrid:
   - decode the file with ffmpeg to 16 kHz mono PCM;
   - separate the speakers in a child process, which is killed on cancel;
   - cut the audio in pauses into parts of up to 20 minutes, Ogg Opus 32 kbps (under 25 MB);
   - transcribe each part on Groq with word timestamps, waiting for `retry-after` on 429;
   - assign the words to speakers and join the turns.
2. [x] Tools `transcriber-*`: `create_upload`, `transcribe` (a managed operation, one at a time,
   3-hour default timeout), `operation_status`, `operation_result`, `operation_cancel`.
   Definitions: `senaev-utils/src/transcriber/`.
3. [x] Two ways to get the file in:
   - A: `create_upload` gives a one-time URL and token for `curl --upload-file`. Traefik routes
     `mcp.senaev.com/transcriber/uploads/` straight to the transcriber over mTLS, so
     cluster-helper never carries the audio.
   - B: a ChatGPT file reference, downloaded by the transcriber with the helper shared with
     obsidian-sync (`senaev-utils/src/files/downloadChatGptFile.ts`).
4. [x] cluster-helper serves `https://mcp.senaev.com/transcriber` and forwards the tools.
5. [x] Helm: Deployment, Service, NetworkPolicy, mTLS certificate; Traefik route; websecure
   `readTimeout` raised from 60 s to 15 m for large uploads; the MCP in the Claude Code config of
   the `senaev` workspace.
6. [x] Written and reviewed as one pull request,
   [#511](https://github.com/senaev/infra.senaev.com/pull/511/changes): Codex review loop done
   (12 comments, all fixed and resolved).
7. [ ] Split into stacked pull requests of up to about 250 lines each, merged in this order:
   1. this project;
   2. move the ChatGPT file download from obsidian-sync to senaev-utils (no behavior change);
   3. the transcriber package and the punctuation of Whisper words;
   4. the dialogue: words to speakers, turns, formatting;
   5. the chunk plan: cuts in pauses;
   6. child processes and ffmpeg;
   7. speaker separation with sherpa-onnx;
   8. the Groq Whisper client;
   9. the upload store;
   10. the tool contract and definitions in senaev-utils;
   11. the transcription pipeline and the `transcribe` tool;
   12. the upload route with its one-time tokens;
   13. the tool routes: uploads, transcriptions and operations;
   14. the server entry point and the Docker image;
   15. the deployment: Helm, mTLS certificate, Traefik route and timeout;
   16. the `/transcriber` MCP endpoint in cluster-helper and the Claude Code config.
8. [ ] Merge (owner's approval) and deploy.
9. [ ] Log Claude Code in to the MCP (`/claude_mcp` in the workspace login bot) and add the
   ChatGPT connector for `https://mcp.senaev.com/transcriber`.
10. [ ] Verify end to end (below).

Limits: 500 MiB per file, 3 hours of audio, 1–20 speakers
(`senaev-utils/src/transcriber/transcriberContract.ts`).

## Verification

- The transcriber pod is ready, with no restarts or errors in its logs.
- Claude Code: create an upload, upload a two-person recording with the returned `curl` command,
  run `transcriber-transcribe` with the `uploadId`, and read the result with
  `transcriber-operation_result`: a dialogue with two speakers and timestamps.
- ChatGPT: attach a recording and ask to transcribe it; the tool gets the file reference and
  returns the same kind of dialogue.
- cluster-helper logs show `🎙️ Transcriber MCP message`.
- A long recording (about 1 hour): finishes within the Groq free limits; check the time it takes
  and the memory of the pod.

Done before the deploy:

- `npm run simple-checks` passes; the image builds in CI.
- The real `diarize()` child process found the 4 speakers of a sample recording in about 6 s.
- Not checked yet: ffmpeg in the image, a real Groq call, the upload through Traefik.

See [`project-worklog.md`](project-worklog.md) for the decisions and their history.
