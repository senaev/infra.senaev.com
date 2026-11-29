import {
    describe, expect, it,
} from 'vitest';

import {
    buildNodeCommand, buildStopCommand, escapeForSystemd,
} from './buildNodeCommand';
import type { HostTarget } from './nodeHosts';

const local: HostTarget = { kind: 'local' };
const remote: HostTarget = {
    kind: 'ssh',
    destination: 'root@senaev-madrid',
};
const command = {
    executionId: 'abc-123',
    command: 'echo \'hi\' && id',
    timeoutSeconds: 30,
};

describe('buildStopCommand', () => {
    it('stops the unit of the execution on the local host', () => {
        const slice = buildStopCommand({ kind: 'local' }, 'abc-123').slice(7);

        expect(slice).toEqual([
            '/bin/sh',
            '-c',
            'touch \'/run/node-shell-abc-123.stop\' && systemctl stop node-shell-abc-123',
        ]);
    });

    it('stops it through ssh on another host', () => {
        const slice = buildStopCommand({
            kind: 'ssh',
            destination: 'root@senaev-madrid',
        }, 'abc-123').slice(-3);

        expect(slice).toEqual([
            'root@senaev-madrid',
            '--',
            '\'/bin/sh\' \'-c\' \'touch \'\\\'\'/run/node-shell-abc-123.stop\'\\\'\' && systemctl stop node-shell-abc-123\'',
        ]);
    });
});

describe('buildNodeCommand', () => {
    it('runs the command of the local host in the host, in a systemd unit', () => {
        const nodeCommand = buildNodeCommand(local, {
            ...command,
            host: 'hetzner',
        });

        expect(nodeCommand).toEqual([
            'nsenter',
            '--target',
            '1',
            '--all',
            '--root',
            '--wd',
            '--',
            'systemd-run',
            '--unit=node-shell-abc-123',
            '--description=node-shell abc-123',
            '--wait',
            '--pipe',
            '--collect',
            '--quiet',
            '--service-type=exec',
            '--property=RuntimeMaxSec=30',
            '--property=TimeoutStopSec=15',
            '--',
            '/bin/sh',
            '-c',
            'if [ -e \'/run/node-shell-abc-123.stop\' ]; then exit 143; fi; exec /bin/sh -c "$$0"',
            'echo \'hi\' && id',
        ]);
    });

    it('sends the command of another host through ssh from the host, quoted for the remote shell', () => {
        const argv = buildNodeCommand(remote, {
            ...command,
            host: 'senaev-madrid',
        });

        const slice = argv.slice(0, 8);

        expect(slice).toEqual([
            'nsenter',
            '--target',
            '1',
            '--all',
            '--root',
            '--wd',
            '--',
            'ssh',
        ]);
        expect(argv).toContain('BatchMode=yes');
        expect(argv).toContain('StrictHostKeyChecking=yes');
        const slice2 = argv.slice(-3);

        expect(slice2).toEqual([
            'root@senaev-madrid',
            '--',
            '\'systemd-run\' \'--unit=node-shell-abc-123\' \'--description=node-shell abc-123\' \'--wait\' \'--pipe\' \'--collect\' \'--quiet\' ' + '\'--service-type=exec\' \'--property=RuntimeMaxSec=30\' \'--property=TimeoutStopSec=15\' \'--\' \'/bin/sh\' \'-c\' ' + '\'if [ -e \'\\\'\'/run/node-shell-abc-123.stop\'\\\'\' ]; then exit 143; fi; exec /bin/sh -c "$$0"\' ' + '\'echo \'\\\'\'hi\'\\\'\' && id\'',
        ]);
    });

    it('keeps the command out of the unit description', () => {
        const argv = buildNodeCommand(local, {
            ...command,
            host: 'hetzner',
            command: 'curl -H "Authorization: secret-token" https://example.com',
        });

        const filteredItems = argv.filter((argument) => {
            return argument.startsWith('--description=');
        });

        expect(filteredItems).toEqual(['--description=node-shell abc-123']);
    });

    it('escapes every $ for systemd, so the shell gets its own variables', () => {
        const escapeForSystemdResult = escapeForSystemd('v=ok; echo "${v}" $HOME $$');

        expect(escapeForSystemdResult).toBe('v=ok; echo "$${v}" $$HOME $$$$');
        const item = buildNodeCommand(local, {
            ...command,
            host: 'hetzner',
            command: 'echo $HOME',
        }).at(-1);

        expect(item).toBe('echo $$HOME');
    });
});
