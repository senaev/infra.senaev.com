# Transcriber MCP in dialogue mode

- [x] An agent sends an audio file from the chat to an MCP and gets back its transcript as a dialogue with speaker labels

## Goal

An agent in a chat (Claude Code, ChatGPT/Codex) gets an audio file from the user, sends it to an
MCP, and gets back the text as a dialogue, one line per turn with the speaker:

```
[00:00:00] Speaker 1: How are you?
[00:00:03] Speaker 2: Fine.
```

Requirements, from the owner:

- Dialogue mode is the main point: the transcriber must separate the speakers.
- Free to use, every day. The main language is English. Privacy of the audio is not a concern.
- The MCP does not name the speakers; it keeps `Speaker N`, and the client can rename them later.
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
- Gemini API free tier: the transcription models `gemini-transcribe-1` and
  `gemini-3.5-transcribe`, with word times and speaker labels. `GEMINI_API_KEY` is in Vault.

## Plan

Engine: the Gemini transcription models on the free tier give the words, their times and the
speakers. The first version used Whisper on Groq and speaker separation in our pod with
sherpa-onnx; it was replaced on 2027-01-01 (see the worklog).

1. [x] New service [`transcriber/`](../../transcriber/) on senaev-madrid
   (`transcriber/src/pipeline/`):
   - convert the file with ffmpeg to mono Ogg Opus, and read its length with ffprobe;
   - cut it into parts of 15 minutes with a 1-minute overlap: the longest audio that Gemini
     gives speaker labels for;
   - transcribe each part with Gemini; on a server error or a network error retry with the
     other model, and on 429 wait as long as Gemini asks;
   - join the parts: match the voices of two parts by the words both heard in the overlap, and
     cut at a shared word near its middle;
   - group the words into turns.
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
5. [x] Helm: Deployment, Service, NetworkPolicy, mTLS certificate, reloader on the Vault secret;
   Traefik route; websecure `readTimeout` raised from 60 s to 15 m for large uploads; the MCP in
   the Claude Code config of the `senaev` workspace.
6. [x] First version (Groq and sherpa-onnx): #511, split into the stack #730–#745, merged
   2026-12-31.
7. [x] Switch to Gemini: #798, #800, #807, #811, #817, #821, #822; reloader #828; cleanup #838,
   all merged 2027-01-01.
8. [x] Claude Code logged in to the MCP; the ChatGPT connector added for
   `https://mcp.senaev.com/transcriber`.
9. [x] Verified end to end (below).

Limits: 500 MiB per file, 3 hours of audio
(`senaev-utils/src/transcriber/transcriberContract.ts`).

## Verification

- The transcriber pod is ready, with no restarts or errors in its logs.
- Claude Code: create an upload, upload a two-person recording with the returned `curl` command,
  run `transcriber-transcribe` with the `uploadId`, and read the result with
  `transcriber-operation_result`: a dialogue with two speakers and timestamps.
- Codex: the same with a file from `/code`, through the ChatGPT connector.
- ChatGPT: attach a recording and ask to transcribe it; the tool gets the file reference and
  returns the same kind of dialogue.
- cluster-helper logs show `🎙️ Transcriber MCP message`.
- A long recording (about 1 hour): check the time it takes and the memory of the pod.

## Result

All of the verification passed on 2027-01-01; the details are in the worklog.

- A 36-minute interview: 2 speakers, about 3 minutes, from Claude Code, Codex and ChatGPT.
- A 70-minute podcast: 2 speakers in 5 min 47 s; the pod used at most about 380 MB of memory.

Open points:

- Gemini labels voices within a part by itself. In the 70-minute podcast it gave the host's
  12-minute monologue and the guest's first answer one label in the first part; the later parts
  were right.
- Gemini often answers 503 "high demand"; the other model takes over after a wait of 10 s or more.

See [`project-worklog.md`](project-worklog.md) for the decisions and their history.
