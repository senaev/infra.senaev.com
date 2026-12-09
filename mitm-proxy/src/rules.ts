import { validateHeaderValue } from 'node:http';

import { isObject } from 'senaev-utils/src/types/Object/Object';
import { isEmptyObject } from 'senaev-utils/src/utils/Object/isEmptyObject';
import { isString } from 'senaev-utils/src/utils/String/isString';

export type HeaderValue = () => Promise<string>;
export type HeaderRules = ReadonlyMap<string, Readonly<Record<string, HeaderValue>>>;
export type VariableSource = () => Promise<string>;
export type Variables = Readonly<Record<string, string | VariableSource | undefined>>;

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const HEADER_NAME = /^[a-z0-9-]+$/;
const VARIABLE = /\$\{([A-Z0-9_]+)\}/g;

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

export function parseRules(json: string, variables: Variables): HeaderRules {
    const parsed: unknown = JSON.parse(json);

    if (!isObject(parsed) || isEmptyObject(parsed)) {
        throw new Error('MITM_RULES must be a JSON object with at least one host');
    }

    const rules = new Map<string, Record<string, HeaderValue>>();

    for (const [
        host,
        headers,
    ] of Object.entries(parsed)) {
        if (!HOST.test(host)) {
            throw new Error(`MITM_RULES: "${host}" is not a lower-case host name`);
        }

        if (!isObject(headers) || isEmptyObject(headers)) {
            throw new Error(`MITM_RULES: ${host} must have an object with at least one header`);
        }

        const resolved: Record<string, HeaderValue> = {};

        for (const [
            name,
            template,
        ] of Object.entries(headers)) {
            if (!HEADER_NAME.test(name) || name === 'host' || HOP_BY_HOP_HEADERS.has(name)) {
                throw new Error(`MITM_RULES: ${host} cannot set the header "${name}"`);
            }

            if (!isString(template)) {
                throw new Error(`MITM_RULES: ${host} header ${name} must be a string`);
            }

            resolved[name] = createHeaderValue(`MITM_RULES: ${host} header ${name}`, name, template, variables);
        }

        rules.set(host, resolved);
    }

    return rules;
}

function createHeaderValue(label: string, name: string, template: string, variables: Variables): HeaderValue {
    const parts: Array<string | VariableSource> = [];
    let end = 0;

    for (const match of template.matchAll(VARIABLE)) {
        const variable = match[1] ?? '';
        const value = variables[variable];

        if (!value) {
            throw new Error(`${label} needs the environment variable ${variable}`);
        }

        const text = template.slice(end, match.index);

        parts.push(text, value);
        end = match.index + match[0].length;
    }

    const rest = template.slice(end);

    parts.push(rest);

    const validate = (value: string): string => {
        try {
            validateHeaderValue(name, value);
        } catch {
            throw new Error(`${label} has an invalid value`);
        }

        return value;
    };

    if (parts.every(isString)) {
        const joined = parts.join('');
        const value = validate(joined);

        return () => Promise.resolve(value);
    }

    return async () => {
        const pending = parts.map((part) => isString(part) ? Promise.resolve(part) : part());
        const values = await Promise.all(pending);
        const joined = values.join('');

        return validate(joined);
    };
}
