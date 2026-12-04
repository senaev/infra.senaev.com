import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

it('loads the service and its shared TypeScript dependencies in plain Node', async () => {
    const startup = promisify(execFile)(process.execPath, ['src/index.ts'], {
        cwd: new URL('../', import.meta.url),
        env: {},
        timeout: 5000,
    });

    await expect(startup).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining('Error: Missing required environment variable: VPN_SUBSCRIPTION_CHAT_ID'),
    });
});
