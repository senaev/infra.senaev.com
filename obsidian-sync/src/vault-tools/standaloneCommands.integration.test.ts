import { readFile, readdir } from 'node:fs/promises';

import { createCommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';

import { createTestVault, type TestVault } from './createTestVault';
import { createCommand } from './tools/createCommand';
import { diaryAppendCommand } from './tools/diaryAppendCommand';
import { linksCommand } from './tools/linksCommand';
import { listCommand } from './tools/listCommand';
import { moveCommand } from './tools/moveCommand';
import { patchCommand } from './tools/patchCommand';
import { readCommand } from './tools/readCommand';
import { searchCommand } from './tools/searchCommand';

let vault: TestVault;
const scope = {
    folder: '',
    matchesGlob: null,
    diaryFrom: undefined,
    diaryTo: undefined,
};
const readInput = {
    paths: ['Source.md'],
    diaryFrom: undefined,
    diaryTo: undefined,
    section: undefined,
    startChar: 0,
    lineNumbers: false,
};
const searchInput = {
    scope,
    queries: ['original'],
    wholeWord: false,
    requireAll: false,
    contextLines: 0,
    maxMatchesPerFile: 10,
    sort: 'path' as const,
    offset: 0,
    limit: 10,
};

afterEach(async () => {
    await vault?.remove();
});

describe('standalone typed Obsidian commands', { timeout: 30000 }, () => {
    it('runs all eight commands with explicit capabilities without a manager', async () => {
        const original = '---\ntitle: Source\n---\n# Heading\noriginal\n';

        vault = await createTestVault({
            'Source.md': original,
            'Backlink.md': '[[Source]]',
            'periodic/day/2026-11-18.md': '⬆️ Daily Note ⬆️\n',
        });
        const ownChanges: string[] = [];

        const execution = createCommandExecution({
            changedPath: (path) => {
                return ownChanges.push(path);
            },
        });
        const run = async () => {
            const listed = await listCommand(vault.config, {
                scope,
                recursive: true,
                offset: 0,
                limit: 1,
            }, execution);

            expect(listed.total).toBe(3);
            expect(listed.nextOffset).toBe(1);
            const read = await readCommand(vault.config, {
                ...readInput,
                section: 'Heading',
                startChar: 2,
            }, execution);

            const originalHash = hashContent(original);

            expect(read.notes[0]?.hash).toBe(originalHash);
            expect(read.notes[0]?.startChar).toBe(2);
            expect(read.notes[0]?.content).toContain('original');
            const search = await searchCommand(vault.config, searchInput, execution);

            expect(search.matchedFiles).toBe(1);
            expect(search.files[0]?.path).toBe('Source.md');
            const links = await linksCommand(vault.config, {
                path: 'Source.md',
                direction: 'both',
                offset: 0,
                limit: 10,
            }, execution);

            expect(links.backlinks?.totalLinks).toBe(1);
            const content = '# Heading\nold\n\n# Other\nother\n[[Source]]\n';

            await createCommand(vault.config, {
                path: 'Created',
                content,
                frontmatter: undefined,
            }, execution);
            const command = createCommand(vault.config, {
                path: 'Created',
                content: 'overwrite',
                frontmatter: undefined,
            }, execution);

            await expect(command).rejects.toMatchObject({ code: 'already_exists' });
            await patchCommand(vault.config, {
                path: 'Created.md',
                expectedHash: hashContent(content),
                operations: [
                    {
                        type: 'replace',
                        find: 'old',
                        replace: 'new',
                    },
                    {
                        type: 'append',
                        text: 'more',
                        section: 'Heading',
                    },
                    {
                        type: 'replaceSection',
                        section: 'Other',
                        content: 'changed\n[[Source]]',
                    },
                    {
                        type: 'setFrontmatter',
                        properties: { title: 'Created' },
                    },
                ],
            }, execution);
            const createdPath = vault.path('Created.md');
            const updated = await readFile(createdPath, 'utf8');

            expect(updated).toContain('title: Created');
            expect(updated).toContain('new\nmore');
            const patchCommandResult = patchCommand(vault.config, {
                path: 'Created.md',
                expectedHash: hashContent(content),
                operations: [
                    {
                        type: 'append',
                        text: 'bad',
                        section: undefined,
                    },
                ],
            }, execution);

            await expect(patchCommandResult).rejects.toMatchObject({ code: 'conflict' });
            const patchCommandResult2 = patchCommand(vault.config, {
                path: 'Created.md',
                expectedHash: hashContent(updated),
                operations: [
                    {
                        type: 'replace',
                        find: 'new',
                        replace: 'unpublished',
                    },
                    {
                        type: 'replace',
                        find: 'missing text',
                        replace: 'bad',
                    },
                ],
            }, execution);

            await expect(patchCommandResult2).rejects.toMatchObject({ code: 'not_found' });
            const createdContents = await readFile(createdPath, 'utf8');

            expect(createdContents).toBe(updated);
            const moved = await moveCommand(vault.config, {
                path: 'Source.md',
                newPath: 'Moved',
            }, execution);

            expect(moved.rewrittenLinks).toBe(2);
            const backlinkPath = vault.path('Backlink.md');
            const backlinkContents = await readFile(backlinkPath, 'utf8');

            expect(backlinkContents).toBe('[[Moved]]');
            const movedPath = vault.path('Moved.md');
            const movedContents = await readFile(movedPath, 'utf8');

            expect(movedContents).toBe(original);
            const sourcePath = vault.path('Source.md');
            const sourceRead = readFile(sourcePath);

            await expect(sourceRead).rejects.toMatchObject({ code: 'ENOENT' });
            await diaryAppendCommand(vault.config, {
                records: [
                    {
                        date: '2026-11-18',
                        text: 'standalone diary record',
                    },
                ],
            }, execution);
            const filePath = vault.path('periodic/day/2026-11-18.md');
            const fileContents = await readFile(filePath, 'utf8');

            expect(fileContents).toContain('standalone diary record');
            expect(ownChanges).toEqual([
                'Created.md',
                'Created.md',
                'Moved.md',
                'Backlink.md',
                'Created.md',
                'Source.md',
                'periodic/day/2026-11-18.md',
            ]);
        };

        await run();
    });

    it('rejects every pre-aborted command without touching files or reporting changes', async () => {
        vault = await createTestVault({ 'Source.md': 'original' });
        const controller = new AbortController();
        const reason = Object.assign(new Error('cancelled'), { code: 'ENOENT' });

        controller.abort(reason);
        const changedPath = vi.fn();
        const execution = createCommandExecution({
            signal: controller.signal,
            changedPath,
        });
        const commands = [
            () => {
                return listCommand(vault.config, {
                    scope,
                    recursive: true,
                    offset: 0,
                    limit: 10,
                }, execution);
            },
            () => {
                return readCommand(vault.config, readInput, execution);
            },
            () => {
                return searchCommand(vault.config, searchInput, execution);
            },
            () => {
                return linksCommand(vault.config, {
                    path: 'Source.md',
                    direction: 'both',
                    offset: 0,
                    limit: 10,
                }, execution);
            },
            () => {
                return createCommand(vault.config, {
                    path: 'new/note',
                    content: 'bad',
                    frontmatter: undefined,
                }, execution);
            },
            () => {
                return patchCommand(vault.config, {
                    path: 'Source.md',
                    expectedHash: hashContent('original'),
                    operations: [
                        {
                            type: 'replace',
                            find: 'original',
                            replace: 'bad',
                        },
                    ],
                }, execution);
            },
            () => {
                return moveCommand(vault.config, {
                    path: 'Source.md',
                    newPath: 'new/moved',
                }, execution);
            },
            () => {
                return diaryAppendCommand(vault.config, {
                    records: [
                        {
                            date: '2026-11-18',
                            text: 'bad',
                        },
                    ],
                }, execution);
            },
        ];

        for (const run of commands) {
            const runResult = run();

            await expect(runResult).rejects.toBe(reason);
        }

        expect(changedPath).not.toHaveBeenCalled();
        const entries = await readdir(vault.config.root);

        expect(entries).toEqual(['Source.md']);
        const sourcePath = vault.path('Source.md');
        const sourceContents = await readFile(sourcePath, 'utf8');

        expect(sourceContents).toBe('original');
    });

    it('uses explicit cancellation after publication and releases the move reservation', async () => {
        vault = await createTestVault({
            'Source.md': 'original',
            'Backlink.md': '[[Source]]',
        });
        const controller = new AbortController();
        const reason = new Error('cancelled after publication');
        const changes: string[] = [];
        const execution = createCommandExecution({
            signal: controller.signal,
            changedPath: (path) => {
                changes.push(path);
                if (path === 'Target.md') {
                    controller.abort(reason);
                }
            },
        });

        const moveCommandResult = moveCommand(vault.config, {
            path: 'Source.md',
            newPath: 'Target',
        }, execution);

        await expect(moveCommandResult).rejects.toBe(reason);
        expect(changes).toEqual(['Target.md']);
        const targetPath = vault.path('Target.md');
        const targetContents = await readFile(targetPath, 'utf8');

        expect(targetContents).toBe('original');
        const sourcePath = vault.path('Source.md');
        const sourceContents = await readFile(sourcePath, 'utf8');

        expect(sourceContents).toBe('original');
        const backlinkPath2 = vault.path('Backlink.md');
        const backlinkContents2 = await readFile(backlinkPath2, 'utf8');

        expect(backlinkContents2).toBe('[[Source]]');
        const commandExecution = createCommandExecution();

        await moveCommand(vault.config, {
            path: 'Source.md',
            newPath: 'Other',
        }, commandExecution);
        const backlinkContents = await readFile(backlinkPath2, 'utf8');

        expect(backlinkContents).toBe('[[Other]]');
    });

    it('retains path and exclusion guards for direct typed calls', async () => {
        vault = await createTestVault({
            'Source.md': 'original',
            '.hidden/Secret.md': 'secret',
        });
        const execution = createCommandExecution();

        const listCommandResult = listCommand(vault.config, {
            scope: {
                ...scope,
                folder: '../outside',
            },
            recursive: true,
            offset: 0,
            limit: 10,
        }, execution);

        await expect(listCommandResult).rejects.toMatchObject({ code: 'forbidden_path' });
        const command = createCommand(vault.config, {
            path: '../outside',
            content: 'bad',
            frontmatter: undefined,
        }, execution);

        await expect(command).rejects.toMatchObject({ code: 'forbidden_path' });
        const readCommandResult = readCommand(vault.config, {
            ...readInput,
            paths: ['.hidden/Secret.md'],
        }, execution);

        await expect(readCommandResult).rejects.toMatchObject({ code: 'forbidden_path' });
    });
});
