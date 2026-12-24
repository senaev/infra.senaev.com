import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';
/**
 * The fields of a Telegram update that are safe to log: its ID and its types (for example
 * `message` or `callback_query`), never the content, the users or the chats.
 */
export function describeTelegramUpdate(update: JsonObject): { updateId: unknown; types: string[] } {
    return {
        updateId: update.update_id,
        types: getObjectKeys(update).filter((key) => key !== 'update_id'),
    };
}
