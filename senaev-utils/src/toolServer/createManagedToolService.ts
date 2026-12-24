import type { Logger } from 'pino';

import type { CommandExecution } from '../commands/CommandExecution';
import { domainArguments, MANAGED_ARGUMENT_KEYS } from '../operations/managedArguments';
import { OperationManager } from '../operations/OperationManager';
import { isOperationToolName, readOperationArguments } from '../operations/operationCommands';
import { OperationError } from '../operations/OperationError';
import { hasOwnProperty } from '../utils/Object/hasOwnProperty/hasOwnProperty';
import type { JsonObject } from '../types/Object/JsonObject';

import { readToolArguments } from './toolArguments';

/** Backend adapter shared by HTTP services, independent of MCP and ChatGPT. */
export function createManagedToolService<Name extends string, Config>(options: {
    backend: string;
    logger: Pick<Logger, 'error'>;
    tools: Record<Name, (config: Config, input: unknown, execution: CommandExecution) => Promise<JsonObject>>;
    config: Config;
    argumentKeys: (name: Name) => readonly string[];
}) {
    const manager = new OperationManager(options.backend, (error, operation) => {
        options.logger.error({
            err: error,
            ...operation,
        }, 'Managed operation crashed');
    });

    return {
        close: () => manager.close(),
        call: (name: string, input: unknown) => {
            if (isOperationToolName(name)) {
                const operationArguments = readOperationArguments(name, input);

                return manager.control(name, operationArguments);
            }

            if (!hasOwnProperty(options.tools, name)) {
                throw new OperationError('unknown_tool', `Unknown ${options.backend} tool "${name}"`);
            }

            const tool = name as Name;
            const args = readToolArguments(input, [
                ...options.argumentKeys(tool),
                ...MANAGED_ARGUMENT_KEYS,
            ]);
            const inputArgs = domainArguments(args);

            return manager.launch({
                tool,
                args,
                run: (execution) => options.tools[tool](options.config, inputArgs, execution),
            });
        },
    };
}
