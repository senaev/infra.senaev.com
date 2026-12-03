import { spawn } from 'node:child_process';
import { once } from 'node:events';

import {
    describe, expect, it,
} from 'vitest';

import { stopProcessGroup } from './runPrompt';

const GRACE_MS = 200;

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);

        return true;
    } catch {
        return false;
    }
}

describe('stopProcessGroup', () => {
    it('kills a command that ignores SIGTERM after the CLI has exited', async () => {
        // The leader stands for the CLI: it exits on SIGTERM. Its child ignores SIGTERM, like a
        // command that would outlive the CLI, and holds no pipe of the leader. sleep inherits the
        // ignored SIGTERM through exec.
        const leader = spawn('sh', [
            '-c',
            '(trap \'\' TERM; exec sleep 30) </dev/null >/dev/null 2>&1 & echo $!; trap \'exit 0\' TERM; wait',
        ], {
            detached: true,
            stdio: [
                'ignore',
                'pipe',
                'ignore',
            ],
        });
        const [firstChunk] = await once(leader.stdout, 'data') as [Buffer];
        const childPidText = firstChunk.toString().trim();
        const childPid = Number(childPidText);

        stopProcessGroup(leader, GRACE_MS);
        await once(leader, 'exit');

        const aliveAfterTerm = isAlive(childPid);

        expect(aliveAfterTerm).toBe(true);

        await new Promise((resolve) => setTimeout(resolve, GRACE_MS + 300));

        const aliveAfterKill = isAlive(childPid);

        expect(aliveAfterKill).toBe(false);
    });
});
