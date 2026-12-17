import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { Integer } from 'senaev-utils/src/types/Number/Integer';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { TRANSPORT_TIMEOUT_MS } from 'senaev-utils/src/operations/operationLimits';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import type { DiaryTrackingItemsState } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';

import { readToolReply } from './chatGptMcp/callToolServer';
import type { ToolReply } from './chatGptMcp/toolFamilies';

export type ObsidianReminderInput = {
    title: string;
    date: string | null;
    source?: string;
};

export type Milestone = {
    fileName: string;
    path: string;
    /** The frontmatter property that matched, e.g. `birthday`, `holiday`, `death`. */
    type: string;
    age: number | null;
    /** Set instead of `age` for the month milestones of a young child, e.g. `18`. */
    ageMonths: number | null;
    emoji: string;
};

export type DayMilestones = {
    /** `YYYY-MM-DD` */
    date: string;
    milestones: Milestone[];
};

export type MilestonesOverview = {
    today: DayMilestones;
    tomorrow: DayMilestones;
};

export type ObsidianSyncApi = ReturnType<typeof createObsidianSyncApi>;

/**
 * Every call to obsidian-sync goes through the client, because obsidian-sync rejects any caller
 * without the client certificate that the client presents. The client talks only to obsidian-sync:
 * it refuses any other origin.
 */
