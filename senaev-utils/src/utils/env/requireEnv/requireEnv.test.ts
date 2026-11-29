import {
    afterEach,
    describe,
    expect,
    test,
} from 'vitest';

import { requireEnv } from './requireEnv';

const VARIABLE_NAME = 'SENAEV_UTILS_REQUIRE_ENV_TEST';

describe('requireEnv', () => {
    afterEach(() => {
        delete process.env[VARIABLE_NAME];
    });

    test('returns the value when the variable is set', () => {
        process.env[VARIABLE_NAME] = 'value';

        const requireEnvResult = requireEnv(VARIABLE_NAME);

        expect(requireEnvResult).toBe('value');
    });

    test('throws naming the variable when it is unset', () => {
        expect(() => {
            return requireEnv(VARIABLE_NAME);
        })
            .toThrow(`Missing required environment variable: ${VARIABLE_NAME}`);
    });

    test('treats an empty string as missing', () => {
        process.env[VARIABLE_NAME] = '';

        expect(() => {
            return requireEnv(VARIABLE_NAME);
        }).toThrow();
    });

    test('keeps a value that is falsy as a string but present', () => {
        process.env[VARIABLE_NAME] = '0';

        const requireEnvResult = requireEnv(VARIABLE_NAME);

        expect(requireEnvResult).toBe('0');
    });
});
