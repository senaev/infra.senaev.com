import {
    describe, expect, test,
} from 'vitest';

import { MANAGED_ARGUMENT_KEYS } from '../operations/managedArguments';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';
import { getObjectValues } from '../utils/Object/getObjectValues';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';

import { VAULT_COMMAND_ARGUMENTS } from './vaultCommands';
import {
    getVaultToolArgumentKeys,
    isVaultToolName,
    VAULT_TOOL_DEFINITIONS,
    VAULT_TOOL_NAMES,
} from './vaultToolDefinitions';
import { READ_LIMITS, SEARCH_LIMITS } from './vaultToolLimits';

describe('vault tool definitions', () => {
    test('public schemas match the independent domain and execution contracts', () => {
        for (const [
            name,
            keys,
        ] of getObjectEntries(VAULT_COMMAND_ARGUMENTS)) {
            const definition = VAULT_TOOL_DEFINITIONS[name as keyof typeof VAULT_TOOL_DEFINITIONS];

            const sortedItems = getObjectKeys(definition.inputSchema.properties).sort();
            const sortedItems2 = [
                ...keys,
                ...MANAGED_ARGUMENT_KEYS,
            ].sort();

            expect(sortedItems).toEqual(sortedItems2);
        }
    });

    test('lists the tools in a fixed order', () => {
        expect(VAULT_TOOL_NAMES).toEqual([
            'sqlite_query',
            'download',
            'download_chunk',
            'upload',
            'delete',
            'list',
            'search',
            'read',
            'links',
            'create',
            'patch',
            'move',
            'diary_append',
            'diary_tracking_set',
            'reminders_list',
            'reminders_create',
            'reminders_update',
        ]);
    });

    test('accept exactly the keys of the input schema', () => {
        const vaultToolArgumentKeys = getVaultToolArgumentKeys('diary_append');

        expect(vaultToolArgumentKeys).toEqual([
            'executionPolicy',
            'timeoutSeconds',
            'requestId',
            'records',
        ]);
        const vaultToolArgumentKeys2 = getVaultToolArgumentKeys('list');

        expect(vaultToolArgumentKeys2).toEqual([
            'executionPolicy',
            'timeoutSeconds',
            'requestId',
            'folder',
            'glob',
            'diaryFrom',
            'diaryTo',
            'includeAttachments',
            'recursive',
            'offset',
            'limit',
        ]);
    });

    test('all eight tools expose the common execution contract', () => {
        for (const definition of getObjectValues(VAULT_TOOL_DEFINITIONS)) {
            expect(definition.inputSchema.properties).toMatchObject({
                executionPolicy: {
                    enum: [
                        'queued',
                        'parallel',
                    ],
                },
                timeoutSeconds: { minimum: 1 },
                requestId: { minLength: 1 },
            });
            expect(definition.description).toContain('obsidian-operation_status');
        }
    });

    test('recognise only own tool names, not inherited object keys', () => {
        const isVaultToolNameResult = isVaultToolName('read');

        expect(isVaultToolNameResult).toBe(true);
        const isVaultToolNameResult2 = isVaultToolName('toString');

        expect(isVaultToolNameResult2).toBe(false);
        const isVaultToolNameResult3 = isVaultToolName('obsidian-read');

        expect(isVaultToolNameResult3).toBe(false);
    });

    test('build the schemas and descriptions from the shared limits', () => {
        expect(VAULT_TOOL_DEFINITIONS.search.inputSchema.properties.queries).toMatchObject({ maxItems: SEARCH_LIMITS.maxQueries });
        expect(VAULT_TOOL_DEFINITIONS.search.description).toContain(`Up to ${SEARCH_LIMITS.maxQueries} queries per call`);
        expect(VAULT_TOOL_DEFINITIONS.read.description).toContain('within 30,000 characters');
        expect(READ_LIMITS.maxCharsPerResponse).toBe(30_000);
    });

    test('let Claude Code keep a whole long note in the conversation', () => {
        expect(VAULT_TOOL_DEFINITIONS.read._meta).toEqual({ 'anthropic/maxResultSizeChars': 500_000 });
        expect(READ_LIMITS.maxCharsPerNote).toBeLessThan(READ_LIMITS.maxClientResultChars);
    });

    test('end every description with the pointer to the vault rules', () => {
        for (const name of VAULT_TOOL_NAMES) {
            expect(VAULT_TOOL_DEFINITIONS[name].description).toMatch(/read AGENTS\.md with obsidian-read first\.$/);
        }
    });
});

test('announces one SQL command as potentially mutating with an optional version precondition', () => {
    const { annotations, inputSchema } = VAULT_TOOL_DEFINITIONS.sqlite_query;

    expect(annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
    });
    expect(inputSchema.properties).toHaveProperty('expectedHash');
    expect(inputSchema.required).not.toContain('expectedHash');
    const sqlCommands = VAULT_TOOL_NAMES.filter((name) => name.endsWith('_query'));

    expect(sqlCommands).toEqual(['sqlite_query']);
});
