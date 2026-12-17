import { isNodeShellExecutionId, NODE_SHELL_STDOUT_PREVIEW_CHARACTERS } from 'senaev-utils/src/nodeShell/nodeShellContract';
import { formatUtcDateTime } from 'senaev-utils/src/utils/Date/formatUtcDateTime/formatUtcDateTime';
import {
    escapeTelegramMarkdown, telegramBold, telegramCodeBlock,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import { formatCommandForDisplay } from './formatCommandForDisplay';
import type { NodeCommandRequest } from './nodeCommandRequests';

export const APPROVAL_CALLBACK_PREFIX = 'node-shell:';

export type ApprovalDecision = 'approve' | 'reject';

export function approvalButtons(requestId: string): InlineKeyboardMarkup {
    return {
        inline_keyboard: [
            [
                {
                    text: '✅ Approve',
                    callback_data: `${APPROVAL_CALLBACK_PREFIX}approve:${requestId}`,
                },
                {
                    text: '❌ Reject',
                    callback_data: `${APPROVAL_CALLBACK_PREFIX}reject:${requestId}`,
                },
            ],
        ],
    };
}

/** Whether the button belongs to a node-shell approval message. */
export function isNodeShellApprovalButton(data: string | undefined): data is string {
    return data?.startsWith(APPROVAL_CALLBACK_PREFIX) === true;
}

/** The decision and the request ID of a button press, or `undefined` for another or a malformed button. */
export function parseApprovalCallback(data: string | undefined): { decision: ApprovalDecision; requestId: string } | undefined {
    if (!isNodeShellApprovalButton(data)) {
        return undefined;
    }

    const [
        decision,
        requestId,
        extra,
    ] = data.slice(APPROVAL_CALLBACK_PREFIX.length).split(':', 3);

    if ((decision !== 'approve' && decision !== 'reject') || extra !== undefined) {
        return undefined;
    }

    if (requestId === undefined || !isNodeShellExecutionId(requestId)) {
        return undefined;
    }

    return {
        decision,
        requestId,
    };
}

/**
 * The approval message: what the user approves is exactly this command on this host. The
 * explanations come from the agent and are shown as plain text. The command is a code block,
 * formatted with shfmt to read on a phone; the node runs the original command.
 */
export function formatApprovalMessage({
    request, expiresAt, outcome, stdout,
}: {
    request: NodeCommandRequest;
    expiresAt: Date;
    /** The outcome line, or `undefined` for the initial approval message. */
    outcome: string | undefined;
    stdout: string | undefined;
}): string {
    // A Unicode code point takes at most two UTF-16 code units.
    const suffix = stdout?.slice(-2 * NODE_SHELL_STDOUT_PREVIEW_CHARACTERS) ?? '';
    const preview = Array.from(suffix).slice(-NODE_SHELL_STDOUT_PREVIEW_CHARACTERS).join('');

    const displayedCommand = formatCommandForDisplay(request.command);

    return [
        `🖥️ **Command for ==${escapeTelegramMarkdown(request.host)}==**`,
        '',
        `${telegramBold('Context:')} ${escapeTelegramMarkdown(request.context)}`,
        '',
        `${telegramBold('Action:')} ${escapeTelegramMarkdown(request.actionDescription)}`,
        '',
        `${telegramBold('Expected outcome:')} ${escapeTelegramMarkdown(request.expectedOutcome)}`,
        '',
        telegramCodeBlock(displayedCommand),
        '',
        escapeTelegramMarkdown(`Approve before ${formatUtcDateTime(expiresAt, { withSeconds: true })} UTC.`),
        ...outcome === undefined
            ? []
            : [
                '',
                escapeTelegramMarkdown(outcome),
            ],
        ...preview === ''
            ? []
            : [
                '',
                telegramCodeBlock(preview),
            ],
    ].join('\n');
}
