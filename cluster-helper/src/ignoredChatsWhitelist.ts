import {
    DIARY_TRACKING_SENAEV_CHAT_ID,
    DIARY_TRACKING_WIFE_CHAT_ID,
    JOB_SEARCH_FRAMEWORK_CHAT_ID,
    TG_VPN_SUBSCRIPTION_CHAT_ID,
} from './env';

export const IGNORED_CHATS_WHITELIST = new Map<string, string>([
    [
        TG_VPN_SUBSCRIPTION_CHAT_ID,
        'VPN_SUBSCRIPTION',
    ],
    // The bot only posts there (n8n job search rounds, the Telegram MCP); messages of the owner are not processed yet.
    [
        JOB_SEARCH_FRAMEWORK_CHAT_ID,
        'JOB_SEARCH_FRAMEWORK',
    ],
    // The diary tracking items reminders move there later; until then their messages are not processed.
    [
        DIARY_TRACKING_SENAEV_CHAT_ID,
        'DIARY_TRACKING_SENAEV',
    ],
    [
        DIARY_TRACKING_WIFE_CHAT_ID,
        'DIARY_TRACKING_WIFE',
    ],
]);
