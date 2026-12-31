import { spawn } from 'node:child_process';
import {
    mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PromptRunner, PromptRunResult } from 'senaev-utils/src/promptApi/promptApiContract';
import { isString } from 'senaev-utils/src/utils/String/isString';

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

/** An undefined `cwd` is the working folder of the server. */
export type CodexSpawner = (args: string[], cwd: string | undefined) => SpawnedCodex;

// The chats run here (`workdir` in start.sh). A resumed session is started here, not in the folder
// of the prompt API.
const SESSIONS_DIRECTORY = '/code';

// After SIGTERM, the time the CLI has to stop before SIGKILL.
const KILL_GRACE_MS = 10_000;
/**
 * A run that only needs an answer: the read-only sandbox, no approvals, no web search, no
 * connectors or plugins, and no env for its commands.
 *
 * Accepted risk (the owner, 2026-12-03): Codex 0.170.0 cannot turn off its command tool
 * (`unified_exec`), and the read-only sandbox reads the whole disk. A crafted message could make
 * Codex read `/code`, the ChatGPT login in its HOME or `/etc/mtls` and put it into the answer. It
 * cannot write or reach the network. Revisit when Codex can turn its tools off.
 */
const TOOLS_DISABLED_ARGS = [
    '--sandbox',
    'read-only',
    '--config',
    'approval_policy="never"',
    '--config',
    'web_search="disabled"',
    '--config',
    'shell_environment_policy.inherit="none"',
    '--disable',
    'apps',
    '--disable',
    'plugins',
];
// The end of stderr that a failed run without events reports.
const STDERR_TAIL_LENGTH = 500;

export const spawnCodex: CodexSpawner = (args, cwd) => {
    const child = spawn('codex', args, {
        cwd,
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
 * Runs one prompt with `codex exec`, without approvals or a sandbox (the container is the
 * sandbox), and returns the final answer. The prompt goes through stdin (`-`), so its length is
 * not limited by the command line. Without a model or a reasoning effort in the request, they
 * come from config.toml, which start.sh writes. The run folder is not a git repository, hence --skip-git-repo-check.
 * `--output-schema` reads the JSON Schema from a file, which lives only while the run goes on.
 * With `sessionId`, the prompt is a new turn of that session.
 */
export function createPromptRunner({
    spawnCodex: spawnProcess,
    timeoutMs,
}: {
    spawnCodex: CodexSpawner;
    timeoutMs: number;
}): PromptRunner {
    return ({
        prompt, jsonSchema, sessionId, model, reasoningEffort, toolsEnabled,
    }, signal) => new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new Error('The caller cancelled the run'));

            return;
        }

        const schemaFile = jsonSchema === undefined ? undefined : writeSchemaFile(jsonSchema);
        const schemaArgs = schemaFile === undefined
            ? []
            : [
                '--output-schema',
                schemaFile.file,
            ];

        const modelArgs = model === undefined
            ? []
            : [
                '--model',
                model,
            ];
        const effortArgs = reasoningEffort === undefined
            ? []
            : [
                '--config',
                `model_reasoning_effort="${reasoningEffort}"`,
            ];
        const toolArgs = toolsEnabled ? ['--dangerously-bypass-approvals-and-sandbox'] : TOOLS_DISABLED_ARGS;

        const startedAt = Date.now();
        const command = sessionId === undefined
            ? ['exec']
            : [
                'exec',
                'resume',
            ];
        const sessionArgs = sessionId === undefined ? [] : [sessionId];
        const cwd = sessionId === undefined ? undefined : SESSIONS_DIRECTORY;
        const child = spawnProcess([
            ...command,
            '--json',
            '--skip-git-repo-check',
            ...toolArgs,
            ...modelArgs,
            ...effortArgs,
            ...schemaArgs,
            ...sessionArgs,
            '-',
        ], cwd);
        let settled = false;
        // Why the run was stopped, when it was.
        let stopReason: string | undefined;
        const settle = (finish: () => void) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                signal.removeEventListener('abort', onAbort);

                if (schemaFile !== undefined) {
                    removeSchemaFolder(schemaFile.folder);
                }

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
