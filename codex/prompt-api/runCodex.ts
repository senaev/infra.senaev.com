import { spawn } from 'node:child_process';
import {
    mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PromptRunner, PromptRunResult } from 'senaev-utils/src/promptApi/promptApiContract';
import { isString } from 'senaev-utils/src/utils/String/isString';

import type { ResumeSessionRequest } from './resumeSessionArgs';

/**
 * The JSONL events that `codex exec --json` prints: the answer is the text of the last
 * `agent_message` item; a `turn.failed` event, a non-zero exit code or a run without an answer
 * is an error. With a JSON Schema, the answer is the JSON text of the answer.
 */
export function parseCodexEvents(stdout: string, exitCode: number | null, durationMs: number): PromptRunResult {
    let answer: string | undefined;
    let failure: string | undefined;
    let numTurns = 0;

    for (const line of stdout.split('\n')) {
        let event: unknown;

        try {
            event = JSON.parse(line);
        } catch {
            continue;
        }

        if (typeof event !== 'object' || event === null) {
            continue;
        }

        const {
            type, item, error,
        } = event as Record<string, unknown>;

        if (type === 'turn.completed') {
            numTurns += 1;
        }

        if (type === 'turn.failed' && typeof error === 'object' && error !== null) {
            const { message } = error as Record<string, unknown>;

            failure = isString(message) ? message : 'The turn failed';
        }

        if (type === 'item.completed' && typeof item === 'object' && item !== null) {
            const {
                type: itemType, text,
            } = item as Record<string, unknown>;

            if (itemType === 'agent_message' && isString(text)) {
                answer = text;
            }
        }
    }

    return {
        result: failure ?? answer ?? '',
        isError: exitCode !== 0 || failure !== undefined || answer === undefined,
        durationMs,
        numTurns,
        costUsd: undefined,
    };
}

export type SpawnedCodex = {
    writeStdin: (text: string) => void;
    /** Called once the process has exited and its output is read. */
    onClose: (listener: (stdout: string, stderr: string, exitCode: number | null) => void) => void;
    /** Called when the process could not start. */
    onError: (listener: (error: Error) => void) => void;
    kill: () => void;
};

export type CodexSpawner = (args: string[]) => SpawnedCodex;

// After SIGTERM, the time the CLI has to stop before SIGKILL.
const KILL_GRACE_MS = 10_000;
// The end of stderr that a failed run without events reports.
const STDERR_TAIL_LENGTH = 500;

export const spawnCodex: CodexSpawner = (args) => {
    const child = spawn('codex', args, {
        stdio: [
            'pipe',
            'pipe',
            'pipe',
        ],
    });
    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr += chunk;
    });

    // The CLI may exit before it reads the whole prompt; writing then fails with EPIPE. The close
    // event reports that run, so this error only must not crash the server.
    child.stdin.on('error', () => {});

    return {
        writeStdin: (text) => child.stdin.end(text),
        onClose: (listener) => child.on('close', (code) => listener(stdout, stderr, code)),
        onError: (listener) => child.on('error', listener),
        kill: () => {
            child.kill('SIGTERM');
            setTimeout(() => {
                if (child.exitCode === null && child.signalCode === null) {
                    child.kill('SIGKILL');
                }
            }, KILL_GRACE_MS).unref();
        },
    };
};

/** Writes the JSON Schema into a new temporary folder, for `--output-schema`. */
function writeSchemaFile(jsonSchema: Record<string, unknown>): { folder: string; file: string } {
    const temporaryFolder = tmpdir();
    const prefix = join(temporaryFolder, 'prompt-api-');
    const folder = mkdtempSync(prefix);
    const file = join(folder, 'schema.json');
    const text = JSON.stringify(jsonSchema);

    writeFileSync(file, text);

    return {
        folder,
        file,
    };
}

/**
 * Removes the folder of the schema file. It runs in a child process callback, where a throw would
 * crash the server and leave the request open; a leftover temporary file is harmless.
 */
function removeSchemaFolder(folder: string): void {
    try {
        rmSync(folder, {
            recursive: true,
            force: true,
        });
    } catch {
        // Ignored: see above.
    }
}

/**
 * The options of every run: `codex exec` without approvals or a sandbox (the container is the
 * sandbox). The run folder is not a git repository, hence --skip-git-repo-check. The model and
 * the reasoning effort come from config.toml, which start.sh writes.
 */
