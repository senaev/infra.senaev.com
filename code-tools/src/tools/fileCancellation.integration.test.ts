import {
    readFile, readdir, writeFile,
} from 'node:fs/promises';

import { type CommandExecution } from 'senaev-utils/src/commands/CommandExecution';
import { withCommandExecution } from 'senaev-utils/src/commands/testing/withCommandExecution';
import { hashContent } from 'senaev-utils/src/files/contentHash';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

import { createTestRepositories, type TestRepositories } from './createTestRepositories';
import { patchTool } from './patchTool';
import { readTool } from './readTool';
import { writeTool } from './writeTool';

const hooks = vi.hoisted(() => {
    return {
        afterWrite: (_path: string) => {
            return Promise.resolve();
        },
        afterRename: () => {
            return undefined as void;
        },
        beforeRead: (_path: string) => {
            return undefined as void;
        },
        afterRead: (_path: string) => {
            return undefined as void;
        },
    };
});

vi.mock('node:fs/promises', async (importOriginal) => {
    const original = await importOriginal<typeof import('node:fs/promises')>();

    return {
        ...original,
        open: async (...args: Parameters<typeof original.open>) => {
            const handle = await original.open(...args);
            const write = handle.writeFile.bind(handle);

            handle.writeFile = async (...writeArgs: Parameters<typeof handle.writeFile>) => {
                await write(...writeArgs);
                const StringResult = String(args[0]);

                await hooks.afterWrite(StringResult);
            };

            return handle;
        },
        rename: async (...args: Parameters<typeof original.rename>) => {
            await original.rename(...args);
            hooks.afterRename();
        },
        readFile: async (...args: Parameters<typeof original.readFile>) => {
            const StringResult = String(args[0]);

            hooks.beforeRead(StringResult);
            const result = await original.readFile(...args);

            const StringResult2 = String(args[0]);

            hooks.afterRead(StringResult2);

            return result;
        },
    };
});

