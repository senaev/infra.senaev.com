import type { FastifyPluginCallback } from 'fastify';

import type { FamilyCalendarWatcher } from './familyCalendarWatcher';

export const FAMILY_CALENDAR_WEBHOOK_PATH = '/family-calendar-webhook';

export type FamilyCalendarWebhookOptions = {
    /** Google sends it back in each notification. */
    token: string;
    watcher: Pick<FamilyCalendarWatcher, 'notifyChanged'>;
};

export const familyCalendarWebhook: FastifyPluginCallback<FamilyCalendarWebhookOptions> = (instance, {
    token, watcher,
}, done) => {
    // A notification is only headers. Its empty body can come with a JSON content type, which the
    // default parser rejects.
    instance.removeAllContentTypeParsers();
    instance.addContentTypeParser('*', (_request, payload, parsed) => {
        payload.resume();
        parsed(null);
    });

    instance.addHook('onRequest', (request, reply, hookDone) => {
        if (request.headers['x-goog-channel-token'] !== token) {
            reply.code(401).send('Unauthorized');

            return;
        }

        hookDone();
    });

    instance.post('/', (request, reply) => {
        // `sync` only says that the channel is open.
        if (request.headers['x-goog-resource-state'] !== 'sync') {
            watcher.notifyChanged();
        }

        reply.code(204).send();
    });

    done();
};
