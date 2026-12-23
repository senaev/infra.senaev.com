import {
    readFile, readdir, symlink, truncate, writeFile,
} from 'node:fs/promises';

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';

import { createTestVault, type TestVault } from '../createTestVault.test-util';
import { hashBytes } from '../access/vaultFiles';

import { uploadTool, validateDownloadUrl } from './uploadTool';
import { deleteTool } from './deleteTool';
import { readTool } from './readTool';
import { listTool } from './listTool';
import { patchTool } from './patchTool';
import { moveTool } from './moveTool';

let vault: TestVault;
const file = {
    download_url: 'https://files.oaiusercontent.com/test?secret=hidden',
    file_id: 'file_test',
};

afterEach(async () => {
    vi.unstubAllGlobals();
    await vault?.remove();
});

describe('file upload', () => {
    it('saves the original binary bytes in nested folders and refuses overwrite', async () => {
        vault = await createTestVault({});
        const bytes = Buffer.from([
            0,
            255,
            1,
            128,
        ]);
        const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(bytes)));

        vi.stubGlobal('fetch', fetchMock);
        const result = await uploadTool(vault.config, {
            path: 'finances/payslips/a.pdf',
            file,
        });

        expect(result).toEqual({
            path: 'finances/payslips/a.pdf',
            size: 4,
            hash: hashBytes(bytes),
        });
        const filePath = vault.path(result.path);
        const fileContents = await readFile(filePath);

        expect(fileContents).toEqual(bytes);
        const uploadResult = uploadTool(vault.config, {
            path: result.path,
            file,
        });

        await expect(uploadResult).rejects.toMatchObject({ code: 'already_exists' });
        const payslipsPath = vault.path('finances/payslips');
        const entries = await readdir(payslipsPath);

        expect(entries).toEqual(['a.pdf']);
    });

    it.each([
        'http://files.oaiusercontent.com/a',
        'https://files.oaiusercontent.com.evil.test/a',
        'https://sdmntpr-attacker.s3.amazonaws.com/a',
        'https://oaisdmntprattacker.blob.core.windows.net/a',
        'https://oaisdsorprattacker.blob.core.windows.net/a',
        'https://sdmntpr-attacker.s3.us-east-1.amazonaws.com/a',
        'https://localhost/a',
        'https://127.0.0.1/a',
        'https://files.oaiusercontent.com:444/a',
        'https://user:password@files.oaiusercontent.com/a',
    ])('rejects untrusted URL %s', (url) => {
        expect(() => validateDownloadUrl(url)).toThrow();
    });

    it('rejects forbidden paths before fetching', async () => {
        vault = await createTestVault({});
        const fetchMock = vi.fn();

        vi.stubGlobal('fetch', fetchMock);
        for (const path of [
            '../escape.pdf',
            '.obsidian/a.pdf',
            'plugins/a.csv',
        ]) {
            const uploadResult = uploadTool(vault.config, {
                path,
                file,
            });

            await expect(uploadResult).rejects.toMatchObject({ code: 'forbidden_path' });
        }

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does not write through a symbolic link', async () => {
        vault = await createTestVault({});
        const aliasPath = vault.path('alias');

        await symlink(vault.config.root, aliasPath);
        const fetchMock = vi.fn().mockResolvedValue(new Response('x'));

        vi.stubGlobal('fetch', fetchMock);
        const uploadResult = uploadTool(vault.config, {
            path: 'alias/a.csv',
            file,
        });

        await expect(uploadResult).rejects.toMatchObject({ code: 'forbidden_path' });
        const entries = await readdir(vault.config.root);

        expect(entries).toEqual(['alias']);
    });

    it.each([
        'http://localhost/admin',
        'https://sdmntpr-attacker.s3.amazonaws.com/a',
        'https://oaisdmntprattacker.blob.core.windows.net/a',
    ])('rejects redirect to %s and leaves no file', async (location) => {
        vault = await createTestVault({});
        const fetchMock = vi.fn().mockResolvedValue(new Response(null, {
            status: 302,
            headers: { location },
        }));

        vi.stubGlobal('fetch', fetchMock);
        const uploadResult = uploadTool(vault.config, {
            path: 'a.pdf',
            file,
        });

        await expect(uploadResult).rejects.toThrow();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const entries = await readdir(vault.config.root);

        expect(entries).toEqual([]);
    });

    it('rejects excessive lengths, including streams without Content-Length', async () => {
        vault = await createTestVault({});
        const mockResolvedValueResult = vi.fn().mockResolvedValue(new Response('x', { headers: { 'content-length': String(MAX_FILE_BYTES + 1) } }));

        vi.stubGlobal('fetch', mockResolvedValueResult);
        const uploadResult = uploadTool(vault.config, {
            path: 'a.pdf',
            file,
        });

        await expect(uploadResult).rejects.toMatchObject({ code: 'file_too_large' });
        const chunk = new Uint8Array(1024 * 1024);

        const mockImplementationResult = vi.fn().mockImplementation(() => Promise.resolve(new Response(new ReadableStream({
            start(controller) {
                for (let i = 0; i < 26; i += 1) {
                    controller.enqueue(chunk);
                }

                controller.close();
            },
        }))));

        vi.stubGlobal('fetch', mockImplementationResult);
        const uploadResult2 = uploadTool(vault.config, {
            path: 'a.pdf',
            file,
        });

        await expect(uploadResult2).rejects.toMatchObject({ code: 'file_too_large' });
        const entries = await readdir(vault.config.root);

        expect(entries).toEqual([]);
    });

    it('sanitizes failed/expired download URLs and leaves no file', async () => {
        vault = await createTestVault({});
        const mockRejectedValueResult = vi.fn().mockRejectedValue(new Error(file.download_url));

        vi.stubGlobal('fetch', mockRejectedValueResult);
        const uploadResult2 = uploadTool(vault.config, {
            path: 'a.pdf',
            file,
        });

        await expect(uploadResult2).rejects.toMatchObject({
            code: 'download_failed',
            message: expect.not.stringContaining('secret='),
        });
        const mockResolvedValueResult = vi.fn().mockResolvedValue(new Response('expired', { status: 403 }));

        vi.stubGlobal('fetch', mockResolvedValueResult);
        const uploadResult = uploadTool(vault.config, {
            path: 'a.pdf',
            file,
        });

        await expect(uploadResult).rejects.toMatchObject({ code: 'download_failed' });
        const entries = await readdir(vault.config.root);

        expect(entries).toEqual([]);
    });

    it('cancels a download without publishing a partial file', async () => {
        vault = await createTestVault({});
        const abort = new AbortController();

        const mockImplementationResult = vi.fn().mockImplementation(() => {
            abort.abort();

            return Promise.resolve(new Response('partial'));
        });

        vi.stubGlobal('fetch', mockImplementationResult);
        const commandExecution = createCommandExecution({ signal: abort.signal });
        const uploadResult = uploadTool(vault.config, {
            path: 'a.pdf',
            file,
        }, commandExecution);

        await expect(uploadResult).rejects.toThrow();
        const entries = await readdir(vault.config.root);

        expect(entries).toEqual([]);
    });
});

