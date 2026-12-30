import type { ChatMessageSender } from 'senaev-utils/src/promptApi/chatMessageContract';

import type { CodexSpawner, SpawnedCodex } from './runCodex';

export function createChatMessageSender({
    spawnCodex, timeoutMs, daemonSocket,
}: {
    spawnCodex: CodexSpawner;
    timeoutMs: number;
    daemonSocket: string;
}): ChatMessageSender {
    return ({ chatId, text }) => new Promise((resolve, reject) => {
        const startError = new Error('Could not start codex queue');
        let child: SpawnedCodex;

        try {
            // The managed daemon owns the live chats.
            child = spawnCodex([
                'queue',
                '--remote',
                `unix://${daemonSocket}`,
                '--thread',
                chatId,
                `--message=${text}`,
                '--resume',
            ], undefined);
        } catch {
            reject(startError);

            return;
        }

        const timer = setTimeout(() => {
            child.kill();
            reject(new Error(`codex queue did not finish in ${timeoutMs} ms`));
        }, timeoutMs);

        child.onError(() => {
            clearTimeout(timer);
            reject(startError);
        });
        child.onClose((_stdout, _stderr, exitCode) => {
            clearTimeout(timer);

            if (exitCode !== 0) {
                reject(new Error(`codex queue failed (exit code ${exitCode ?? 'unavailable'})`));

                return;
            }

            resolve();
        });
        child.writeStdin('');
    });
}
