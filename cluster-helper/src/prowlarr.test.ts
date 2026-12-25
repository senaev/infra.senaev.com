import {
    afterEach, beforeEach, expect, it, vi,
} from 'vitest';

import { downloadProwlarrRelease, searchProwlarr } from './prowlarr';

vi.mock('./env', () => {
    return {
        PROWLARR_API_KEY: 'test-key',
        PROWLARR_URL: 'http://prowlarr',
    };
});

vi.mock('./logger', () => {
    return {
        logger: {
            info: vi.fn(),
            warn: vi.fn(),
            error: vi.fn(),
        },
    };
});

const fetchProwlarr = vi.fn<typeof fetch>();

beforeEach(() => {
    fetchProwlarr.mockReset();
    vi.stubGlobal('fetch', fetchProwlarr);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

it('sorts the releases by seeders without asking for the tracker status', async () => {
    const searchResponse = Response.json([
        { seeders: 1 },
        { seeders: 5 },
    ]);

    fetchProwlarr.mockResolvedValueOnce(searchResponse);

    const result = await searchProwlarr('query');

    expect(result).toEqual({
        type: 'finished',
        releases: [
            { seeders: 5 },
            { seeders: 1 },
        ],
        hasUnavailableTrackers: false,
    });
    expect(fetchProwlarr).toHaveBeenCalledOnce();
});

it.each([
    {
        trackerStatuses: [],
        hasUnavailableTrackers: false,
    },
    {
        trackerStatuses: [{ indexerId: 1 }],
        hasUnavailableTrackers: true,
    },
])('reports hasUnavailableTrackers=$hasUnavailableTrackers for an empty search', async ({
    trackerStatuses, hasUnavailableTrackers,
}) => {
    const searchResponse = Response.json([]);
    const statusResponse = Response.json(trackerStatuses);

    fetchProwlarr
        .mockResolvedValueOnce(searchResponse)
        .mockResolvedValueOnce(statusResponse);

    const result = await searchProwlarr('query');

    expect(result).toEqual({
        type: 'finished',
        releases: [],
        hasUnavailableTrackers,
    });
    expect(fetchProwlarr.mock.lastCall?.[0]).toBe('http://prowlarr/api/v1/indexerstatus');
});

it('reports a timeout when Prowlarr does not answer in time', async () => {
    fetchProwlarr.mockRejectedValueOnce(new DOMException('The operation timed out', 'TimeoutError'));

    const result = await searchProwlarr('query');

    expect(result).toEqual({ type: 'timeout' });
});

it('throws other errors', async () => {
    fetchProwlarr.mockRejectedValueOnce(new TypeError('fetch failed'));

    const result = searchProwlarr('query');

    await expect(result).rejects.toThrow('fetch failed');
});

function answerWithDownloadClients() {
    const clientsResponse = Response.json([
        {
            id: 1,
            name: 'first',
        },
        {
            id: 7,
            name: 'second',
        },
    ]);

    fetchProwlarr.mockResolvedValueOnce(clientsResponse);
}

it('sends the release to the download client with the given name', async () => {
    const downloadResponse = new Response();

    answerWithDownloadClients();
    fetchProwlarr.mockResolvedValueOnce(downloadResponse);

    await downloadProwlarrRelease({ guid: 'release' }, 'second');

    const { lastCall } = fetchProwlarr.mock;
    const bodyText = String(lastCall?.[1]?.body);
    const body: unknown = JSON.parse(bodyText);

    expect(lastCall?.[0]).toBe('http://prowlarr/api/v1/search');
    expect(body).toEqual({
        guid: 'release',
        downloadClientId: 7,
    });
});

it('does not download when Prowlarr has no client with the given name', async () => {
    answerWithDownloadClients();

    const result = downloadProwlarrRelease({ guid: 'release' }, 'third');

    await expect(result).rejects.toThrow('no download client with name=[third]');

    expect(fetchProwlarr).toHaveBeenCalledOnce();
});
