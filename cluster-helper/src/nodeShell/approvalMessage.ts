import { isNodeShellExecutionId } from 'senaev-utils/src/nodeShell/nodeShellContract';
import {
    escapeTelegramMarkdown, telegramBold, telegramCode, telegramCodeBlock,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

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

/** The decision and the request ID of a button press, or `undefined` for another button. */
export function parseApprovalCallback(data: string | undefined): { decision: ApprovalDecision; requestId: string } | undefined {
    if (!data?.startsWith(APPROVAL_CALLBACK_PREFIX)) {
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
 * explanations come from the agent and are shown as plain text; the command is a code block.
 */
export function formatApprovalMessage({
    requestId, request, expiresAt, outcome,
}: {
    requestId: string;
    request: NodeCommandRequest;
    expiresAt: Date;
    /** The outcome line, or `undefined` for the initial approval message. */
    outcome: string | undefined;
}): string {
    return [
        `🖥️ ${telegramBold(`Command for ${request.host}`)}`,
        '',
        `${telegramBold('Context:')} ${escapeTelegramMarkdown(request.context)}`,
        '',
        `${telegramBold('Action:')} ${escapeTelegramMarkdown(request.actionDescription)}`,
        '',
        `${telegramBold('Expected outcome:')} ${escapeTelegramMarkdown(request.expectedOutcome)}`,
        '',
        telegramCodeBlock(request.command),
        '',
        escapeTelegramMarkdown(`Timeout: ${request.timeoutSeconds} s. Approve before ${expiresAt.toISOString().slice(11, 19)} UTC.`),
        `Request: ${telegramCode(requestId)}`,
        ...outcome === undefined
            ? []
            : [
                '',
                escapeTelegramMarkdown(outcome),
            ],
    ].join('\n');
}
