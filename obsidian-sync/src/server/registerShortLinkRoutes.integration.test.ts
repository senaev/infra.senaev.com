import {
    mkdir, readFile, rm, writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
    afterAll, afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withExclusiveFileWrite } from 'senaev-utils/src/files/withExclusiveFileWrite';
import Fastify, { type FastifyInstance } from 'fastify';

import { SHORT_LINKS_FILE_PATH } from '../vaultPaths';
import { logger } from '../logger';

import { registerShortLinkRoutes } from './registerShortLinkRoutes';

vi.mock('../vaultPaths', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const vault = fs.mkdtempSync(`${os.tmpdir()}/short-links-test-`);

    return {
        SHORT_LINKS_FILE_PATH: `${vault}/short_links/short_links.csv`,
    };
});

const dirnameResult = dirname(SHORT_LINKS_FILE_PATH);
const paths = {
    vault: dirname(dirnameResult),
    csv: SHORT_LINKS_FILE_PATH,
};

let server: FastifyInstance;

beforeEach(async () => {
    const shortLinksPath = join(paths.vault, 'short_links');

    await mkdir(shortLinksPath, { recursive: true });
    server = Fastify({
        loggerInstance: logger,
    });
    registerShortLinkRoutes(server);
    await server.ready();
});

afterEach(async () => {
    await server.close();
    const shortLinksPath = join(paths.vault, 'short_links');

    await rm(shortLinksPath, {
        recursive: true,
        force: true,
    });
});

afterAll(async () => {
    await rm(paths.vault, {
        recursive: true,
        force: true,
    });
});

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
    it('creates the table with the first link, and appends the next ones', async () => {
        const first = await create('https://example.com/a');
        const second = await create('https://example.com/?b=1,2');
        const firstId = first.json<{ id: string }>().id;
        const secondId = second.json<{ id: string }>().id;

        expect(first.statusCode).toBe(201);
        const absolutePath = await resolve(firstId);

        expect(absolutePath).toBe('https://example.com/a');
        const absolutePath2 = await resolve(secondId);

        expect(absolutePath2).toBe('https://example.com/?b=1,2');
        const fileContents = await readFile(paths.csv, 'utf8');

        expect(fileContents).toBe(`id,url\n${firstId},https://example.com/a\n${secondId},"https://example.com/?b=1,2"\n`);
    });

    it('reads a table changed by hand, and keeps its extra columns on append', async () => {
        await writeFile(paths.csv, 'id,url,comment\na1,https://example.com/a,first\nevil01,javascript:alert(1),\n');

        const absolutePath2 = await resolve('a1');

        expect(absolutePath2).toBe('https://example.com/a');
        const absolutePath = await resolve('evil01');

        expect(absolutePath).toBe(404);

        const { id } = (await create('https://example.com/b')).json<{ id: string }>();

        const fileContents = await readFile(paths.csv, 'utf8');

        expect(fileContents).toBe(`id,url,comment\na1,https://example.com/a,first\nevil01,javascript:alert(1),\n${id},https://example.com/b,\n`);
    });

    it('answers 409 while another tool edits the table', async () => {
        let release!: () => void;
        const commandExecution = createCommandExecution();
        const editing = withExclusiveFileWrite({
            path: paths.csv,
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
