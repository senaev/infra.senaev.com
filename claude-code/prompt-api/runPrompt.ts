import { type ChildProcess, spawn } from 'node:child_process';

import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { isNumber } from 'senaev-utils/src/types/Number/Number';

export type PromptResult = {
    /** The last message of Claude: the answer. */
    result: string;
    isError: boolean;
    durationMs: number;
    numTurns: number;
    costUsd: number | null;
};

export type PromptRequest = {
    prompt: string;
    /** The model of this run, or undefined for the default model of the runner. */
    model: string | undefined;
    /** The time limit of this run, or undefined for the default limit of the runner. */
    timeoutMs: number | undefined;
    /**
     * Runs with no tools and no MCP servers, and denies any permission request: for a prompt
     * that only needs an answer, such as parsing a message that came from outside.
     */
    withoutTools: boolean;
};

export type PromptRunner = (request: PromptRequest) => Promise<PromptResult>;

/** The `--output-format json` line that `claude -p` prints at the end of a run. */
export function parsePromptResult(stdout: string): PromptResult {
    const parsed: unknown = JSON.parse(stdout);

    if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('claude -p did not print a JSON object');
    }

    const {
        result, is_error: isError, duration_ms: durationMs, num_turns: numTurns, total_cost_usd: costUsd,
    } = parsed as Record<string, unknown>;

    if (!isBoolean(isError)) {
        throw new Error('claude -p did not print the is_error field');
    }

    return {
        // A run that fails before the answer, for example on the turn limit, has no result.
        result: isString(result) ? result : '',
        isError,
        durationMs: isNumber(durationMs) ? durationMs : 0,
        numTurns: isNumber(numTurns) ? numTurns : 0,
        costUsd: isNumber(costUsd) ? costUsd : null,
    };
}

export type SpawnedClaude = {
    writeStdin: (text: string) => void;
    /** Called once the process has exited and its output is read. */
    onClose: (listener: (stdout: string, stderr: string) => void) => void;
    /** Called when the process could not start. */
    onError: (listener: (error: Error) => void) => void;
    /**
     * Stops the process group. Resolves once the group has got its SIGKILL: until then a command
     * that ignores SIGTERM may still run.
     */
    kill: () => Promise<void>;
};

export type ClaudeSpawner = (args: string[]) => SpawnedClaude;

// After SIGTERM, the time the CLI has to stop before SIGKILL.
const KILL_GRACE_MS = 10_000;

/**
 * The CLI is spawned as the leader of its own process group (`detached`), so a signal to the
 * group also reaches the commands it started. Falls back to the CLI alone when the group is gone.
 */
function killProcessGroup(child: ChildProcess, signal: NodeJS.Signals): void {
    try {
        if (child.pid === undefined) {
            throw new Error('The process has no pid');
        }

        process.kill(-child.pid, signal);
    } catch {
        child.kill(signal);
    }
}

/**
 * SIGTERM to the process group of the CLI, then SIGKILL after `graceMs`. The SIGKILL goes also
 * when the CLI has already exited: a command it started may ignore SIGTERM, outlive it, and keep
 * the output pipes open (the run then never closes) or run on next to the next run.
 */
export function stopProcessGroup(child: ChildProcess, graceMs: number): Promise<void> {
    killProcessGroup(child, 'SIGTERM');

    return new Promise((resolve) => {
        setTimeout(() => {
            killProcessGroup(child, 'SIGKILL');
            resolve();
        }, graceMs).unref();
    });
}

export const spawnClaude: ClaudeSpawner = (args) => {
    const child = spawn('claude', args, {
        // Its own process group, so that kill() stops the commands that the CLI started too.
        detached: true,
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
        // The whole process group: the commands that the CLI started stop with it.
        kill: () => stopProcessGroup(child, KILL_GRACE_MS),
    };
};

/**
 * Runs one prompt with `claude -p`, without approvals (the container is the sandbox), and
 * returns the final answer. The prompt goes through stdin, so its length is not limited by
 * the command line. A request can choose its own model and time limit; `model` and `timeoutMs`
 * here are the defaults.
 */
export function createPromptRunner({
    spawnClaude: spawnProcess,
    model,
    timeoutMs,
}: {
    spawnClaude: ClaudeSpawner;
    model: string;
    timeoutMs: number;
}): PromptRunner {
    return (request) => new Promise((resolve, reject) => {
        const runTimeoutMs = request.timeoutMs ?? timeoutMs;
        const child = spawnProcess([
            '--print',
            '--output-format',
            'json',
            ...request.withoutTools
                ? [
                    '--permission-mode',
                    'dontAsk',
                    '--tools',
                    '',
                    '--strict-mcp-config',
                ]
                : [
                    '--permission-mode',
                    'bypassPermissions',
                ],
            '--model',
            request.model ?? model,
        ]);
        let settled = false;
        // Set when the run hit its limit: resolves once the whole process group is killed.
        let stopping: Promise<void> | undefined;
        const settle = (finish: () => void) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                finish();
            }
        };
        // A run that takes too long is stopped, and the request fails only once the process has
        // closed and its whole group is killed: until then the server counts the run as going on
        // and starts no other one.
        const timer = setTimeout(() => {
            stopping = child.kill();
        }, runTimeoutMs);

        child.onError((error) => {
            // After the timeout, an error means the kill failed: the close still ends the request.
            if (stopping === undefined) {
                settle(() => reject(error));
            }
        });
        child.onClose((stdout, stderr) => settle(() => {
            if (stopping !== undefined) {
                const error = new Error(`claude -p did not finish in ${runTimeoutMs} ms`);

                void stopping.then(() => reject(error));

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
        child.writeStdin(request.prompt);
    });
}