export function createObsidianSyncApi(client: Pick<MtlsClient, 'fetch'>) {
    function fetchObsidianSync(path: string, init: RequestInit = {}): Promise<Response> {
        return client.fetch(path, init);
    }

    async function postToObsidianSync({
        path, args, timeoutMs, signal,
    }: { path: string; args: unknown; timeoutMs: number; signal?: AbortSignal }): Promise<ToolReply> {
        const response = await fetchObsidianSync(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(args),
            signal: createAbortSignalWithTimeout(timeoutMs, signal),
        });

        return readToolReply(response, 'obsidian-sync');
    }

    /** Runs a vault tool in obsidian-sync with `POST /vault/<name>`. */
    function callVaultTool(vaultToolName: string, args: unknown): Promise<ToolReply> {
        return postToObsidianSync({
            path: `/vault/${encodeURIComponent(vaultToolName)}`,
            args,
            timeoutMs: TRANSPORT_TIMEOUT_MS,
        });
    }

    /**
     * Collects the milestones (birthdays, holidays, ...) of a day and of the day after it by
     * calling the obsidian-sync container's `GET /milestones` HTTP API. Without `date`,
     * obsidian-sync uses its own idea of today.
     */
    async function getMilestones(date?: string): Promise<MilestonesOverview> {
        const query = date === undefined ? '' : `?date=${encodeURIComponent(date)}`;
        const obsidianSync = await fetchObsidianSync(`/milestones${query}`);
        const body = await readStatusResponse(obsidianSync).catch((error: unknown) => {
            throw new Error(`Failed to get milestones: ${stringifyUnknownError(error)}`, { cause: error });
        }) as MilestonesOverview;

        return {
            today: body.today,
            tomorrow: body.tomorrow,
        };
    }

    /**
     * Resolves a short link id by calling the obsidian-sync container's
     * `GET /short_links/:id` HTTP API, which reads the mapping from the Obsidian
     * vault's short_links.csv file.
     *
     * Returns the target URL, or `null` if the short link id is not found. An empty id (the bare
     * https://s.senaev.com/) has no link: obsidian-sync would answer 400 to it.
     */
    async function getShortLink(shortId: string): Promise<string | null> {
        if (shortId.trim() === '') {
            return null;
        }

        const response = await fetchObsidianSync(`/short_links/${encodeURIComponent(shortId)}`);

        if (response.status === 404) {
            return null;
        }

        const body = await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to resolve short link: ${stringifyUnknownError(error)}`, { cause: error });
        }) as { url: string };

        return body.url;
    }

    /**
     * Creates a new short link by calling the obsidian-sync container's
     * `POST /short_links` HTTP API, which validates the link and appends it to
     * the Obsidian vault's short_links.csv file.
     *
     * Returns the newly assigned short link id. Throws with the obsidian-sync
     * error message (e.g. an invalid link) on failure.
     */
    async function createShortLink(link: string): Promise<string> {
        const response = await fetchObsidianSync('/short_links', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ link }),
        });
        const body = await readStatusResponse(response) as { id: string };

        return body.id;
    }

    /**
     * Creates a reminder in the Obsidian vault by calling the obsidian-sync container's
     * `POST /reminders` HTTP API, which appends a checkbox line to the Obsidian Tasks
     * streaming file directly on disk.
     */
    async function addObsidianReminder(reminder: ObsidianReminderInput): Promise<void> {
        const response = await fetchObsidianSync('/reminders', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(reminder),
        });

        await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to add Obsidian reminder: ${stringifyUnknownError(error)}`, { cause: error });
        });
    }

    /**
     * Adds a job search round's answer at the top of the LLM Recommendations Log by calling the
     * obsidian-sync container's `POST /job-search/recommendations` HTTP API.
     */
    async function addJobSearchRecommendations(record: { date: string; time: string; text: string }): Promise<void> {
        const response = await fetchObsidianSync('/job-search/recommendations', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(record),
        });

        await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to add the job search recommendations: ${stringifyUnknownError(error)}`, { cause: error });
        });
    }

    /**
     * Creates several reminders in the Obsidian vault.
     *
     * The writes must stay sequential: `POST /reminders` does a read-modify-write of a
     * single vault file, so concurrent requests would overwrite each other and lose
     * reminders. The list is also written back-to-front because each request prepends
     * its line to the top of the file — writing in reverse leaves the reminders in the
     * vault in the same order the user said them.
     */
    async function addObsidianReminders(reminders: ObsidianReminderInput[]): Promise<void> {
        for (const reminder of [...reminders].reverse()) {
            await addObsidianReminder(reminder);
        }
    }

    /** The diary tracking items of the daily note of `date` and the id of its message. */
    async function getDiaryTrackingItems(date: DateString): Promise<DiaryTrackingItemsState> {
        const response = await fetchObsidianSync(`/diary-tracking-items?date=${encodeURIComponent(date)}`);
        const body = await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to read the diary tracking items: ${stringifyUnknownError(error)}`, { cause: error });
        });

        return body as DiaryTrackingItemsState;
    }

    /** Sets a diary tracking item of the daily note of `date`. */
    async function setDiaryTrackingItem(value: { date: DateString; id: string; value: Integer }): Promise<void> {
        const response = await fetchObsidianSync('/diary-tracking-items/value', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(value),
        });

        await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to set the diary tracking item: ${stringifyUnknownError(error)}`, { cause: error });
        });
    }

    /** Keeps the id of the diary tracking items message in the daily note of `date`. */
    async function setDiaryTrackingItemsMessage(message: { date: DateString; messageId: PositiveInteger }): Promise<void> {
        const response = await fetchObsidianSync('/diary-tracking-items/message', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(message),
        });

        await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to keep the diary tracking items message id: ${stringifyUnknownError(error)}`, { cause: error });
        });
    }

    /** Resource bytes use a separate authenticated route instead of managed result JSON pagination. */
    function readVaultResource(uri: string, signal?: AbortSignal): Promise<ToolReply> {
        return postToObsidianSync({
            path: '/vault-file-resource',
            args: { uri },
            timeoutMs: 65_000,
            ...signal !== undefined && { signal },
        });
    }

    return {
        fetchObsidianSync,
        callVaultTool,
        getMilestones,
        getShortLink,
        createShortLink,
        addObsidianReminders,
        addJobSearchRecommendations,
        getDiaryTrackingItems,
        setDiaryTrackingItem,
        setDiaryTrackingItemsMessage,
        readVaultResource,
    };
}
