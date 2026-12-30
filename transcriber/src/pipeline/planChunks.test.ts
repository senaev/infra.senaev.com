import {
    describe, expect, it,
} from 'vitest';

import { mergeTimeRanges, planChunks } from './planChunks';

describe('mergeTimeRanges', () => {
    it('sorts the ranges and merges the overlapping ones', () => {
        const merged = mergeTimeRanges([
            {
                start: 10,
                end: 12,
            },
            {
                start: 0,
                end: 5,
            },
            {
                start: 4,
                end: 7,
            },
        ]);

        expect(merged).toEqual([
            {
                start: 0,
                end: 7,
            },
            {
                start: 10,
                end: 12,
            },
        ]);
    });
});

describe('planChunks', () => {
    it('keeps a short recording in one part', () => {
        const chunks = planChunks({
            durationSeconds: 100,
            speech: [],
            maxChunkSeconds: 1200,
            searchSeconds: 120,
        });

        expect(chunks).toEqual([
            {
                start: 0,
                end: 100,
            },
        ]);
    });

    it('cuts in the middle of the longest pause before the limit', () => {
        const chunks = planChunks({
            durationSeconds: 250,
            speech: [
                {
                    start: 0,
                    end: 80,
                },
                // A short pause from 80 to 82, and a long one from 85 to 95.
                {
                    start: 82,
                    end: 85,
                },
                {
                    start: 95,
                    end: 250,
                },
            ],
            maxChunkSeconds: 100,
            searchSeconds: 30,
        });

        expect(chunks[0]).toEqual({
            start: 0,
            end: 90,
        });
        expect(chunks.at(-1)?.end).toBe(250);
        const isWithinLimit = chunks.every(({ start, end }) => end - start <= 100);

        expect(isWithinLimit).toBe(true);
    });

    it('cuts at the limit when nobody pauses', () => {
        const chunks = planChunks({
            durationSeconds: 250,
            speech: [
                {
                    start: 0,
                    end: 250,
                },
            ],
            maxChunkSeconds: 100,
            searchSeconds: 30,
        });

        expect(chunks).toEqual([
            {
                start: 0,
                end: 100,
            },
            {
                start: 100,
                end: 200,
            },
            {
                start: 200,
                end: 250,
            },
        ]);
    });
});
