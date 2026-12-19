import { requireEnv } from 'senaev-utils/src/utils/env/requireEnv/requireEnv';

import { parseResumeSessionArgs, RESUME_SESSION_USAGE } from './resumeSessionArgs';
import { createSessionResumer, spawnClaude } from './runPrompt';

/**
 * Adds one turn with a message to an existing Claude Code session and prints the answer as JSON.
 * Run it in the claude-code container, for example through node-shell and `kubectl exec`:
 * `tsx /app/claude-code/prompt-api/resumeSession.ts <session UUID> <message>`.
 * Exit code 0 when the turn succeeded, 1 when it failed, 2 on bad arguments.
 */

// Remote Control runs its sessions in /code, so the turn runs there too.
const RESUME_DIRECTORY = '/code';
const RESUME_TIMEOUT_MS = 60 * 60 * 1000;

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const request = parseResumeSessionArgs(args);

    if (request === undefined) {
        process.stderr.write(`${RESUME_SESSION_USAGE}\n`);
        process.exitCode = 2;

        return;
    }

    process.chdir(RESUME_DIRECTORY);

    // A stopped `kubectl exec` or node-shell command stops the turn too.
    const controller = new AbortController();

    for (const stopSignal of [
        'SIGTERM',
        'SIGINT',
        'SIGHUP',
    ] as const) {
        process.once(stopSignal, () => controller.abort());
    }

    const resumeSession = createSessionResumer({
        spawnClaude,
        model: requireEnv('CLAUDE_CODE_MODEL'),
        timeoutMs: RESUME_TIMEOUT_MS,
    });
    const result = await resumeSession(request, controller.signal);

    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.isError ? 1 : 0;
}

// A failed run is an unhandled rejection: Node prints it and exits with 1.
void main();
