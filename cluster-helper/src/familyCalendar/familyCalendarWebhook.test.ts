import Fastify, { type FastifyInstance } from 'fastify';
import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { FAMILY_CALENDAR_WEBHOOK_PATH, familyCalendarWebhook } from './familyCalendarWebhook';

const TOKEN = 'channel-token';

let server: FastifyInstance;
const notifyChanged = vi.fn<() => void>();

async function sendNotification(headers: Record<string, string>): Promise<number> {
    const response = await server.inject({
        method: 'POST',
        url: FAMILY_CALENDAR_WEBHOOK_PATH,
        headers,
    });

    return response.statusCode;
}

beforeEach(async () => {
    notifyChanged.mockReset();
    server = Fastify();
    await server.register(familyCalendarWebhook, {
        prefix: FAMILY_CALENDAR_WEBHOOK_PATH,
        token: TOKEN,
        watcher: { notifyChanged },
    });
});

describe('familyCalendarWebhook', () => {
    it('reports a change, also with a JSON content type and an empty body', async () => {
        const status = await sendNotification({
            'x-goog-channel-token': TOKEN,
            'x-goog-resource-state': 'exists',
            'content-type': 'application/json; charset=UTF-8',
            'content-length': '0',
        });

        expect(status).toBe(204);
        expect(notifyChanged).toHaveBeenCalledOnce();
    });

    it('accepts the first message of a channel without reporting a change', async () => {
        const status = await sendNotification({
            'x-goog-channel-token': TOKEN,
            'x-goog-resource-state': 'sync',
        });

        expect(status).toBe(204);
        expect(notifyChanged).not.toHaveBeenCalled();
    });

    it.each([
        { 'x-goog-resource-state': 'exists' },
        {
            'x-goog-resource-state': 'exists',
            'x-goog-channel-token': 'another-token',
        },
    ])('rejects a request without the token of the channel: %o', async (headers) => {
        const status = await sendNotification(headers);

        expect(status).toBe(401);
        expect(notifyChanged).not.toHaveBeenCalled();
    });
});
