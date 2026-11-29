import { createShutdownController } from 'senaev-utils/src/utils/process/createShutdownController';

import { logger } from './logger';
import { runCodeToolsServer } from './server/runCodeToolsServer';
import { createCodeToolsConfig } from './tools/codeToolsConfig';

const subscribeShutdown = createShutdownController(
    process,
    (error) => {
        return logger.error(error, '❌ Code tools shutdown failed');
    }
);

async function main(): Promise<void> {
    const codeToolsConfig = createCodeToolsConfig();
    const server = await runCodeToolsServer(codeToolsConfig);

    subscribeShutdown(() => {
        return server.close();
    });
}

// A failed start is an unhandled rejection: Node prints it and exits with 1.
void main();
