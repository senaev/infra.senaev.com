import {
    describe, expect, it,
} from 'vitest';

import { type MediaWorkspace, parseMediaWorkspaces } from './parseMediaWorkspaces';

const FIRST: MediaWorkspace = {
    name: 'first',
    telegramChatId: '-1',
    domain: 'first.test',
    qbittorrentMtlsName: 'first-qbittorrent.test',
    mediaServerHelperUrl: 'https://first-helper.test',
};
const SECOND: MediaWorkspace = {
    name: 'second',
    telegramChatId: '-2',
    domain: 'second.test',
    qbittorrentMtlsName: 'second-qbittorrent.test',
    mediaServerHelperUrl: 'https://second-helper.test',
};

function parse(value: unknown): readonly MediaWorkspace[] {
    const text = JSON.stringify(value);

    return parseMediaWorkspaces(text);
}

describe('parseMediaWorkspaces', () => {
    it('returns every workspace', () => {
        const workspaces = [
            FIRST,
            SECOND,
        ];
        const parsed = parse(workspaces);

        expect(parsed).toEqual(workspaces);
    });

    it.each([
        { value: FIRST },
        { value: [null] },
        {
            value: [
                {
                    ...FIRST,
                    domain: '',
                },
            ],
        },
        {
            value: [
                {
                    ...FIRST,
                    telegramChatId: -1,
                },
            ],
        },
    ])('refuses $value', ({ value }) => {
        expect(() => parse(value)).toThrow('must be a JSON array of media workspaces');
    });

    it.each([
        'name',
        'telegramChatId',
        'qbittorrentMtlsName',
        'mediaServerHelperUrl',
    ] as const)('refuses two workspaces with the same %s', (field) => {
        const duplicate = {
            ...SECOND,
            [field]: FIRST[field],
        };

        expect(() => parse([
            FIRST,
            duplicate,
        ])).toThrow(`two workspaces with the same ${field}`);
    });
});
