import type { ClaudeSpawner } from './runClaude';

export function createFakeClaude() {
    const fake = {
        args: [] as string[],
        cwd: undefined as string | undefined,
        stdin: '',
        killed: false,
        close: (_stdout: string, _stderr: string) => {},
        fail: (_error: Error) => {},
    };
    const spawn: ClaudeSpawner = (args, cwd) => {
        fake.args = args;
        fake.cwd = cwd;

        return {
            writeStdin: (text) => {
                fake.stdin = text;
            },
            onClose: (listener) => {
                fake.close = listener;
            },
            onError: (listener) => {
                fake.fail = listener;
            },
            kill: () => {
                fake.killed = true;
            },
        };
    };

    return {
        fake,
        spawn,
    };
}
