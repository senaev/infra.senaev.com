import {
    describe, expect, test,
} from 'vitest';

import { MANAGED_ARGUMENT_KEYS } from '../operations/managedArguments';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';

import { CODE_COMMAND_ARGUMENTS } from './codeCommands';
import {
    CODE_TOOL_DEFINITIONS,
    CODE_TOOL_NAMES,
    getCodeToolArgumentKeys,
    isCodeToolName,
    ABSOLUTE_PATH_PATTERN,
    SERVER_RULES,
} from './codeToolDefinitions';
import { SEARCH_LIMITS } from './codeToolLimits';

describe('code tool definitions', () => {
    test('public schemas match the independent domain and execution contracts', () => {
        for (const [
            name,
            keys,
        ] of getObjectEntries(CODE_COMMAND_ARGUMENTS)) {
            const definition = CODE_TOOL_DEFINITIONS[name as keyof typeof CODE_TOOL_DEFINITIONS];

            const sortedItems = getObjectKeys(definition.inputSchema.properties).sort();
            const sortedItems2 = [
                ...keys,
                ...MANAGED_ARGUMENT_KEYS,
            ].sort();

            expect(sortedItems).toEqual(sortedItems2);
        }
    });

    test('lists the tools in a fixed order', () => {
        expect(CODE_TOOL_NAMES).toEqual([
            'list',
            'search',
            'read',
            'write',
            'patch',
            'run',
        ]);
    });

    test('accept exactly the keys of the input schema', () => {
        const codeToolArgumentKeys = getCodeToolArgumentKeys('run');

        expect(codeToolArgumentKeys).toEqual([
            'cwd',
            'command',
            'executionPolicy',
            'timeoutSeconds',
            'requestId',
        ]);
    });

    test('every domain command exposes the same managed execution contract', () => {
        for (const name of CODE_TOOL_NAMES) {
            const { properties } = CODE_TOOL_DEFINITIONS[name].inputSchema;

            expect(properties.executionPolicy).toMatchObject({
                enum: [
                    'queued',
                    'parallel',
                ],
            });
            expect(properties.timeoutSeconds).toMatchObject({ minimum: 1 });
            expect(properties.timeoutSeconds).not.toHaveProperty('maximum');
            expect(properties.requestId).toBeDefined();
            expect(CODE_TOOL_DEFINITIONS[name].description).toContain('observes for up to 5 seconds');
        }
    });

    test('every tool points to the server rules in /AGENTS.md', () => {
        for (const name of CODE_TOOL_NAMES) {
            expect(CODE_TOOL_DEFINITIONS[name].description).toContain(SERVER_RULES);
        }
    });

    test('recognise only own tool names, not inherited object keys', () => {
        const isCodeToolNameResult = isCodeToolName('run');

        expect(isCodeToolNameResult).toBe(true);
        const isCodeToolNameResult2 = isCodeToolName('toString');

        expect(isCodeToolNameResult2).toBe(false);
        const isCodeToolNameResult3 = isCodeToolName('code-run');

        expect(isCodeToolNameResult3).toBe(false);
    });

    test('require an absolute location in every tool', () => {
        const locations = {
            list: 'folder',
            search: 'folder',
            read: 'paths',
            write: 'path',
            patch: 'path',
            run: 'cwd',
        } as const;

        for (const name of CODE_TOOL_NAMES) {
            const { inputSchema } = CODE_TOOL_DEFINITIONS[name];
            const property: unknown = inputSchema.properties[locations[name]];

            expect(inputSchema.required).toContain(locations[name]);
            const serialized = JSON.stringify(property);

            expect(serialized).toContain(`"pattern":"${ABSOLUTE_PATH_PATTERN}"`);
        }
    });

    test('accept only absolute paths', () => {
        const pattern = new RegExp(ABSOLUTE_PATH_PATTERN);

        const matches4 = pattern.test('/code/projects/infra.senaev.com');

        expect(matches4).toBe(true);
        const matches = pattern.test('/');

        expect(matches).toBe(true);
        const matches3 = pattern.test('src/index.ts');

        expect(matches3).toBe(false);
        const matches2 = pattern.test('');

        expect(matches2).toBe(false);
    });

    test('build the schemas and descriptions from the shared limits', () => {
        expect(CODE_TOOL_DEFINITIONS.search.inputSchema.properties.queries).toMatchObject({ maxItems: SEARCH_LIMITS.maxQueries });
        expect(CODE_TOOL_DEFINITIONS.run.description).toContain('it has no API maximum');
        expect(CODE_TOOL_DEFINITIONS.run.inputSchema.properties.timeoutSeconds).not.toHaveProperty('maximum');
        expect(CODE_TOOL_DEFINITIONS.read.description).toContain('at most 50,000 characters');
    });
});
