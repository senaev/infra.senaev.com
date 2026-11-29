import {
    describe, expect, it,
} from 'vitest';

import { hasRecord, insertRecordAfterHeader } from './insertRecordAfterHeader';

const HEADER = '# LLM Recommendations Log\n\nThe recommendations, newest first.\n\n---\n';

describe('insertRecordAfterHeader', () => {
    it('adds the first record under the header', () => {
        const insertRecordAfterHeaderResult = insertRecordAfterHeader(HEADER, '## [[2026-11-22]] 04:00 UTC', '**Round**\n\n1. Apply');

        expect(insertRecordAfterHeaderResult).toBe(`${HEADER}\n## [[2026-11-22]] 04:00 UTC\n\n**Round**\n\n1. Apply\n`);
    });

    it('puts a new record above the earlier ones', () => {
        const content = `${HEADER}\n## [[2026-11-21]] 04:00 UTC\n\nOld\n`;

        const insertRecordAfterHeaderResult = insertRecordAfterHeader(content, '## [[2026-11-22]] 04:00 UTC', 'New\n');

        expect(insertRecordAfterHeaderResult).toBe(`${HEADER}\n## [[2026-11-22]] 04:00 UTC\n\nNew\n\n## [[2026-11-21]] 04:00 UTC\n\nOld\n`);
    });

    it('keeps a `---` inside an earlier record in place', () => {
        const content = `${HEADER}\n## [[2026-11-21]] 04:00 UTC\n\nA\n\n---\n\nB\n`;
        const result = insertRecordAfterHeader(content, '## [[2026-11-22]] 04:00 UTC', 'New');

        const indexOfResult = result.indexOf('New');
        const indexOfResult2 = result.indexOf('## [[2026-11-21]]');

        expect(indexOfResult).toBeLessThan(indexOfResult2);
        const endsWithResult = result.endsWith('A\n\n---\n\nB\n');

        expect(endsWithResult).toBe(true);
    });

    it('keeps the text as it is, leading indentation included', () => {
        const insertRecordAfterHeaderResult = insertRecordAfterHeader(HEADER, '## h', '    SELECT 1;\n\n');

        expect(insertRecordAfterHeaderResult).toBe(`${HEADER}\n## h\n\n    SELECT 1;\n`);
    });

    it('rejects a note without the header separator', () => {
        expect(() => {
            return insertRecordAfterHeader('# Log\n', '## x', 'y');
        }).toThrow('---');
    });
});

describe('hasRecord', () => {
    it('finds a record only by its whole heading line', () => {
        const content = `${HEADER}\n## [[2026-11-21]] 04:00 UTC\n\nOld\n`;

        const hasRecordResult2 = hasRecord(content, '## [[2026-11-21]] 04:00 UTC');

        expect(hasRecordResult2).toBe(true);
        const hasRecordResult3 = hasRecord(content, '## [[2026-11-22]] 04:00 UTC');

        expect(hasRecordResult3).toBe(false);
        const hasRecordResult = hasRecord(content, '## [[2026-11-21]] 04:00');

        expect(hasRecordResult).toBe(false);
    });
});
