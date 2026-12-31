import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createClusterHelperApi } from './clusterHelperApi';

describe('createClusterHelperApi', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('sends only the text of the notification', async () => {
        const response = new Response(null, { status: 204 });
        const fetch = vi.fn().mockResolvedValue(response);

        await createClusterHelperApi({ fetch }).sendCleanupNotification('cleaned');

        const expectedRequest = expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ text: 'cleaned' }),
        }) as RequestInit;

        expect(fetch).toHaveBeenCalledExactlyOnceWith('/media-server/cleanup-notification', expectedRequest);
    });

    it('sends again after a network error and after an error status', async () => {
        const networkError = new TypeError('fetch failed');
        const failedResponse = new Response(null, { status: 500 });
        const response = new Response(null, { status: 204 });
        const fetch = vi.fn()
            .mockRejectedValueOnce(networkError)
            .mockResolvedValueOnce(failedResponse)
            .mockResolvedValueOnce(response);
        const sending = createClusterHelperApi({ fetch }).sendCleanupNotification('cleaned');

        await vi.runAllTimersAsync();
        await sending;

        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('fails when cluster-helper never accepts the notification', async () => {
        const fetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
        const sending = createClusterHelperApi({ fetch }).sendCleanupNotification('cleaned');
        const expectation = expect(sending).rejects.toThrow('fetch failed');

        await vi.runAllTimersAsync();
        await expectation;

        expect(fetch).toHaveBeenCalledTimes(10);
    });
});
