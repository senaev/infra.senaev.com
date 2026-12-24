import {
    describe, expect, it,
} from 'vitest';

import { hashRenderedNote } from './hashRenderedNote';

describe('hashRenderedNote', () => {
    // The hashes are stored in the vault: another value would push every note again after a deploy.
    it('keeps the format of the stored hashes', () => {
        const hash = hashRenderedNote({
            markdown: 'Text',
            media: [
                {
                    id: 'img0',
                    path: 'images/cat.png',
                },
            ],
            telegramPostCloneLinks: ['https://t.me/c/123/4'],
        });

        expect(hash).toBe('04701a28ce5d751d');
    });
});
