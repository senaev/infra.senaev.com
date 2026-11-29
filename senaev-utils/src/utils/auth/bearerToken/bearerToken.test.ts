import {
    describe,
    expect,
    test,
} from 'vitest';

import {
    createBearerAuthorizationHeader, isValidBearerAuthorizationHeader, parseBearerToken,
} from './bearerToken';

describe('parseBearerToken', () => {
    test('returns the token of a Bearer header, with any case of the scheme', () => {
        const parsedBearerToken2 = parseBearerToken('Bearer abc.def');

        expect(parsedBearerToken2).toBe('abc.def');
        const parsedBearerToken = parseBearerToken('bearer abc');

        expect(parsedBearerToken).toBe('abc');
    });

    test('returns undefined for another scheme, an empty or spaced token, or a non-string', () => {
        const parsedBearerToken3 = parseBearerToken('Basic abc');

        expect(parsedBearerToken3).toBeUndefined();
        const parsedBearerToken = parseBearerToken('Bearer ');

        expect(parsedBearerToken).toBeUndefined();
        const parsedBearerToken4 = parseBearerToken('Bearer a b');

        expect(parsedBearerToken4).toBeUndefined();
        const parsedBearerToken2 = parseBearerToken(undefined);

        expect(parsedBearerToken2).toBeUndefined();
        const parsedBearerToken5 = parseBearerToken(['Bearer abc']);

        expect(parsedBearerToken5).toBeUndefined();
    });
});

describe('isValidBearerAuthorizationHeader', () => {
    test('accepts the header made for the same token', () => {
        const bearerAuthorizationHeader = createBearerAuthorizationHeader('secret');
        const isValidBearerAuthorizationHeaderResult = isValidBearerAuthorizationHeader(bearerAuthorizationHeader, 'secret');

        expect(isValidBearerAuthorizationHeaderResult).toBe(true);
    });

    test('rejects another token, including a prefix of the right one', () => {
        const isValidBearerAuthorizationHeaderResult = isValidBearerAuthorizationHeader('Bearer other', 'secret');

        expect(isValidBearerAuthorizationHeaderResult).toBe(false);
        const isValidBearerAuthorizationHeaderResult2 = isValidBearerAuthorizationHeader('Bearer secre', 'secret');

        expect(isValidBearerAuthorizationHeaderResult2).toBe(false);
    });

    test('rejects a missing header, another scheme and a non-string value', () => {
        const isValidBearerAuthorizationHeaderResult = isValidBearerAuthorizationHeader(undefined, 'secret');

        expect(isValidBearerAuthorizationHeaderResult).toBe(false);
        const isValidBearerAuthorizationHeaderResult2 = isValidBearerAuthorizationHeader('Basic secret', 'secret');

        expect(isValidBearerAuthorizationHeaderResult2).toBe(false);
        const isValidBearerAuthorizationHeaderResult3 = isValidBearerAuthorizationHeader(['Bearer secret'], 'secret');

        expect(isValidBearerAuthorizationHeaderResult3).toBe(false);
    });

    test('never accepts anything when the expected token is empty', () => {
        const isValidBearerAuthorizationHeaderResult = isValidBearerAuthorizationHeader('Bearer ', '');

        expect(isValidBearerAuthorizationHeaderResult).toBe(false);
    });
});
