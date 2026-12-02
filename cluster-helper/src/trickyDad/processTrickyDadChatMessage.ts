import { setTelegramMessageReaction } from 'senaev-utils/src/utils/TelegramApi/setTelegramMessageReaction';
import { TelegramMessage } from 'senaev-utils/src/utils/TelegramApi/types';

import { TG_TOKEN_SENAEV_COM_BOT } from '../env';
import type { LlmProvider } from '../llm/llmProviders';
import { logger } from '../logger';
import { parseTextOrAudioMessageFromTelegram } from '../parseTextOrAudioMessageFromTelegram';

import type { TrickyDadObsidianSyncApi } from './actions/TrickyDadAction';
import { runTrickyDadCommand } from './runTrickyDadCommand';
import { sendTrickyDadErrorReport, sendTrickyDadReport } from './sendTrickyDadReport';
import { TrickyDadSource } from './TrickyDadSource';

export async function processTrickyDadChatMessage(
    message: TelegramMessage,
    source: TrickyDadSource,
    obsidianSyncApi: TrickyDadObsidianSyncApi,
    llmProviders: LlmProvider[]
): Promise<void> {
    const startTime = Date.now();

    const command = await parseTextOrAudioMessageFromTelegram(message);

    if (!command) {
        logger.info('🔕 Ignoring non-text/audio message in tricky dad chat');

        return;
    }

    try {
        await setTelegramMessageReaction({
            chatId: String(message.chat.id),
            messageId: message.message_id,
            token: TG_TOKEN_SENAEV_COM_BOT,
            reactions: ['👀'],
        });
    } catch (err) {
        // A failed acknowledgement should never prevent a command from running.
        logger.warn({
            err,
            messageId: message.message_id,
        }, '⚠️ Could not react to tricky dad message');
    }

    logger.info({
        command,
        source,
    }, '👉 Processing tricky dad chat message');

    try {
        const result = await runTrickyDadCommand(command, source, obsidianSyncApi, llmProviders);
        const durationSeconds = ((Date.now() - startTime) / 1000).toFixed(2);

        logger.info({ result }, '✅ Finished processing tricky dad chat message');

        await sendTrickyDadReport({
            command,
            source,
            durationSeconds,
            result,
            replyToMessageId: message.message_id,
        });
    } catch (err) {
        logger.error(err, '❌ Failed to process tricky dad chat message');
        await sendTrickyDadErrorReport({
            command,
            err,
        });
    }
}
