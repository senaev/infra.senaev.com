import {
    describe, expect, it,
} from 'vitest';

import {
    CODE_MCP_TOOL_DEFINITIONS, CODE_TOOL_DEFINITIONS, CODE_TOOL_NAMES,
} from '../codeTools/codeToolDefinitions';
import { getObjectKeys } from '../utils/Object/getObjectKeys/getObjectKeys';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';

import { OPERATION_COMMAND_ARGUMENTS } from './operationCommands';
import { MANAGED_ARGUMENT_KEYS } from './managedArguments';
import {
    createManagedToolDescription, MANAGED_TOOL_PROPERTIES, OPERATION_TOOL_DEFINITIONS, readOperationArguments,
} from './operationToolDefinitions';

describe('operation tool contracts', () => {
    it('keeps transport schemas compatible with independent execution contracts', () => {
        const managedToolProperties = getObjectKeys(MANAGED_TOOL_PROPERTIES).sort();
        const managedArgumentKeys = [...MANAGED_ARGUMENT_KEYS].sort();

        expect(managedToolProperties).toEqual(managedArgumentKeys);
        for (const [
            name,
            keys,
        ] of getObjectEntries(OPERATION_COMMAND_ARGUMENTS)) {
            const operationProperties = getObjectKeys(OPERATION_TOOL_DEFINITIONS[name as keyof typeof OPERATION_TOOL_DEFINITIONS].inputSchema.properties).sort();
            const operationArgumentKeys = [...keys].sort();

            expect(operationProperties).toEqual(operationArgumentKeys);
        }
    });

    it('derives backend-specific control names without copying lifecycle descriptions', () => {
        const vault = createManagedToolDescription({
            prefix: 'obsidian-',
            allowsParallel: true,
            defaultTimeoutSeconds: 60,
        });

        expect(vault).toContain('obsidian-operation_status');
        expect(vault).toContain('obsidian-operation_result');
        expect(vault).toContain('obsidian-operation_cancel');
        expect(vault).not.toContain('code-operation');
        expect(vault).toContain('5 seconds');
        expect(vault).toContain('defaults to 60');
    });

    it('describes a tool that always queues, with its own default timeout', () => {
        const queued = createManagedToolDescription({
            prefix: 'transcriber-',
            allowsParallel: false,
            defaultTimeoutSeconds: 10_800,
        });

        expect(queued).toContain('executionPolicy is not accepted');
        expect(queued).not.toContain('parallel');
        expect(queued).toContain('defaults to 10800');
        expect(queued).not.toContain('defaults to 60');
    });

    it('exposes execution arguments on managed code tools and does not expose modes or wait overrides', () => {
        for (const name of CODE_TOOL_NAMES) {
            const { properties } = CODE_TOOL_DEFINITIONS[name].inputSchema;
            const timeout = properties.timeoutSeconds;

            expect(properties).toHaveProperty('requestId');
            expect(properties.executionPolicy).toMatchObject({
                type: 'string',
                enum: [
                    'queued',
                    'parallel',
                ],
            });

            expect(timeout).toMatchObject({
                type: 'integer',
                minimum: 1,
            });
            expect(timeout).not.toHaveProperty('maximum');
            for (const key of [
                'mode',
                'sync',
                'async',
                'waitSeconds',
                'pty',
            ]) {
                expect(properties).not.toHaveProperty(key);
            }
        }
    });

    it('publishes the same control definitions with cancellation marked as a mutation', () => {
        expect(CODE_MCP_TOOL_DEFINITIONS.operation_status).toBe(OPERATION_TOOL_DEFINITIONS.operation_status);
        expect(CODE_MCP_TOOL_DEFINITIONS.operation_cancel.annotations.readOnlyHint).toBe(false);
        expect(OPERATION_TOOL_DEFINITIONS.operation_cancel.annotations.idempotentHint).toBe(true);
    });

    it('rejects malformed controls before execution and accepts valid replay offsets', () => {
        const operationArguments = readOperationArguments('operations', {});

        expect(operationArguments).toEqual({});
        const operationArguments2 = readOperationArguments('operation_result', {
            id: 'code-id',
            cursor: 0,
            offset: 30000,
        });

        expect(operationArguments2)
            .toEqual({
                id: 'code-id',
                cursor: 0,
                offset: 30000,
            });
        for (const input of [
            {},
            { id: '' },
            { id: 4 },
            {
                id: 'x',
                cursor: null,
            },
            {
                id: 'x',
                cursor: -1,
            },
        ]) {
            expect(() => readOperationArguments('operation_status', input)).toThrow();
        }

        expect(() => readOperationArguments('operation_cancel', {
            id: 'x',
            offset: 0,
        })).toThrow();
        expect(() => readOperationArguments('operations', { id: 'x' })).toThrow();
    });
});
