import { spawn } from 'node:child_process';

import type { PromptRunner, PromptRunResult } from 'senaev-utils/src/promptApi/promptApiContract';
import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

import type { ResumeSessionRequest } from './resumeSessionArgs';

/** The `--output-format json` line that `claude -p` prints at the end of a run. */
export function parsePromptResult(stdout: string): PromptRunResult {
    const parsed: unknown = JSON.parse(stdout);

    if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('claude -p did not print a JSON object');
    }

    const {
        result, structured_output: structuredOutput, is_error: isError, duration_ms: durationMs, num_turns: numTurns, total_cost_usd: costUsd,
    } = parsed as Record<string, unknown>;

    if (!isBoolean(isError)) {
        throw new Error('claude -p did not print the is_error field');
    }

    // A run that fails before the answer, for example on the turn limit, has no result.
    const text = isString(result) ? result : '';

    return {
        // `--json-schema` puts the checked answer in `structured_output`.
        result: isObject(structuredOutput) ? JSON.stringify(structuredOutput) : text,
        isError,
        durationMs: isNumber(durationMs) ? durationMs : 0,
        numTurns: isNumber(numTurns) ? numTurns : 0,
        costUsd: isNumber(costUsd) ? costUsd : undefined,
    };
}

export type SpawnedClaude = {
    writeStdin: (text: string) => void;
    /** Called once the process has exited and its output is read. */
    onClose: (listener: (stdout: string, stderr: string) => void) => void;
    /** Called when the process could not start. */
    onError: (listener: (error: Error) => void) => void;
    kill: () => void;
};

export type ClaudeSpawner = (args: string[]) => SpawnedClaude;

// After SIGTERM, the time the CLI has to stop before SIGKILL.
const KILL_GRACE_MS = 10_000;

export const spawnClaude: ClaudeSpawner = (args) => {
    const child = spawn('claude', args, {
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
        onClose: (listener) => child.on('close', () => listener(stdout, stderr)),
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

/** The arguments of every run: `claude -p` without approvals (the container is the sandbox). */
function getPrintArgs(model: string): string[] {
    return [
        '--print',
        '--output-format',
        'json',
        '--permission-mode',
        'bypassPermissions',
        '--model',
        model,
    ];
}

/**
 * Runs `claude` with the arguments and returns the final answer. The prompt goes through stdin,
 * so its length is not limited by the command line.
 */
function runClaude({
    spawnProcess, args, prompt, timeoutMs, signal,
}: {
    spawnProcess: ClaudeSpawner;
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
        // run as going on and starts no other one. The kill ends with SIGKILL, so it closes.
        const stop = (reason: string) => {
            if (stopReason === undefined) {
                stopReason = reason;
                child.kill();
            }
        };
        const timer = setTimeout(() => stop(`claude -p did not finish in ${timeoutMs} ms`), timeoutMs);
        // The caller is gone, for example after its restart: nobody would read the answer.
        const onAbort = () => stop('The caller cancelled the run');

        signal.addEventListener('abort', onAbort);

        child.onError((error) => {
            // After a stop, an error means the kill failed: the close still ends the request.
            if (stopReason === undefined) {
                settle(() => reject(error));
            }
        });
        child.onClose((stdout, stderr) => settle(() => {
            if (stopReason !== undefined) {
                reject(new Error(stopReason));

                return;
            }

            try {
                const promptResult = parsePromptResult(stdout);

                resolve(promptResult);
            } catch {
                // Only the end of stderr: it says why the CLI stopped, and it holds no prompt text.
                reject(new Error(`claude -p printed no result: ${stderr.trim().slice(-500)}`));
            }
        }));
        child.writeStdin(prompt);
    });
}

export type SessionResumer = (
    request: ResumeSessionRequest,
    signal: AbortSignal,
) => Promise<PromptRunResult>;

/** Runs one prompt in a new session and returns the final answer. */
export function createPromptRunner({
    spawnClaude: spawnProcess,
    model,
    timeoutMs,
}: {
    spawnClaude: ClaudeSpawner;
    model: string;
    timeoutMs: number;
}): PromptRunner {
    return ({ prompt, jsonSchema }, signal) => {
        const schemaArgs = jsonSchema === undefined
            ? []
            : [
                '--json-schema',
                JSON.stringify(jsonSchema),
            ];

        return runClaude({
            spawnProcess,
            args: [
                ...getPrintArgs(model),
                ...schemaArgs,
            ],
            prompt,
            timeoutMs,
            signal,
        });
    };
}

/**
 * Adds one turn with the message to an existing session, by its ID (`$CLAUDE_CODE_SESSION_ID`
 * in the session), and returns the answer. The session keeps its ID.
 */
export function createSessionResumer({
    spawnClaude: spawnProcess,
    model,
    timeoutMs,
}: {
    spawnClaude: ClaudeSpawner;
    model: string;
    timeoutMs: number;
}): SessionResumer {
    return ({ sessionId, message }, signal) => runClaude({
        spawnProcess,
        args: [
            ...getPrintArgs(model),
            '--resume',
            sessionId,
        ],
        prompt: message,
        timeoutMs,
        signal,
    });
}
