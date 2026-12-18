import { validateHeaderValue } from 'node:http';

import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isString } from 'senaev-utils/src/utils/String/isString';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

export type ValueSource = () => Promise<string>;
/** host → the headers that the proxy sets on each request to it. */
export type HeaderRules = ReadonlyMap<string, Readonly<Record<string, ValueSource>>>;

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const VARIABLE = /^[A-Z][A-Z0-9_]*$/;

export const HOP_BY_HOP_HEADERS: ReadonlySet<string> = new Set([
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'proxy-connection',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
]);

/**
 * The rules of the API keys: `json` maps a host to the name of the env variable with its key,
 * and the host gets `authorization: Bearer <key>`.
 */
export function createApiKeyRules(json: string, env: Readonly<Record<string, string | undefined>>): HeaderRules {
    const parsed: unknown = JSON.parse(json);

    if (!isObject(parsed)) {
        throw new Error('LLM_SECRETS_API_KEYS must be a JSON object: host → env variable');
    }

    const rules = new Map<string, Record<string, ValueSource>>();

    for (const [
        host,
        variable,
    ] of getObjectEntries(parsed)) {
        if (!HOST.test(host)) {
            throw new Error(`LLM_SECRETS_API_KEYS: "${host}" is not a lower-case host name`);
        }

        if (!isString(variable) || !VARIABLE.test(variable)) {
            throw new Error(`LLM_SECRETS_API_KEYS: ${host} must name an env variable`);
        }

        const key = env[variable];

        if (!key) {
            throw new Error(`LLM_SECRETS_API_KEYS: ${host} needs the environment variable ${variable}`);
        }

        const value = checkHeaderValue(`LLM_SECRETS_API_KEYS: ${host}`, `Bearer ${key}`);

        rules.set(host, { authorization: () => Promise.resolve(value) });
    }

    return rules;
}

/** The rules of the GitHub App: git over HTTPS, the API and uploads, with an installation token. */
export function createGitHubRules(appToken: ValueSource): HeaderRules {
    const label = 'GitHub App token';
    const token = async (prefix: string) => {
        const value = await appToken();

        return checkHeaderValue(label, `${prefix} ${value}`);
    };
    const git = async () => {
        const value = await appToken();
        const credentials = Buffer.from(`x-access-token:${value}`).toString('base64');

        return checkHeaderValue(label, `Basic ${credentials}`);
    };

    return new Map([
        [
            'github.com',
            { authorization: git },
        ],
        [
            'api.github.com',
            { authorization: () => token('token') },
        ],
        [
            'uploads.github.com',
            { authorization: () => token('token') },
        ],
    ]);
}

/** All rules in one table; a host may have only one rule. */
export function mergeRules(...groups: HeaderRules[]): HeaderRules {
    const rules = new Map<string, Readonly<Record<string, ValueSource>>>();

    for (const group of groups) {
        for (const [
            host,
            headers,
        ] of group) {
            if (rules.has(host)) {
                throw new Error(`Two rules for ${host}`);
            }

            rules.set(host, headers);
        }
    }

    if (rules.size === 0) {
        throw new Error('No rules: set LLM_SECRETS_API_KEYS or the GitHub App');
    }

    return rules;
}

/** Throws without the value, so that a secret never gets into a log. */
function checkHeaderValue(label: string, value: string): string {
    try {
        validateHeaderValue('authorization', value);
    } catch {
        throw new Error(`${label} makes an invalid header value`);
    }

    return value;
}
