import { basename } from 'node:path';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { isDiaryName } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { isInteger } from 'senaev-utils/src/types/Number/Integer';
import { isPositiveInteger, type PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';

import { listVisibleNotes } from '../vault-tools/access/walkVault';
import type { VaultToolsConfig } from '../vault-tools/vaultToolsConfig';

const CHAT_ID_PROPERTY = 'diary_tracking-telegram_chat_id';
const USER_ID_PROPERTY = 'diary_tracking-telegram_user_id';

export type DiaryTrackingRecipient = { person: string; chatId: number; userId: PositiveInteger };

/** Reads the private Telegram bindings of person notes in the vault. */
export async function readDiaryTrackingRecipients(config: VaultToolsConfig): Promise<DiaryTrackingRecipient[]> {
    const execution = createCommandExecution();
    const paths = await listVisibleNotes({
        config,
        folder: '_people',
        execution,
    });
    const recipients: DiaryTrackingRecipient[] = [];

    for (const path of paths) {
        const filename = basename(path, config.noteExtension);

        if (!filename.startsWith('@')) {
            continue;
        }

        const frontmatter = await config.files.readFrontmatter({
            path,
            execution,
        });
        const chatId = frontmatter?.[CHAT_ID_PROPERTY];
        const userId = frontmatter?.[USER_ID_PROPERTY];

        if (chatId === undefined && userId === undefined) {
            continue;
        }

        const person = filename.slice(1);

        const validChat = isInteger(chatId) && Number.isSafeInteger(chatId) && chatId < 0;
        const validUser = isPositiveInteger(userId) && Number.isSafeInteger(userId);

        if (!isDiaryName(person) || !validChat || !validUser) {
            throw new Error('Invalid diary tracking Telegram binding');
        }

        if (recipients.some((recipient) => recipient.person === person || recipient.chatId === chatId || recipient.userId === userId)) {
            throw new Error('Duplicate diary tracking Telegram binding');
        }

        recipients.push({
            person,
            chatId,
            userId,
        });
    }

    return recipients;
}
