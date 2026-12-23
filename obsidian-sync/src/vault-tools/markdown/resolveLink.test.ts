import {
    describe, expect, it,
} from 'vitest';
import { extractLinks } from 'senaev-utils/src/obsidianMarkdown/extractLinks';

import { createLinkIndex, resolveLink } from './resolveLink';

const FILES = [
    'Apache.md',
    'notes/Ideas.md',
    'archive/Ideas.md',
    'places/cities/Madrid.md',
    'work/DataDog/Flex.md',
    'work/Yandex/Flex.md',
    'work/common/Log.md',
    'home/common/Log.md',
    '_Resources/photo.png',
    'periodic/day/2026-10-07.md',
];

const ALIASES = new Map([
    [
        '_people/@luli.md',
        [
            'Luli',
            'Юля',
        ],
    ],
]);

const index = createLinkIndex([
    ...FILES,
    '_people/@luli.md',
], ALIASES);

function resolve(markdown: string, sourcePath = 'periodic/day/2026-10-07.md') {
    const [link] = extractLinks(markdown);

    if (link === undefined) {
        throw new Error(`No link in ${markdown}`);
    }

    return resolveLink(index, sourcePath, link);
}

describe('resolveLink', () => {
    it('resolves a unique note name anywhere in the vault, case-insensitively', () => {
        const absolutePath = resolve('[[madrid]]');

        expect(absolutePath).toEqual({
            status: 'resolved',
            path: 'places/cities/Madrid.md',
        });
    });

    it('reports a name that several notes share instead of picking one', () => {
        const absolutePath = resolve('[[Ideas]]');

        expect(absolutePath).toEqual({
            status: 'ambiguous',
            candidates: [
                'archive/Ideas.md',
                'notes/Ideas.md',
            ],
        });
    });

    it('resolves a path from the vault root exactly', () => {
        const absolutePath = resolve('[[notes/Ideas]]');

        expect(absolutePath).toEqual({
            status: 'resolved',
            path: 'notes/Ideas.md',
        });
    });

    it('resolves a partial path by its ending, and reports it when that is ambiguous', () => {
        const absolutePath2 = resolve('[[DataDog/Flex]]');

        expect(absolutePath2).toEqual({
            status: 'resolved',
            path: 'work/DataDog/Flex.md',
        });
        const absolutePath = resolve('[[Flex]]');

        expect(absolutePath).toMatchObject({ status: 'ambiguous' });
        const absolutePath3 = resolve('[[common/Log]]');

        expect(absolutePath3).toEqual({
            status: 'ambiguous',
            candidates: [
                'home/common/Log.md',
                'work/common/Log.md',
            ],
        });
    });

    it.each([
        '[[Nowhere/Flex]]',
        '[[Dog/Flex]]',
        '[[DataDog/]]',
    ])('does not resolve the partial path %s, which is not the ending of a path', (markdown) => {
        const absolutePath = resolve(markdown);

        expect(absolutePath).toEqual({ status: 'unresolved' });
    });

    it('resolves attachments by their full file name', () => {
        const absolutePath = resolve('![[photo.png]]');

        expect(absolutePath).toEqual({
            status: 'resolved',
            path: '_Resources/photo.png',
        });
    });

    it('resolves Markdown links relative to the note first', () => {
        const absolutePath = resolve('[a](../../Apache.md)');

        expect(absolutePath).toEqual({
            status: 'resolved',
            path: 'Apache.md',
        });
        const absolutePath2 = resolve('[a](Madrid.md)', 'places/cities/Other.md');

        expect(absolutePath2).toEqual({
            status: 'resolved',
            path: 'places/cities/Madrid.md',
        });
    });

    it('never resolves a relative path that climbs out of the vault', () => {
        const absolutePath = resolve('[a](../../../Apache.md)');

        expect(absolutePath).toEqual({ status: 'unresolved' });
    });

    it('resolves a link with only a heading or block to the note itself', () => {
        const absolutePath = resolve('[[#^abc]]', 'Apache.md');

        expect(absolutePath).toEqual({
            status: 'resolved',
            path: 'Apache.md',
        });
    });

    it('reports a frontmatter alias match separately, because Obsidian does not resolve it', () => {
        const absolutePath = resolve('[[Юля]]');

        expect(absolutePath).toEqual({
            status: 'alias',
            candidates: ['_people/@luli.md'],
        });
    });

    it('reports a missing target as unresolved', () => {
        const absolutePath = resolve('[[Nowhere]]');

        expect(absolutePath).toEqual({ status: 'unresolved' });
    });

    it('does not try to resolve external links', () => {
        const absolutePath = resolve('[x](mailto:a@b.c)');

        expect(absolutePath).toEqual({
            status: 'external',
            url: 'mailto:a@b.c',
        });
    });
});
