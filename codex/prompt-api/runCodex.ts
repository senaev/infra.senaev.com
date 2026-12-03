import { type ChildProcess, spawn } from 'node:child_process';

import { isString } from 'senaev-utils/src/utils/String/isString';

export type PromptResult = {
    /** The last message of Codex: the answer. */
    result: string;
    isError: boolean;
    durationMs: number;
    numTurns: number;
};

/** The reasoning efforts that `-c model_reasoning_effort=...` accepts. */
export const REASONING_EFFORTS = [
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
] as const;

export type ReasoningEffort = typeof REASONING_EFFORTS[number];

export type PromptRequest = {
    prompt: string;
    /** The model of this run, or undefined for the model of config.toml. */
    model: string | undefined;
    /** The reasoning effort of this run, or undefined for the one of config.toml. */
    reasoningEffort: ReasoningEffort | undefined;
    /** The time limit of this run, or undefined for the default limit of the runner. */
    timeoutMs: number | undefined;
    /**
     * Runs in the read-only sandbox with no approvals, no web search, no connectors or plugins, and
     * no env for its commands, instead of without a sandbox: for a prompt that only needs an
     * answer, such as parsing a message that came from outside.
     * Its commands can still read the whole disk: `unified_exec` cannot be disabled in 0.170.0
     * (an accepted risk, see "Prompt API" in AGENTS.md).
     */
    withoutTools: boolean;
};

export type PromptRunner = (request: PromptRequest) => Promise<PromptResult>;

/**
 * The JSONL events that `codex exec --json` prints: the answer is the text of the last
 * `agent_message` item; a `turn.failed` event, a non-zero exit code or a run without an answer
 * is an error.
 */
export function parseCodexEvents(stdout: string, exitCode: number | null, durationMs: number): PromptResult {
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
    };
}

export type SpawnedCodex = {
    writeStdin: (text: string) => void;
    /** Called once the process has exited and its output is read. */
    onClose: (listener: (stdout: string, stderr: string, exitCode: number | null) => void) => void;
    /** Called when the process could not start. */
    onError: (listener: (error: Error) => void) => void;
    /**
     * Stops the process group. Resolves once the group has got its SIGKILL: until then a command
     * that ignores SIGTERM may still run.
     */
    kill: () => Promise<void>;
};

export type CodexSpawner = (args: string[]) => SpawnedCodex;

// After SIGTERM, the time the CLI has to stop before SIGKILL.
const KILL_GRACE_MS = 10_000;
// The end of stderr that a failed run without events reports.
const STDERR_TAIL_LENGTH = 500;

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

export const spawnCodex: CodexSpawner = (args) => {
    const child = spawn('codex', args, {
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
        onClose: (listener) => child.on('close', (code) => listener(stdout, stderr, code)),
        onError: (listener) => child.on('error', listener),
        // The whole process group: the commands that the CLI started stop with it.
        kill: () => stopProcessGroup(child, KILL_GRACE_MS),
    };
};

/**
 * Runs one prompt with `codex exec`, without approvals or a sandbox (the container is the
 * sandbox), and returns the final answer. The prompt goes through stdin (`-`), so its length is
 * not limited by the command line. The model and the reasoning effort come from config.toml,
 * which start.sh writes, unless the request sets its own. The run folder is not a git
 * repository, hence --skip-git-repo-check.
 */
export function createPromptRunner({
    spawnCodex: spawnProcess,
    timeoutMs,
}: {
    spawnCodex: CodexSpawner;
    timeoutMs: number;
}): PromptRunner {
    return (request) => new Promise((resolve, reject) => {
        const startedAt = Date.now();
        const runTimeoutMs = request.timeoutMs ?? timeoutMs;
        const child = spawnProcess([
            'exec',
            '--json',
            '--skip-git-repo-check',
            ...request.withoutTools
                ? [
                    '--sandbox',
                    'read-only',
                    '--config',
                    'approval_policy="never"',
                    '--config',
                    'web_search="disabled"',
                    // No env for its commands: GH_TOKEN and the ssh-agent socket stay out of reach.
                    '--config',
                    'shell_environment_policy.inherit="none"',
                    // No ChatGPT connectors and plugins: they reach the data of the account.
                    '--disable',
                    'apps',
                    '--disable',
                    'plugins',
                ]
                : ['--dangerously-bypass-approvals-and-sandbox'],
            ...request.model === undefined
                ? []
                : [
                    '--model',
                    request.model,
                ],
            ...request.reasoningEffort === undefined
                ? []
                : [
                    '--config',
                    `model_reasoning_effort="${request.reasoningEffort}"`,
                ],
            '-',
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
        child.onClose((stdout, stderr, exitCode) => settle(() => {
            if (stopping !== undefined) {
                const error = new Error(`codex exec did not finish in ${runTimeoutMs} ms`);

                void stopping.then(() => reject(error));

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
        child.writeStdin(request.prompt);
    });
}
