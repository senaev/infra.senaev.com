import {
    afterEach, beforeEach, expect, it, vi,
} from 'vitest';

import { searchProwlarr } from './prowlarr';

vi.mock('node:fs/promises', () => {
    return { readFile: vi.fn(() => Promise.resolve('<Config><ApiKey>test-key</ApiKey></Config>')) };
});

vi.mock('./env', () => {
    return {
        PROWLARR_CONFIG_FILE: '/config.xml',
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
