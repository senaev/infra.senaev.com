import {
    mkdir, readFile, utimes, writeFile,
} from 'node:fs/promises';
import { dirname } from 'node:path';

import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import { MILLISECONDS_IN_SECOND } from 'senaev-utils/src/types/Time/const';
import Fastify, { type FastifyInstance } from 'fastify';

import { SHORT_LINKS_FILE_PATH } from '../vaultPaths';
import { logger } from '../logger';
import {
    addShortLink, createShortLinksDatabase, readShortLinks,
} from '../short-links/shortLinksDatabase';
import { createShortLinksStore } from '../short-links/shortLinksStore';
import { createTestVault, type TestVault } from '../vault-tools/createTestVault.test-util';

import { registerShortLinkRoutes } from './registerShortLinkRoutes';

let vault: TestVault;
let databasePath: string;
let server: FastifyInstance;

beforeEach(async () => {
    vi.useFakeTimers({
        toFake: [
            'performance',
            'setTimeout',
            'clearTimeout',
        ],
    });
    // The fake clock starts at 0, which lru-cache takes for "no start time".
    vi.advanceTimersByTime(1);
    vault = await createTestVault({});
    databasePath = vault.path(SHORT_LINKS_FILE_PATH);
    server = Fastify({
        loggerInstance: logger,
    });
    const shortLinks = createShortLinksStore(vault.config.files);

    registerShortLinkRoutes(server, shortLinks);
    await server.ready();
});

afterEach(async () => {
    vi.useRealTimers();
    await server.close();
    await vault.remove();
});

/** Writes the database as another program, with only this link. */
async function writeDatabase(link: { id: string; url: string }) {
    const empty = createShortLinksDatabase();
    const image = addShortLink(empty, link);
    const folder = dirname(databasePath);

    await mkdir(folder, { recursive: true });
    await writeFile(databasePath, image);
}

async function resolve(id: string) {
    const response = await server.inject({
        method: 'GET',
        url: `/short_links/${id}`,
    });

    return response.statusCode === 200 ? response.json<{ url: string }>().url : response.statusCode;
}

async function create(link: string) {
    return await server.inject({
        method: 'POST',
        url: '/short_links',
        payload: { link },
    });
}

describe('short link routes', () => {
    it('creates the database with the first link, and adds the next ones', async () => {
        const first = await create('https://example.com/a');
        const second = await create('https://example.com/?b=1,2');
        const firstId = first.json<{ id: string }>().id;
        const secondId = second.json<{ id: string }>().id;

        expect(first.statusCode).toBe(201);
        const absolutePath = await resolve(firstId);

        expect(absolutePath).toBe('https://example.com/a');
        const absolutePath2 = await resolve(secondId);

        expect(absolutePath2).toBe('https://example.com/?b=1,2');
        const image = await readFile(databasePath);
        const links = readShortLinks(image);

        expect(links.size).toBe(2);
    });

    it('keeps both links of two requests at the same time', async () => {
        const responses = await Promise.all([
            create('https://example.com/a'),
            create('https://example.com/b'),
        ]);
        const statuses = responses.map(({ statusCode }) => statusCode);
        const image = await readFile(databasePath);
        const links = readShortLinks(image);

        expect(statuses).toEqual([
            201,
            201,
        ]);
        expect(links.size).toBe(2);
    });

    it('reads a database changed by another tool, and keeps its links', async () => {
        await writeDatabase({
            id: 'a1',
            url: 'https://example.com/a',
        });
        const { id } = (await create('https://example.com/b')).json<{ id: string }>();
        const existingUrl = await resolve('a1');
        const createdUrl = await resolve(id);
        const unknownUrl = await resolve('nosuch');

        expect(existingUrl).toBe('https://example.com/a');
        expect(createdUrl).toBe('https://example.com/b');
        expect(unknownUrl).toBe(404);
    });

    it('resolves a link again after another tool changed the database', async () => {
        await writeDatabase({
            id: 'a1',
            url: 'https://example.com/old',
        });
        const oldUrl = await resolve('a1');

        await writeDatabase({
            id: 'a1',
            url: 'https://example.com/new',
        });
        const later = new Date('2099-01-01T00:00:00Z');

        await utimes(databasePath, later, later);
        // The vault store keeps the old contents in memory for one second.
        vi.advanceTimersByTime(2 * MILLISECONDS_IN_SECOND);
        const newUrl = await resolve('a1');

        expect(oldUrl).toBe('https://example.com/old');
        expect(newUrl).toBe('https://example.com/new');
    });

    it('answers 409 while another tool edits the table', async () => {
        let release!: () => void;
        const commandExecution = createCommandExecution();
        const editing = withExclusiveFileWrite({
            path: databasePath,
            execution: commandExecution,
            run: () => new Promise<void>((done) => {
                release = done;
            }),
        });

        expect((await create('https://example.com/a')).statusCode).toBe(409);
        release();
        await editing;
    });

    it.each([
        'javascript:alert(1)',
        'data:text/html,x',
        'not a url',
    ])('refuses to create a short link to %s', async (link) => {
        const response = await create(link);

        expect(response.statusCode).toBe(400);
        const jsonResult = response.json();

        expect(jsonResult).toMatchObject({ message: 'Field "link" must be a valid http(s) URL' });
    });
});
