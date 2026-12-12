import { execFileSync } from 'node:child_process';

import {
    describe, expect, it,
} from 'vitest';

import { buildNodeCommand, escapeForSystemd } from './buildNodeCommand';

// What the login shell on the remote host does with the one string that ssh sends: split it into
// arguments. Each argument is printed with a NUL after it, so newlines inside stay visible.
function argumentsSeenByRemoteShell(remoteCommand: string): string[] {
    const output = execFileSync('/bin/sh', [
        '-c',
        `printf '%s\\0' ${remoteCommand}`,
    ], { encoding: 'utf8' });

    return output.split('\0').slice(0, -1);
}

describe('buildNodeCommand through a real shell', () => {
    it('gives the remote host the same systemd-run argv as the local host gets', () => {
        const command = 'echo "$HOME" \'quoted\' `id` $(hostname); printf "a\\nb" | wc -l # end';
        const nodeCommand = {
            executionId: 'e1',
            command,
            timeoutSeconds: 5,
        };
        const local = buildNodeCommand({ kind: 'local' }, {
            ...nodeCommand,
            host: 'hetzner',
        });
        const remote = buildNodeCommand({
            kind: 'ssh',
            destination: 'root@senaev-madrid',
        }, {
            ...nodeCommand,
            host: 'senaev-madrid',
        });
        const remoteCommand = remote.at(-1) ?? '';

        const argumentsSeenByRemoteShellResult = argumentsSeenByRemoteShell(remoteCommand);
        const slice = local.slice(7);

        expect(argumentsSeenByRemoteShellResult).toEqual(slice);
        const item = argumentsSeenByRemoteShell(remoteCommand).at(-1);
        const escapeForSystemdResult = escapeForSystemd(command);

        expect(item).toBe(escapeForSystemdResult);
    });
});
