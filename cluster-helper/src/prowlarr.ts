import { PROWLARR_API_KEY, PROWLARR_URL } from './env';
import { logger } from './logger';

// Below the 300 s after which fetch itself fails with an unclear `fetch failed`.
const SEARCH_TIMEOUT_MS = 290_000;

export type ProwlarrSearchResult =
    | { type: 'timeout' }
    | {
        type: 'finished';
        releases: ProwlarrRelease[];
        /** Checked only when there are no releases: Prowlarr answers with an empty list when trackers fail. */
        hasUnavailableTrackers: boolean;
    };

export interface ProwlarrRelease {
    age?: number;
    downloadUrl?: string;
    guid?: string;
    indexer?: string;
    indexerId?: number;
    infoUrl?: string;
    leechers?: number;
    peers?: number;
    publishDate?: string;
    seeders?: number;
    size?: number;
    title?: string;
}

interface ProwlarrDownloadClient {
    id: number;
    name: string;
}

async function prowlarrApiCall<T>({
    body,
    method,
    path,
    signal,
}: {
    body?: unknown;
    method: 'GET' | 'POST';
    path: string;
    signal: AbortSignal | null;
}): Promise<T> {
    logger.info({
        method,
        path,
    }, '👉 Calling Prowlarr API');

    const response = await fetch(`${PROWLARR_URL}${path}`, {
        method,
        signal,
        headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': PROWLARR_API_KEY,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
    });

    const rawBody = await response.text();

    if (!response.ok) {
        logger.error(
            {
                method,
                path,
                status: response.status,
            },
            '❌ Prowlarr API call failed'
        );
        throw new Error(`❌ Prowlarr API ${method} ${path} failed: HTTP ${response.status} ${response.statusText}${rawBody ? ` - ${rawBody}` : ''}`);
    }

    const result = (rawBody ? JSON.parse(rawBody) : undefined) as T;

    logger.info(
        {
            method,
            path,
            status: response.status,
            responseSize: rawBody.length,
        },
        '✅ Prowlarr API call finished'
    );

    return result;
}

/** Prowlarr lists here only the trackers that it skips for a while after a failure. */
async function hasUnavailableProwlarrTrackers(): Promise<boolean> {
    const unavailableTrackers = await prowlarrApiCall<unknown[]>({
        method: 'GET',
        path: '/api/v1/indexerstatus',
        signal: null,
    });

    return unavailableTrackers.length > 0;
}

export async function searchProwlarr(query: string): Promise<ProwlarrSearchResult> {
    logger.info({ query }, '👉 Searching Prowlarr releases');
    const searchParams = new URLSearchParams({
        query,
        type: 'search',
    });
    let releases: ProwlarrRelease[];

    try {
        releases = await prowlarrApiCall<ProwlarrRelease[]>({
            method: 'GET',
            path: `/api/v1/search?${searchParams.toString()}`,
            signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
        });
    } catch (error) {
        if (error instanceof Error && error.name === 'TimeoutError') {
            logger.warn({ query }, '⚠️ Prowlarr search timed out');

            return { type: 'timeout' };
        }

        throw error;
    }

    if (releases.length === 0) {
        const hasUnavailableTrackers = await hasUnavailableProwlarrTrackers();

        logger.info({
            query,
            hasUnavailableTrackers,
        }, '✅ Prowlarr search found nothing');

        return {
            type: 'finished',
            releases,
            hasUnavailableTrackers,
        };
    }

    const sortedReleases = releases.sort((left, right) => {
        const rightSeeds = right.seeders ?? right.peers ?? 0;
        const leftSeeds = left.seeders ?? left.peers ?? 0;

        return rightSeeds - leftSeeds;
    });

    logger.info({
        query,
        count: sortedReleases.length,
    }, '✅ Finished Prowlarr search');

    return {
        type: 'finished',
        releases: sortedReleases,
        hasUnavailableTrackers: false,
    };
}

/** Prowlarr takes the client by its id, but only the name is the same after Prowlarr is set up again. */
async function getProwlarrDownloadClientId(name: string): Promise<number> {
    const clients = await prowlarrApiCall<ProwlarrDownloadClient[]>({
        method: 'GET',
        path: '/api/v1/downloadclient',
        signal: null,
    });
    const client = clients.find((candidate) => candidate.name === name);

    // Without an id Prowlarr picks a client itself, which can be the one of another media server.
    if (!client) {
        throw new Error(`Prowlarr has no download client with name=[${name}]`);
    }

    return client.id;
}

/** Sends the release to the download client with this name in Prowlarr. */
export async function downloadProwlarrRelease(release: ProwlarrRelease, downloadClientName: string): Promise<void> {
    logger.info({
        title: release.title ?? 'Untitled',
        downloadClientName,
    }, '👉 Sending Prowlarr release to download');
    const downloadClientId = await getProwlarrDownloadClientId(downloadClientName);

    await prowlarrApiCall<void>({
        method: 'POST',
        path: '/api/v1/search',
        body: {
            ...release,
            downloadClientId,
        },
        signal: null,
    });
    logger.info({ title: release.title ?? 'Untitled' }, '✅ Sent Prowlarr release to download');
}
