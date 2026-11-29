import {
    describe, expect, it,
} from 'vitest';

import {
    approvalButtons, formatApprovalMessage, parseApprovalCallback,
} from './approvalMessage';

const REQUEST_ID = '6f1c2a9e-0d6b-4f4e-9d3a-1b2c3d4e5f60';

describe('approval message', () => {
    it('reads back the decision of its own buttons, within the 64 bytes of callback data', () => {
        const [buttons] = approvalButtons(REQUEST_ID).inline_keyboard;
        const data = (buttons ?? []).map((button) => {
            return ('callback_data' in button ? button.callback_data : '');
        });
        const parsedCallbacks = data.map((value) => {
            return parseApprovalCallback(value);
        });
        const callbackByteLengths = data.map((value) => {
            return Buffer.byteLength(value);
        });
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

    it('shows the command as a code block and escapes the explanations', () => {
        const text = formatApprovalMessage({
            request: {
                host: 'senaev-madrid',
                command: 'echo ``` && ls',
                context: 'Fix *the* [link](x)',
                actionDescription: 'Lists files.',
                expectedOutcome: 'A list.',
            },
            expiresAt: new Date('2026-11-28T12:10:00.000Z'),
            outcome: '✅ Approved, running…',
            stdout: undefined,
        });
        const endsWithOutcome = text.endsWith('✅ Approved, running…');

        expect(text).toContain('🖥️ **Command for ==senaev\\-madrid==**');
        expect(text).not.toContain('Request:');
        expect(text).not.toContain('Timeout:');
        expect(text).toContain('````\necho ``` && ls\n````');
        expect(text).toContain('Fix \\*the\\* \\[link\\]\\(x\\)');
        expect(text).toContain('Approve before 12:10:00 UTC');
        expect(endsWithOutcome).toBe(true);
    });
});