describe('cooperative file cancellation and atomicity', () => {
    let repos: TestRepositories;

    beforeEach(async () => {
        repos = await createTestRepositories({
            demo: {
                'README.md': 'old\n',
                'second.md': 'second',
            },
        });
    });
    afterEach(async () => {
        hooks.afterWrite = () => {
            return Promise.resolve();
        };

        hooks.afterRename = () => {
            return undefined;
        };

        hooks.beforeRead = () => {
            return undefined;
        };

        hooks.afterRead = () => {
            return undefined;
        };

        await repos.remove();
    });
    function context(controller = new AbortController()) {
        return {
            signal: controller.signal,
            changedPaths: new Set<string>(),
            log: () => {
                return undefined;
            },
        };
    }

    it('the file handlers stop before work for an already aborted signal', async () => {
        const controller = new AbortController();
        const reason = new Error('cancelled');

        controller.abort(reason);
        const calls = [
            (execution: CommandExecution) => {
                return readTool(repos.config, {
                    paths: [repos.path('demo', 'README.md')],
                }, execution);
            },
            (execution: CommandExecution) => {
                return writeTool(repos.config, {
                    path: repos.path('demo', 'README.md'),
                    content: 'new',
                }, execution);
            },
            (execution: CommandExecution) => {
                return patchTool(repos.config, {
                    path: repos.path('demo', 'README.md'),
                    expectedHash: hashContent('old\n'),
                    operations: [
                        {
                            find: 'old',
                            replace: 'new',
                        },
                    ],
                }, execution);
            },
        ];

        for (const run of calls) {
            const contextResult = context(controller);
            const withCommandExecutionResult = withCommandExecution<unknown>(contextResult, run);

            await expect(withCommandExecutionResult).rejects.toBe(reason);
        }

        const pathResult = repos.path('demo', 'README.md');
        const contents = await readFile(pathResult, 'utf8');

        expect(contents).toBe('old\n');
    });

    it('does not swallow mid-read abort or schedule the next file', async () => {
        const controller = new AbortController();
        const reason = new Error('read stopped');
        const reads: string[] = [];

        hooks.beforeRead = (path) => {
            reads.push(path);
            if (path.endsWith('/README.md')) {
                controller.abort(reason);
            }
        };

        const contextResult = context(controller);
        const withCommandExecutionResult = withCommandExecution(contextResult, (execution: CommandExecution) => {
            return readTool(repos.config, {
                paths: [
                    repos.path('demo', 'README.md'),
                    repos.path('demo', 'second.md'),
                ],
            }, execution);
        });

        await expect(withCommandExecutionResult).rejects.toBe(reason);
        expect(reads).toEqual([repos.path('demo', 'README.md')]);
    });

    it.each([
        'create',
        'write',
        'patch',
    ])('abort after temporary %s preserves original and cleans the temporary file', async (tool) => {
        const controller = new AbortController();
        const reason = new Error('write stopped');

        hooks.afterWrite = () => {
            controller.abort(reason);

            return Promise.resolve();
        };

        const ctx = context(controller);
        const run = tool === 'patch'
            ? (execution: CommandExecution) => {
                return patchTool(repos.config, {
                    path: repos.path('demo', 'README.md'),
                    expectedHash: hashContent('old\n'),
                    operations: [
                        {
                            find: 'old',
                            replace: 'new',
                        },
                    ],
                }, execution);
            }
            : (execution: CommandExecution) => {
                return writeTool(repos.config, {
                    path: repos.path('demo', tool === 'create' ? 'new.md' : 'README.md'),
                    content: 'new',
                    ...tool === 'create' ? {} : { expectedHash: hashContent('old\n') },
                }, execution);
            };

        const withCommandExecutionResult = withCommandExecution(ctx, run);

        await expect(withCommandExecutionResult).rejects.toBe(reason);
        expect(ctx.changedPaths.size).toBe(0);
        const pathResult = repos.path('demo', 'README.md');
        const contents = await readFile(pathResult, 'utf8');

        expect(contents).toBe('old\n');
        const pathResult2 = repos.path('demo');
        const filteredItems = (await readdir(pathResult2)).filter((path) => {
            return path.endsWith('.tmp') || path === 'new.md';
        });

        expect(filteredItems).toEqual([]);
    });

    it('publication winning the abort race remains atomic and reports changedPaths', async () => {
        const controller = new AbortController();
        const reason = new Error('cancel after publication');

        hooks.afterRename = () => {
            return controller.abort(reason);
        };

        const ctx = context(controller);

        const withCommandExecutionResult = withCommandExecution(ctx, (execution: CommandExecution) => {
            return writeTool(repos.config, {
                path: repos.path('demo', 'README.md'),
                content: 'new\n',
                expectedHash: hashContent('old\n'),
            }, execution);
        });

        await expect(withCommandExecutionResult).rejects.toBe(reason);
        expect(ctx.changedPaths).toEqual(new Set([repos.path('demo', 'README.md')]));
        const pathResult = repos.path('demo', 'README.md');
        const contents = await readFile(pathResult, 'utf8');

        expect(contents).toBe('new\n');
        const pathResult2 = repos.path('demo');
        const filteredItems = (await readdir(pathResult2)).filter((path) => {
            return path.endsWith('.tmp');
        });

        expect(filteredItems).toEqual([]);
    });

    it('rejects competing parallel hash mutations while releasing the reservation after abort', async () => {
        const controller = new AbortController();
        let release: () => void = () => {
            return undefined;
        };
        let entered: () => void = () => {
            return undefined;
        };
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const started = new Promise<void>((resolve) => {
            entered = resolve;
        });

        hooks.afterWrite = async () => {
            entered();
            await gate;
        };

        const contextResult = context(controller);
        const first = withCommandExecution(contextResult, (execution: CommandExecution) => {
            return writeTool(repos.config, {
                path: repos.path('demo', 'README.md'),
                expectedHash: hashContent('old\n'),
                content: 'first',
            }, execution);
        }).catch((error: unknown) => {
            return error;
        });

        await started;
        const contextResult2 = context();
        const withCommandExecutionResult = withCommandExecution(contextResult2, (execution: CommandExecution) => {
            return patchTool(repos.config, {
                path: repos.path('demo', 'README.md'),
                expectedHash: hashContent('old\n'),
                operations: [
                    {
                        find: 'old',
                        replace: 'second',
                    },
                ],
            }, execution);
        });

        await expect(withCommandExecutionResult).rejects.toMatchObject({ code: 'conflict' });
        controller.abort(new Error('stop'));
        release();
        await first;
        hooks.afterWrite = () => {
            return Promise.resolve();
        };

        const writeToolResult = await writeTool(repos.config, {
            path: repos.path('demo', 'README.md'),
            expectedHash: hashContent('old\n'),
            content: 'last',
        });

        expect(writeToolResult)
            .toMatchObject({ changed: true });
    });

    it('cancels a real multi-file read during cooperative line traversal', async () => {
        const pathResult = repos.path('demo', 'README.md');
        const repeatResult = 'line\n'.repeat(100000);

        await writeFile(pathResult, repeatResult);
        const controller = new AbortController();
        const reason = new Error('read traversal cancelled');
        const reads: string[] = [];

        hooks.beforeRead = (path) => {
            reads.push(path);
        };

        hooks.afterRead = (path) => {
            if (path.endsWith('/README.md')) {
                // Abort at the first cooperative traversal checkpoint after native I/O.
                setImmediate(() => {
                    return controller.abort(reason);
                });
            }
        };

        const contextResult = context(controller);
        const withCommandExecutionResult = withCommandExecution(contextResult, (execution: CommandExecution) => {
            return readTool(repos.config, {
                paths: [
                    repos.path('demo', 'README.md'),
                    repos.path('demo', 'second.md'),
                ],
            }, execution);
        });

        await expect(withCommandExecutionResult).rejects.toBe(reason);
        expect(reads).toEqual([repos.path('demo', 'README.md')]);
    });
});
