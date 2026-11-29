import {
    describe, expect, it, vi,
} from 'vitest';

import type { LoginSession } from './login';
import { createPendingLoginSlot } from './pendingLogin';

function login() {
    const session: LoginSession = {
        authorizationUrl: Promise.resolve('https://example.com'),
        submitCode: vi.fn(),
        cancel: vi.fn(),
    };

    return {
        session,
        report: vi.fn(() => {
            return Promise.resolve();
        }),
        onCancel: vi.fn(),
    };
}

describe('the pending login slot', () => {
    it('stops the waiting login when another one begins', () => {
        const slot = createPendingLoginSlot();
        const first = login();
        const second = login();

        slot.begin(first);
        slot.begin(second);

        expect(first.session.cancel).toHaveBeenCalledOnce();
        expect(first.onCancel).toHaveBeenCalledOnce();
        const currentResult = slot.current();

        expect(currentResult).toBe(second);
    });

    it('hands the waiting login over once, without stopping it', () => {
        const slot = createPendingLoginSlot();
        const waiting = login();

        slot.begin(waiting);

        const takeResult2 = slot.take();

        expect(takeResult2).toBe(waiting);
        const takeResult = slot.take();

        expect(takeResult).toBeNull();
        expect(waiting.session.cancel).not.toHaveBeenCalled();
    });

    it('stops a given session only while it still waits', () => {
        const slot = createPendingLoginSlot();
        const first = login();
        const second = login();

        slot.begin(first);
        slot.begin(second);
        slot.cancel(first.session);

        expect(second.session.cancel).not.toHaveBeenCalled();
        const currentResult2 = slot.current();

        expect(currentResult2).toBe(second);

        slot.cancel(second.session);

        expect(second.session.cancel).toHaveBeenCalledOnce();
        const currentResult = slot.current();

        expect(currentResult).toBeNull();
    });
});
