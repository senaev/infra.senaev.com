import {
    describe, expect, it,
} from 'vitest';

import { parseNoteFrontmatter } from './parseNoteFrontmatter';

describe('parseNoteFrontmatter', () => {
    it('keeps an unquoted date as a string and a boolean as a boolean', () => {
        const noteFrontmatter = parseNoteFrontmatter('---\nbirthday: 1964-04-14\nmilestones-hidden: true\n---\nbody');

        expect(noteFrontmatter).toEqual({
            birthday: '1964-04-14',
            'milestones-hidden': true,
        });
    });

    it('reads `yes` as a string, so it does not hide a note', () => {
        const noteFrontmatter = parseNoteFrontmatter('---\nmilestones-hidden: yes\n---\n');

        expect(noteFrontmatter).toEqual({ 'milestones-hidden': 'yes' });
    });

    it('accepts Windows line endings', () => {
        const noteFrontmatter = parseNoteFrontmatter('---\r\nholiday: 0001-12-31\r\n---\r\n');

        expect(noteFrontmatter).toEqual({ holiday: '0001-12-31' });
    });

    it('accepts a repeated key', () => {
        const noteFrontmatter = parseNoteFrontmatter('---\nbirthday: 0001-01-01\nbirthday: 0001-02-02\n---\n');

        expect(noteFrontmatter).toEqual({ birthday: '0001-02-02' });
    });

    it('gives null without frontmatter or for a non-object block', () => {
        const noteFrontmatter = parseNoteFrontmatter('just text');

        expect(noteFrontmatter).toBeNull();
        const noteFrontmatter2 = parseNoteFrontmatter('---\n- a\n- b\n---\n');

        expect(noteFrontmatter2).toBeNull();
    });
});
