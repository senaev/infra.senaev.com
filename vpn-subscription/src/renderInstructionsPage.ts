import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { escapeHtml } from 'senaev-utils/src/utils/String/escapeHtml/escapeHtml';

// Resolved against this module rather than the working directory, so the page renders the
// same no matter where the process was started from.
const INSTRUCTIONS_TEMPLATE_PATH = resolve(__dirname, 'instructions-page.html');

export function renderInstructionsPage({
    subscriptionUrl,
    title,
    announcements,
    telegramChatUrl,
}: {
    subscriptionUrl: string;
    title: string;
    announcements: string[];
    telegramChatUrl: string;
}): string {
    const template = readFileSync(INSTRUCTIONS_TEMPLATE_PATH, 'utf8');
    const happLink = `happ://add/${subscriptionUrl}`;
    const renderedAnnouncements = announcements
        .map((announcement) => {
            return `<li>${escapeHtml(announcement)}</li>`;
        })
        .join('');

    const escapeHtmlResult = escapeHtml(title);

    const escapeHtmlResult2 = escapeHtml(happLink);

    const escapeHtmlResult3 = escapeHtml(telegramChatUrl);

    return template
        .replaceAll('{TITLE}', escapeHtmlResult)
        .replaceAll('{HAPP_LINK}', escapeHtmlResult2)
        .replaceAll('{TELEGRAM_CHAT_URL}', escapeHtmlResult3)
        .replaceAll('{ANNOUNCEMENTS}', renderedAnnouncements);
}
