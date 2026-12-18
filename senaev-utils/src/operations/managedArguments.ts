import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';
import { fromEntries } from '../utils/Object/fromEntries/fromEntries';
/** Execution envelope fields belong to the adapter, never to domain commands. */
export const MANAGED_ARGUMENT_KEYS = [
    'executionPolicy',
    'timeoutSeconds',
    'requestId',
] as const;

export function domainArguments(args: Record<string, unknown>): Record<string, unknown> {
    const filteredItems = getObjectEntries(args).filter(([key]) => !(MANAGED_ARGUMENT_KEYS as readonly string[]).includes(key));

    return fromEntries(filteredItems);
}
