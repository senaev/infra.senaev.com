import { isNodeShellExecutionId, NODE_SHELL_STDOUT_PREVIEW_CHARACTERS } from 'senaev-utils/src/nodeShell/nodeShellContract';
import { formatUtcDateTime } from 'senaev-utils/src/utils/Date/formatUtcDateTime/formatUtcDateTime';
import {
    escapeTelegramMarkdown, telegramBold, telegramCodeBlock, telegramSpacedLines,
} from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import type { InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

import type { CommandCheck } from './checkNodeCommand';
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

const CHECK_LABELS = {
    matches: '✅ Matches',
    partly_matches: '⚠️ Partly matches',
    does_not_match: '🛑 Does not match',
    not_checked: '⚪ Not checked',
} as const;

/** The verdict of the command check with its reason, or that the check is still running. */
function formatCheck(check: CommandCheck | undefined): string {
    if (check === undefined) {
        return '🔎 Running…';
    }

    if (check.verdict === 'matches') {
        return CHECK_LABELS.matches;
    }

    return `${CHECK_LABELS[check.verdict]}: ${check.reason}`;
}

/**
 * The approval message: what the user approves is exactly this command on this host. The
 * explanations come from the agent and are shown as plain text. The command is a code block,
 * formatted with shfmt to read on a phone; the node runs the original command.
 */
export function formatApprovalMessage({
    request, check, expiresAt, outcome, stdout,
}: {
    request: NodeCommandRequest;
    /** `undefined` while the check runs. */
    check: CommandCheck | undefined;
    expiresAt: Date;
    /** The outcome line, or `undefined` for the initial approval message. */
    outcome: string | undefined;
    stdout: string | undefined;
}): string {
    // A Unicode code point takes at most two UTF-16 code units.
    const suffix = stdout?.slice(-2 * NODE_SHELL_STDOUT_PREVIEW_CHARACTERS) ?? '';
    const preview = Array.from(suffix).slice(-NODE_SHELL_STDOUT_PREVIEW_CHARACTERS).join('');

    const displayedCommand = formatCommandForDisplay(request.command);
    const displayedCheck = formatCheck(check);

    // A code block cannot be inside a paragraph, so it stays its own block.
    return [
        telegramSpacedLines([
            `🖥️ **Command for ==${escapeTelegramMarkdown(request.host)}==**`,
            `${telegramBold('Context:')} ${escapeTelegramMarkdown(request.context)}`,
            `${telegramBold('Action:')} ${escapeTelegramMarkdown(request.actionDescription)}`,
            `${telegramBold('Expected outcome:')} ${escapeTelegramMarkdown(request.expectedOutcome)}`,
            `${telegramBold('Check:')} ${escapeTelegramMarkdown(displayedCheck)}`,
        ]),
        telegramCodeBlock(displayedCommand),
        telegramSpacedLines([
            escapeTelegramMarkdown(`Approve before ${formatUtcDateTime(expiresAt, { withSeconds: true })} UTC.`),
            ...outcome === undefined ? [] : [escapeTelegramMarkdown(outcome)],
        ]),
        ...preview === '' ? [] : [telegramCodeBlock(preview)],
    ].join('\n\n');
}