const EXEC_OPTIONS = [
    '--json',
    '--skip-git-repo-check',
    '--dangerously-bypass-approvals-and-sandbox',
];

/**
 * Runs `codex` with the arguments and returns the final answer. The prompt goes through stdin
 * (`-` in the arguments), so its length is not limited by the command line.
 */
function runCodex({
    spawnProcess, args, prompt, timeoutMs, signal,
}: {
    spawnProcess: CodexSpawner;
    args: string[];
    prompt: string;
    timeoutMs: number;
    signal: AbortSignal;
}): Promise<PromptRunResult> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new Error('The caller cancelled the run'));

            return;
        }

        const startedAt = Date.now();
        const child = spawnProcess(args);
        let settled = false;
        // Why the run was stopped, when it was.
        let stopReason: string | undefined;
        const settle = (finish: () => void) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                signal.removeEventListener('abort', onAbort);
                finish();
            }
        };
        // A stopped run fails only once the process has closed: until then the server counts the
        // run as going on and starts no other one.
        const stop = (reason: string) => {
            if (stopReason === undefined) {
                stopReason = reason;
                child.kill();
            }
        };
        const timer = setTimeout(() => stop(`codex exec did not finish in ${timeoutMs} ms`), timeoutMs);
        // The caller is gone, for example after its restart: nobody would read the answer.
        const onAbort = () => stop('The caller cancelled the run');

        signal.addEventListener('abort', onAbort);

        child.onError((error) => {
            // After a stop, an error means the kill failed: the close still ends the request.
            if (stopReason === undefined) {
                settle(() => reject(error));
            }
        });
        child.onClose((stdout, stderr, exitCode) => settle(() => {
            if (stopReason !== undefined) {
                reject(new Error(stopReason));

                return;
            }

            const durationMs = Date.now() - startedAt;
            const parsed = parseCodexEvents(stdout, exitCode, durationMs);

            // A run that fails before any event, for example on a bad config.toml, says why only on
            // stderr. Only its end: it says why the CLI stopped, and it holds no prompt text.
            if (parsed.isError && parsed.result === '') {
                parsed.result = stderr.trim().slice(-STDERR_TAIL_LENGTH);
            }

            resolve(parsed);
        }));
        child.writeStdin(prompt);
    });
}

export type SessionResumer = (
    request: ResumeSessionRequest,
    signal: AbortSignal,
) => Promise<PromptRunResult>;

/**
 * Runs one prompt with `codex exec` in a new session and returns the final answer.
 * `--output-schema` reads the JSON Schema from a file, which lives only while the run goes on.
 */
export function createPromptRunner({
    spawnCodex: spawnProcess,
    timeoutMs,
}: {
    spawnCodex: CodexSpawner;
    timeoutMs: number;
}): PromptRunner {
    return async ({ prompt, jsonSchema }, signal) => {
        if (signal.aborted) {
            throw new Error('The caller cancelled the run');
        }

        const schemaFile = jsonSchema === undefined ? undefined : writeSchemaFile(jsonSchema);
        const schemaArgs = schemaFile === undefined
            ? []
            : [
                '--output-schema',
                schemaFile.file,
            ];

        try {
            return await runCodex({
                spawnProcess,
                args: [
                    'exec',
                    ...EXEC_OPTIONS,
                    ...schemaArgs,
                    '-',
                ],
                prompt,
                timeoutMs,
                signal,
            });
        } finally {
            if (schemaFile !== undefined) {
                removeSchemaFolder(schemaFile.folder);
            }
        }
    };
}

/**
 * Adds one turn with the message to an existing session, by its thread ID
 * (`$CODEX_THREAD_ID` in the session), with `codex exec resume`, and returns the answer.
 */
export function createSessionResumer({
    spawnCodex: spawnProcess,
    timeoutMs,
}: {
    spawnCodex: CodexSpawner;
    timeoutMs: number;
}): SessionResumer {
    return ({ sessionId, message }, signal) => runCodex({
        spawnProcess,
        args: [
            'exec',
            'resume',
            ...EXEC_OPTIONS,
            sessionId,
            '-',
        ],
        prompt: message,
        timeoutMs,
        signal,
    });
}
