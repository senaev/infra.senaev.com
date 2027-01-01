import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { millisecondsSince } from 'senaev-utils/src/utils/timers/millisecondsSince/millisecondsSince';

import { logger } from '../logger';
import { collectVaultMarkdownFiles } from '../telegram-post-sync/collectVaultMarkdownFiles';

import type { VaultStore } from './VaultStore';

/**
 * Finds the links of all notes once after the start, so the first tool call that needs them does not wait for it.
 * Notes that change later are parsed by the next such call.
 */
export function startFindingLinks(store: Pick<VaultStore, 'createFileManagerForSource'>): { close: () => Promise<void> } {
    const files = store.createFileManagerForSource('mcp');
    const controller = new AbortController();
    const execution = createCommandExecution({ signal: controller.signal });

    const findLinks = async () => {
        const startedAt = performance.now();
        const notes = await collectVaultMarkdownFiles(files);

        // One by one, with a pause after each note, because the parsing blocks everything else.
        for (const { path } of notes) {
            await execution.checkpoint();

            try {
                await files.readLinks({
                    path,
                    execution,
                });
            } catch {
                execution.throwIfAborted();
                logger.warn({ path }, '⚠️ Could not read the links of a note');
            }
        }

        logger.info({
            notes: notes.length,
            durationMs: millisecondsSince(startedAt),
        }, '🔗 Found the links of all notes');
    };

    const finding = findLinks().catch((error) => {
        if (!controller.signal.aborted) {
            logger.warn(error, '⚠️ Could not find the links of all notes, the tools find them when they need them');
        }
    });

    return {
        close: async () => {
            controller.abort(new Error('Service stopping'));
            await finding;
        },
    };
}
