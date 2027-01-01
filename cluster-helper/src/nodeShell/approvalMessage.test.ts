import {
    describe, expect, it,
} from 'vitest';
import { TELEGRAM_EMPTY_LINE } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';

import {
    approvalButtons, formatApprovalMessage, isNodeShellApprovalButton, parseApprovalCallback,
} from './approvalMessage';

const REQUEST_ID = '6f1c2a9e-0d6b-4f4e-9d3a-1b2c3d4e5f60';

describe('approval message', () => {
    it('reads back the decision of its own buttons, within the 64 bytes of callback data', () => {
        const [buttons] = approvalButtons(REQUEST_ID).inline_keyboard;
        const data = (buttons ?? []).map((button) => 'callback_data' in button ? button.callback_data : '');
        const parsedCallbacks = data.map((value) => parseApprovalCallback(value));
        const callbackByteLengths = data.map((value) => Buffer.byteLength(value));
        const longestCallbackLength = Math.max(...callbackByteLengths);

        expect(parsedCallbacks).toEqual([
            {
                decision: 'approve',
                requestId: REQUEST_ID,
            },
            {
                decision: 'reject',
                requestId: REQUEST_ID,
            },
        ]);
        expect(longestCallbackLength).toBeLessThanOrEqual(64);
    });

    it.each([
        undefined,
        'torrent:page:s:1',
        'node-shell:cancel:abc',
        'node-shell:approve:',
        'node-shell:approve:abc:',
        'node-shell:approve:abc:def',
        'node-shell:approve:abc_def',
        'node-shell:approve:abcé',
        'node-shell:approve:abc\n',
    ])('rejects invalid callback data %j', (data) => {
        const callback = parseApprovalCallback(data);

        expect(callback).toBeUndefined();
    });

    it.each([
        [
            'node-shell:approve:abc',
            true,
        ],
        [
            'node-shell:',
            true,
        ],
        [
            'diary-tracking-item:2026-12-13:mood:5',
            false,
        ],
        [
            undefined,
            false,
        ],
    ] as const)('tells %s by its prefix: %s', (data, expected) => {
        const isButton = isNodeShellApprovalButton(data);

        expect(isButton).toBe(expected);
    });

    it('shows the formatted command as a code block and escapes the explanations', () => {
        const text = formatApprovalMessage({
            request: {
                host: 'senaev-madrid',
                command: 'echo \'```\' && ls; cat x',
                context: 'Fix *the* [link](x)',
                actionDescription: 'Lists files.',
                expectedOutcome: 'A list.',
            },
            check: {
                verdict: 'partly_matches',
                reason: 'Also reads x.',
            },
            expiresAt: new Date('2026-11-29T01:10:00.000Z'),
            outcome: '✅ Approved, running…',
            stdout: undefined,
        });
        const endsWithOutcome = text.endsWith('✅ Approved, running…');

        expect(text).toContain('🖥️ **Command for ==senaev\\-madrid==**');
        expect(text).toContain('**Check:** ⚠️ Partly matches: Also reads x\\.');
        expect(text).not.toContain('Request:');
        expect(text).not.toContain('Timeout:');
        expect(text).toContain('````\necho \'```\' \\\n  && ls\ncat x\n````');
        expect(text).toContain('Fix \\*the\\* \\[link\\]\\(x\\)');
        expect(text).toContain('Approve before 29\\-11\\-2026 01:10:00 UTC');
        expect(endsWithOutcome).toBe(true);
    });

    it.each([
        [
            { verdict: 'matches' },
            '**Check:** ✅ Matches',
        ],
        [
            {
                verdict: 'does_not_match',
                reason: 'It deletes.',
            },
            '**Check:** 🛑 Does not match: It deletes\\.',
        ],
        [
            {
                verdict: 'not_checked',
                reason: 'Codex and Claude Code gave no usable answer.',
            },
            '**Check:** ⚪ Not checked: Codex and Claude Code gave no usable answer\\.',
        ],
    ] as const)('shows the check %o', (check, line) => {
        const text = formatApprovalMessage({
            request: {
                host: 'hetzner',
                command: 'ls',
                context: 'Context.',
                actionDescription: 'Action.',
                expectedOutcome: 'Outcome.',
            },
            check,
            expiresAt: new Date('2026-11-29T01:10:00.000Z'),
            outcome: undefined,
            stdout: undefined,
        });

        expect(text).toContain(line);
    });

    it('puts a visible empty line after the title and between the sections', () => {
        const text = formatApprovalMessage({
            request: {
                host: 'senaev-madrid',
                command: 'ls',
                context: 'Context.',
                actionDescription: 'Action.',
                expectedOutcome: 'Outcome.',
            },
            check: undefined,
            expiresAt: new Date('2026-11-29T01:10:00.000Z'),
            outcome: undefined,
            stdout: undefined,
        });
        const blocks = text.split('\n\n');
        const emptyLine = `  \n${TELEGRAM_EMPTY_LINE}  \n`;

        expect(blocks).toEqual([
            [
                '🖥️ **Command for ==senaev\\-madrid==**',
                '**Context:** Context\\.',
                '**Action:** Action\\.',
                '**Expected outcome:** Outcome\\.',
                '**Check:** 🔎 Running…',
            ].join(emptyLine),
            '```\nls\n```',
            'Approve before 29\\-11\\-2026 01:10:00 UTC\\.',
        ]);
    });
});
