import { spawn } from 'node:child_process';

import { isBoolean } from 'senaev-utils/src/types/Boolean';
import { isNumber } from 'senaev-utils/src/types/Number/Number';
import { isString } from 'senaev-utils/src/utils/String/isString';

import { logger } from './logger';

/** The CLI that answered: Claude Code, or Codex when the Claude limit is used up. */
export type PromptEngine = 'claude' | 'codex';

export type PromptResult = {
    engine: PromptEngine;
    /** The last message of the agent: the answer. */
    result: string;
    isError: boolean;
    durationMs: number;
    numTurns: number;
    costUsd: number | null;
};

export type PromptRunner = (prompt: string) => Promise<PromptResult>;

/** Runs one prompt with one CLI, stopping it after `timeoutMs`. */
export type EngineRunner = (prompt: string, timeoutMs: number) => Promise<PromptResult>;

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
        engine: 'claude',
        // A run that fails before the answer, for example on the turn limit, has no result.
        result: isString(result) ? result : '',
        isError,
        durationMs: isNumber(durationMs) ? durationMs : 0,
        numTurns: isNumber(numTurns) ? numTurns : 0,
        costUsd: isNumber(costUsd) ? costUsd : null,
    };
}

/**
 * The JSONL events that `codex exec --json` prints: the answer is the text of the last
 * `agent_message` item; a `turn.failed` event, or a run without an answer, is an error.
 */
export function parseCodexEvents(stdout: string, exitCode: number | null, durationMs: number): PromptResult {
    let answer: string | undefined;
    let failure: string | undefined;
    let numTurns = 0;

    for (const line of stdout.split('\n')) {
        if (line.trim() === '') {
            continue;
        }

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
            const { type: itemType, text } = item as Record<string, unknown>;

            if (itemType === 'agent_message' && isString(text)) {
                answer = text;
            }
        }
    }

    const isError = exitCode !== 0 || failure !== undefined || answer === undefined;

    return {
        engine: 'codex',
        result: answer ?? failure ?? '',
        isError,
        durationMs,
        numTurns,
        costUsd: null,
    };
}

/**
 * Claude Code ends a run with this text when the subscription limit is used up, e.g.
 * "You've hit your weekly limit · resets 5pm (UTC)" (2026-11-27).
 */
export function isClaudeLimitReached(result: PromptResult): boolean {
    const text = result.result.toLowerCase();

    return result.isError && (/\bhit your\b.*\blimit\b/.test(text) || text.includes('usage limit'));
}

export type SpawnedProcess = {
    writeStdin: (text: string) => void;
    /** Called once the process has exited and its output is read. */
    onClose: (listener: (stdout: string, stderr: string, exitCode: number | null) => void) => void;
    /** Called when the process could not start. */
    onError: (listener: (error: Error) => void) => void;
    kill: () => void;
};

export type ProcessSpawner = (args: string[]) => SpawnedProcess;

// After SIGTERM, the time the CLI has to stop before SIGKILL.
const KILL_GRACE_MS = 10_000;

function spawnCli(command: string, env: NodeJS.ProcessEnv): ProcessSpawner {
    return (args) => {
        const child = spawn(command, args, {
            env,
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
}

export const spawnClaude: ProcessSpawner = spawnCli('claude', process.env);

/** Codex reads its login and config.toml from `codexHome`, the data folder of the codex pod. */
export function createCodexSpawner(codexHome: string): ProcessSpawner {
    return spawnCli('codex', {
        ...process.env,
        CODEX_HOME: codexHome,
    });
}

/**
 * Runs the process with the prompt on stdin and settles once: with the parsed output when it
 * closes, or with an error when it cannot start or does not finish in time.
 */
function runProcess<T>({
    spawnProcess, args, prompt, timeoutMs, name, parse,
}: {
    spawnProcess: ProcessSpawner;
    args: string[];
    prompt: string;
    timeoutMs: number;
    name: string;
    parse: (stdout: string, stderr: string, exitCode: number | null) => T;
}): Promise<T> {
    return new Promise((resolve, reject) => {
        const child = spawnProcess(args);
        let settled = false;
        // Settles the request once: the timeout does not wait for the process to close.
        const settle = (finish: () => void) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                finish();
            }
        };
        const timer = setTimeout(() => {
            settle(() => reject(new Error(`${name} did not finish in ${timeoutMs} ms`)));
            child.kill();
        }, timeoutMs);

        child.onError((error) => settle(() => reject(error)));
        child.onClose((stdout, stderr, exitCode) => settle(() => {
            try {
                const parsed = parse(stdout, stderr, exitCode);

                resolve(parsed);
            } catch (error) {
                reject(error);
            }
        }));
        child.writeStdin(prompt);
    });
}

/**
 * Runs one prompt with `claude -p`, without approvals (the container is the sandbox), and
 * returns the final answer. The prompt goes through stdin, so its length is not limited by
 * the command line.
 */
export function createClaudeRunner({
    spawnClaude: spawnProcess,
    model,
}: {
    spawnClaude: ProcessSpawner;
    model: string;
}): EngineRunner {
    return (prompt, timeoutMs) => runProcess({
        spawnProcess,
        args: [
            '--print',
            '--output-format',
            'json',
            '--permission-mode',
            'bypassPermissions',
            '--model',
            model,
        ],
        prompt,
        timeoutMs,
        name: 'claude -p',
        parse: (stdout, stderr) => {
            try {
                return parsePromptResult(stdout);
            } catch {
                // Only the end of stderr: it says why the CLI stopped, and it holds no prompt text.
                throw new Error(`claude -p printed no result: ${stderr.trim().slice(-500)}`);
            }
        },
    });
}

/**
 * Runs one prompt with `codex exec`, without approvals or a sandbox (the container is the
 * sandbox). The model and the reasoning effort come from config.toml, which the codex pod
 * writes. The run folder is not a git repository, hence --skip-git-repo-check.
 */
export function createCodexRunner(spawnProcess: ProcessSpawner): EngineRunner {
    return (prompt, timeoutMs) => {
        const startedAt = Date.now();

        return runProcess({
            spawnProcess,
            args: [
                'exec',
                '--json',
                '--skip-git-repo-check',
                '--dangerously-bypass-approvals-and-sandbox',
                '-',
            ],
            prompt,
            timeoutMs,
            name: 'codex exec',
            parse: (stdout, _stderr, exitCode) => parseCodexEvents(stdout, exitCode, Date.now() - startedAt),
        });
    };
}

/**
 * Runs the prompt with Claude Code. When its subscription limit is used up and Codex is
 * available, runs the same prompt with Codex in the time that is left, so that both together
 * stay within `timeoutMs`, the wait of n8n.
 */
export function createPromptRunner({
    claude, codex, timeoutMs,
}: {
    claude: EngineRunner;
    codex: EngineRunner | undefined;
    timeoutMs: number;
}): PromptRunner {
    return async (prompt) => {
        const startedAt = Date.now();
        const claudeResult = await claude(prompt, timeoutMs);

        if (codex === undefined || !isClaudeLimitReached(claudeResult)) {
            return claudeResult;
        }

        const leftMs = timeoutMs - (Date.now() - startedAt);

        logger.warn({
            leftMs,
            claudeResult: claudeResult.result.slice(0, 200),
        }, '⚠️ The Claude limit is used up: running the prompt with Codex');

        return codex(prompt, leftMs);
    };
}
