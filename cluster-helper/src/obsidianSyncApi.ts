import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type { DiaryTrackingValue } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { TRANSPORT_TIMEOUT_MS } from 'senaev-utils/src/operations/operationLimits';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { readStatusResponse } from 'senaev-utils/src/utils/http/readStatusResponse/readStatusResponse';
import { createAbortSignalWithTimeout } from 'senaev-utils/src/utils/Abort/createAbortSignalWithTimeout/createAbortSignalWithTimeout';
import type { MtlsClient } from 'senaev-utils/src/utils/mtls/mtlsClient';
import type { DiaryTrackingItemExplanation, DiaryTrackingItemsState } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';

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
    aliases: string[];
    /** The frontmatter property that matched, e.g. `birthday`. */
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

/** obsidian-sync rejects any caller without the mTLS client certificate this client presents. */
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

    function callVaultTool(vaultToolName: string, args: unknown): Promise<ToolReply> {
        return postToObsidianSync({
            path: `/vault/${encodeURIComponent(vaultToolName)}`,
            args,
            timeoutMs: TRANSPORT_TIMEOUT_MS,
        });
    }

    /** The milestones of `date` and the day after it; without `date`, obsidian-sync picks today. */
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

    /** An empty id (the bare https://s.senaev.com/) has no link: obsidian-sync would answer 400. */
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
     * Sequential: `POST /reminders` is a read-modify-write of one file, so parallel requests lose
     * reminders. Reversed: each request prepends its line, so the file keeps the given order.
     */
    async function addObsidianReminders(reminders: ObsidianReminderInput[]): Promise<void> {
        for (const reminder of [...reminders].reverse()) {
            await addObsidianReminder(reminder);
        }
    }

    /** The diary tracking items of the daily note of `date` and the id of its message. */
    /** The items of `person` that the daily note of `date` has, and the id of their message. */
    async function getDiaryTrackingItems({ date, person }: { date: DateString; person: string }): Promise<DiaryTrackingItemsState> {
        const query = new URLSearchParams({
            date,
            person,
        });
        const response = await fetchObsidianSync(`/diary-tracking-items?${query}`);
        const body = await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to read the diary tracking items: ${stringifyUnknownError(error)}`, { cause: error });
        });

        return body as DiaryTrackingItemsState;
    }

    async function getDiaryTrackingItemExplanation(id: string): Promise<DiaryTrackingItemExplanation | undefined> {
        const query = new URLSearchParams({ id });
        const response = await fetchObsidianSync(`/diary-tracking-items/explanation?${query}`);

        if (response.status === 404) {
            return undefined;
        }

        return await readStatusResponse(response) as DiaryTrackingItemExplanation;
    }

    /** Sets a diary tracking item of the daily note of `date`; `null` clears it. */
    async function setDiaryTrackingItem(value: { date: DateString; id: string; value: DiaryTrackingValue }): Promise<void> {
        const response = await fetchObsidianSync('/diary-tracking-items/value', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(value),
        });

        await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to set the diary tracking item: ${stringifyUnknownError(error)}`, { cause: error });
        });
    }

    /** Creates the daily note of `date` from the template when it is missing, so it has the empty items of the day. */
    async function createMissingDailyNote(date: DateString): Promise<void> {
        const response = await fetchObsidianSync('/daily-notes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date }),
        });

        await readStatusResponse(response).catch((error: unknown) => {
            throw new Error(`Failed to create the daily note: ${stringifyUnknownError(error)}`, { cause: error });
        });
    }

    /** Keeps the id of the diary tracking items message in the daily note of `date`. */
    async function setDiaryTrackingItemsMessage(message: { date: DateString; person: string; messageId: PositiveInteger }): Promise<void> {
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
        getDiaryTrackingItemExplanation,
        setDiaryTrackingItem,
        setDiaryTrackingItemsMessage,
        createMissingDailyNote,
        readVaultResource,
    };
}