describe('file lifecycle', () => {
    it('classifies text by case-insensitive extension and preserves control characters', async () => {
        const text = '\u001b[31mred\u001b[0m\u0007';

        vault = await createTestVault({
            'a.TXT': text,
            'a.MD': text,
            'a.CSV': text,
            'a.unknown': 'plain ASCII text',
            'no-extension': 'plain ASCII text',
            // A NUL byte makes a file binary whatever its extension, as in code-tools.
            'nul.md': 'text\u0000',
        });
        for (const path of [
            'a.TXT',
            'a.MD',
            'a.CSV',
        ]) {
            const result = await readTool(vault.config, { paths: [path] });

            expect(result.notes[0]).toMatchObject({
                binary: false,
                content: text,
            });
        }

        for (const path of [
            'a.unknown',
            'no-extension',
            'nul.md',
        ]) {
            const result = await readTool(vault.config, { paths: [path] });

            expect(result.notes[0]).toMatchObject({
                binary: true,
                content: '',
            });
        }

        const before = (await readTool(vault.config, { paths: ['a.CSV'] })).notes[0];

        await patchTool(vault.config, {
            path: 'a.CSV',
            expectedHash: before?.hash,
            operations: [
                {
                    type: 'append',
                    text: '\u001b[0m',
                },
            ],
        });
        const aPath = vault.path('a.CSV');
        const aContents = await readFile(aPath, 'utf8');

        expect(aContents).toBe(`${text}\u001b[0m`);
    });

    it('reports invalid UTF-8 in an allowlisted file as an encoding error', async () => {
        vault = await createTestVault({ 'bad.txt': '' });
        const badPath = vault.path('bad.txt');
        const buffer = Buffer.from([255]);

        await writeFile(badPath, buffer);
        const readResult = readTool(vault.config, { paths: ['bad.txt'] });

        await expect(readResult)
            .rejects.toMatchObject({ code: 'invalid_text_encoding' });
    });

    it('reads and edits CSV preserving BOM, CRLF and exact append semantics', async () => {
        const text = '\uFEFFname,value\r\n"one,two",1\r\n';

        vault = await createTestVault({ 'a.csv': text });
        const before = await readTool(vault.config, { paths: ['a.csv'] });
        const originalBytes = Buffer.from(text);

        expect(before.notes[0]).toMatchObject({
            content: text,
            hash: hashBytes(originalBytes),
            frontmatter: null,
        });
        await patchTool(vault.config, {
            path: 'a.csv',
            expectedHash: before.notes[0]?.hash,
            operations: [
                {
                    type: 'replace',
                    find: '"one,two",1',
                    replace: '"one,two",2',
                },
                {
                    type: 'append',
                    text: 'three,3',
                },
            ],
        });
        const aPath = vault.path('a.csv');
        const aContents = await readFile(aPath, 'utf8');

        expect(aContents).toBe('\uFEFFname,value\r\n"one,two",2\r\nthree,3');
        const patchResult = patchTool(vault.config, {
            path: 'a.csv',
            expectedHash: before.notes[0]?.hash,
            operations: [
                {
                    type: 'append',
                    text: 'stale',
                },
            ],
        });

        await expect(patchResult).rejects.toMatchObject({ code: 'conflict' });
    });

    it('lists attachments with hashes, returns binary metadata and rejects binary/Markdown-specific edits', async () => {
        vault = await createTestVault({
            'a.pdf': '%PDF ascii binary',
            'a.csv': 'a,b',
        });
        const entries = await listTool(vault.config, { includeAttachments: true });

        const buffer2 = Buffer.from('%PDF ascii binary');
        const expectedItems = expect.arrayContaining([
            expect.objectContaining({
                path: 'a.pdf',
                hash: hashBytes(buffer2),
            }),
        ]);

        expect(entries.entries).toEqual(expectedItems);
        expect((await listTool(vault.config, {})).entries).toEqual([]);
        const result = await readTool(vault.config, { paths: ['a.pdf'] });

        expect(result.notes[0]).toMatchObject({
            binary: true,
            content: '',
            size: 17,
        });
        const patchResult2 = patchTool(vault.config, {
            path: 'a.pdf',
            expectedHash: result.notes[0]?.hash,
            operations: [
                {
                    type: 'append',
                    text: 'x',
                },
            ],
        });

        await expect(patchResult2).rejects.toMatchObject({ code: 'binary_file' });
        const csv = (await readTool(vault.config, { paths: ['a.csv'] })).notes[0];

        const patchResult3 = patchTool(vault.config, {
            path: 'a.csv',
            expectedHash: csv?.hash,
            operations: [
                {
                    type: 'setFrontmatter',
                    properties: { x: 1 },
                },
            ],
        });

        await expect(patchResult3).rejects.toMatchObject({ code: 'invalid_arguments' });
        const aPath = vault.path('a.csv');
        const buffer = Buffer.from([
            255,
            0,
        ]);

        await writeFile(aPath, buffer);
        const patchResult = patchTool(vault.config, {
            path: 'a.csv',
            expectedHash: csv?.hash,
            operations: [
                {
                    type: 'append',
                    text: 'x',
                },
            ],
        });

        await expect(patchResult).rejects.toMatchObject({ code: 'invalid_text_encoding' });
    });

    it('moves a binary attachment byte-for-byte and rewrites embeds and Markdown links', async () => {
        vault = await createTestVault({
            'a.pdf': '',
            'Note.md': '![[a.pdf]]\n[receipt](a.pdf)\n',
        });
        const data = Buffer.from([
            0,
            255,
            128,
        ]);

        const aPath = vault.path('a.pdf');

        await writeFile(aPath, data);
        const result = await moveTool(vault.config, {
            path: 'a.pdf',
            newPath: 'files/b.pdf',
        });

        expect(result.newPath).toBe('files/b.pdf');
        expect(result.rewrittenLinks).toBe(2);
        const bPath = vault.path('files/b.pdf');
        const bContents = await readFile(bPath);

        expect(bContents).toEqual(data);
        const notePath = vault.path('Note.md');
        const noteContents = await readFile(notePath, 'utf8');

        expect(noteContents).toContain('files/b.pdf');
        const aRead = readFile(aPath);

        await expect(aRead).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('trashes notes and attachments with hash protection and reports backlinks', async () => {
        vault = await createTestVault({
            'a.csv': 'x,y',
            'Note.md': '[[a.csv]]',
        });
        const deleteResult = deleteTool(vault.config, {
            path: 'a.csv',
            expectedHash: '0'.repeat(64),
        });

        await expect(deleteResult).rejects.toMatchObject({ code: 'conflict' });
        const buffer = Buffer.from('x,y');
        const result = await deleteTool(vault.config, {
            path: 'a.csv',
            expectedHash: hashBytes(buffer),
        });

        expect(result.backlinkCount).toBe(1);
        const filePath = vault.path(result.trashPath);
        const fileContents = await readFile(filePath, 'utf8');

        expect(fileContents).toBe('x,y');
        const notePath = vault.path('Note.md');
        const noteContents = await readFile(notePath, 'utf8');

        expect(noteContents).toBe('[[a.csv]]');
        const aPath = vault.path('a.csv');
        const aRead = readFile(aPath);

        await expect(aRead).rejects.toMatchObject({ code: 'ENOENT' });
        const deleteResult2 = deleteTool(vault.config, {
            path: result.trashPath,
            expectedHash: result.hash,
        });

        await expect(deleteResult2).rejects.toMatchObject({ code: 'forbidden_path' });
        const buffer2 = Buffer.from('[[a.csv]]');
        const note = await deleteTool(vault.config, {
            path: 'Note.md',
            expectedHash: hashBytes(buffer2),
        });

        const filePath2 = vault.path(note.trashPath);
        const fileContents2 = await readFile(filePath2, 'utf8');

        expect(fileContents2).toBe('[[a.csv]]');
    });

    it('reports every link to a deleted note, however it is written, and not its links to itself', async () => {
        const content = 'See [[My note]]\n';

        vault = await createTestVault({
            'notes/My note.md': content,
            'Encoded.md': 'text\n[a](notes/My%20note.md)',
            'Path.md': '[[notes/my NOTE|shown]]',
            'Unrelated.md': 'My note is not linked here, and [[Encoded]] is another note',
        });
        const buffer = Buffer.from(content);
        const result = await deleteTool(vault.config, {
            path: 'notes/My note.md',
            expectedHash: hashBytes(buffer),
        });

        expect(result.backlinkCount).toBe(2);
        expect(result.backlinks).toEqual([
            {
                path: 'Encoded.md',
                line: 2,
            },
            {
                path: 'Path.md',
                line: 1,
            },
        ]);
    });
});

describe('text size boundaries', () => {
    it('paginates and moves Markdown over 5 MiB while refusing edits and oversized CSV reads', async () => {
        const text = 'x'.repeat(5 * 1024 * 1024 + 1);

        vault = await createTestVault({
            'large.md': text,
            'large.csv': text,
        });
        const first = (await readTool(vault.config, { paths: ['large.md'] })).notes[0];

        const buffer = Buffer.from(text);

        expect(first).toMatchObject({
            binary: false,
            totalChars: text.length,
            truncated: true,
            hash: hashBytes(buffer),
        });
        expect(first?.content.length).toBeGreaterThan(0);
        const last = (await readTool(vault.config, {
            paths: ['large.md'],
            startChar: text.length - 3,
        })).notes[0];

        expect(last).toMatchObject({
            content: 'xxx',
            truncated: false,
        });
        const readResult = readTool(vault.config, { paths: ['large.csv'] });

        await expect(readResult)
            .rejects.toMatchObject({ code: 'file_too_large' });
        const patchResult = patchTool(vault.config, {
            path: 'large.md',
            expectedHash: first?.hash,
            operations: [
                {
                    type: 'append',
                    text: 'extra',
                },
            ],
        });

        await expect(patchResult).rejects.toMatchObject({ code: 'file_too_large' });
        await moveTool(vault.config, {
            path: 'large.md',
            newPath: 'renamed.md',
        });
        const renamedPath = vault.path('renamed.md');
        const renamedContents = await readFile(renamedPath, 'utf8');

        expect(renamedContents).toBe(text);
        const largePath = vault.path('large.md');
        const largeRead = readFile(largePath);

        await expect(largeRead).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('refuses Markdown read and move over 25 MiB without modifying the source', async () => {
        vault = await createTestVault({ 'huge.md': '' });
        const hugePath = vault.path('huge.md');

        await truncate(hugePath, MAX_FILE_BYTES + 1);
        const readResult = readTool(vault.config, { paths: ['huge.md'] });

        await expect(readResult)
            .rejects.toMatchObject({ code: 'file_too_large' });
        const moveResult = moveTool(vault.config, {
            path: 'huge.md',
            newPath: 'renamed.md',
        });

        await expect(moveResult)
            .rejects.toMatchObject({ code: 'file_too_large' });
        const entries = (await readdir(vault.config.root));

        expect(entries).toEqual(['huge.md']);
    });

    it('refuses a Markdown edit that would exceed the readable text limit', async () => {
        const original = 'x'.repeat(5 * 1024 * 1024);

        vault = await createTestVault({ 'large.md': original });
        const buffer = Buffer.from(original);
        const patchResult = patchTool(vault.config, {
            path: 'large.md',
            expectedHash: hashBytes(buffer),
            operations: [
                {
                    type: 'append',
                    text: 'extra',
                },
            ],
        });

        await expect(patchResult).rejects.toMatchObject({ code: 'file_too_large' });
        const largePath = vault.path('large.md');
        const largeContents = await readFile(largePath, 'utf8');

        expect(largeContents).toBe(original);
    });
});
