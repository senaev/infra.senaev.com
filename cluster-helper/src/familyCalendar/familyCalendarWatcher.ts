import { randomUUID } from 'node:crypto';

import { MILLISECONDS_IN_DAY, MILLISECONDS_IN_MINUTE } from 'senaev-utils/src/types/Time/const';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { logger } from '../logger';

import {
    type GoogleCalendarApi, isExpiredSyncTokenError, type NotificationChannel,
} from './googleCalendarApi';

/**
 * Google closes a channel after 7 days and cannot renew it, so a new one is opened every day. The
 * sync after it also finds the changes whose notification was lost.
 */
export const CHANNEL_RENEWAL_INTERVAL_MS = MILLISECONDS_IN_DAY;
export const CHANNEL_RETRY_INTERVAL_MS = 5 * MILLISECONDS_IN_MINUTE;

export type FamilyCalendarWatcher = {
    start: () => void;
    /** Call it when Google reports a change. The notification does not say what changed. */
    notifyChanged: () => void;
    stop: () => Promise<void>;
};

/**
 * Logs every change of the family calendar. A failure of Google is logged and retried, and never
 * stops cluster-helper. The changes made while cluster-helper is down are not logged.
 *
 * Of an error only the message is logged: an error of the Google client also holds the request
 * with its credentials.
 */
export function createFamilyCalendarWatcher({
    api, webhookUrl, webhookToken,
}: {
    api: GoogleCalendarApi;
    webhookUrl: string;
    webhookToken: string;
}): FamilyCalendarWatcher {
    let syncToken: string | null = null;
    let channel: NotificationChannel | null = null;
    let renewalTimer: NodeJS.Timeout | undefined;
    let renewal = Promise.resolve();
    let lastSync = Promise.resolve();
    let isSyncWaiting = false;
    let isStopped = false;

    async function readFirstSyncToken(): Promise<void> {
        const changes = await api.listChanges(null);

        ({ syncToken } = changes);
        logger.info({ events: changes.events.length }, '📅 Family calendar read');
    }

    async function logChanges(): Promise<void> {
        if (syncToken === null) {
            await readFirstSyncToken();

            return;
        }

        try {
            const changes = await api.listChanges(syncToken);

            ({ syncToken } = changes);

            for (const {
                id, status, created, updated,
            } of changes.events) {
                logger.info({
                    eventId: id,
                    change: status === 'cancelled' ? 'deleted' : 'created or updated',
                    created,
                    updated,
                }, '📅 Family calendar event changed');
            }
        } catch (error) {
            if (!isExpiredSyncTokenError(error)) {
                throw error;
            }

            logger.warn('⚠️ Family calendar sync token expired, some changes are not logged');
            syncToken = null;
            await readFirstSyncToken();
        }
    }

    /** Runs one sync at a time. A sync that has not started yet also covers the later calls. */
    function sync(): Promise<void> {
        if (!isSyncWaiting) {
            isSyncWaiting = true;
            lastSync = lastSync.then(async () => {
                isSyncWaiting = false;

                try {
                    await logChanges();
                } catch (error) {
                    logger.error({ error: stringifyUnknownError(error) }, '❌ Failed to read the family calendar changes');
                }
            });
        }

        return lastSync;
    }

    async function closeChannel(oldChannel: NotificationChannel): Promise<void> {
        try {
            await api.closeChannel(oldChannel);
        } catch (error) {
            // It expires by itself.
            logger.warn({ error: stringifyUnknownError(error) }, '⚠️ Failed to close a family calendar channel');
        }
    }

    async function renewChannel(): Promise<void> {
        let nextRenewalMs = CHANNEL_RENEWAL_INTERVAL_MS;

        try {
            const oldChannel = channel;

            channel = await api.openChannel({
                id: randomUUID(),
                token: webhookToken,
                webhookUrl,
            });
            logger.info('✅ Subscribed to the family calendar changes');

            if (oldChannel !== null) {
                await closeChannel(oldChannel);
            }
        } catch (error) {
            nextRenewalMs = CHANNEL_RETRY_INTERVAL_MS;
            logger.error({ error: stringifyUnknownError(error) }, '❌ Failed to subscribe to the family calendar changes');
        }

        await sync();

        if (!isStopped) {
            renewalTimer = setTimeout(startRenewal, nextRenewalMs);
        }
    }

    function startRenewal(): void {
        renewal = renewChannel();
    }

    return {
        start: startRenewal,
        notifyChanged: () => {
            void sync();
        },
        stop: async () => {
            isStopped = true;
            clearTimeout(renewalTimer);
            await renewal;

            if (channel !== null) {
                await closeChannel(channel);
            }
        },
    };
}
