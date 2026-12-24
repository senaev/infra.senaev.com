import {
    beforeAll, beforeEach, describe, expect, it,
} from 'vitest';
import { fromEntries } from 'senaev-utils/src/utils/Object/fromEntries/fromEntries';
import type { JsonObject } from 'senaev-utils/src/types/Object/JsonObject';

import type { AuthorizeRequest } from './authorizationServer';
import {
    createGoogleLogin, GoogleLogin, GoogleLoginStart, parseGoogleAdminEmails,
} from './googleLogin';
import { createFakeGoogle, FakeGoogle } from './test-utils/fakeGoogle.test-util';

const CLIENT_ID = 'google-client-id';
const REDIRECT_URI = 'https://auth.example.com/google/callback';
const ADMIN_EMAIL = 'admin@gmail.com';

const request: AuthorizeRequest = {
    clientId: 'https://chatgpt.com/oauth/client.json',
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    state: 'chatgpt-state',
    codeChallenge: 'c'.repeat(43),
    resource: 'https://mcp.example.com/mcp',
};

let currentTime: number;
let fakeGoogle: FakeGoogle;
let googleLogin: GoogleLogin;

beforeAll(async () => {
    await createFakeGoogle(CLIENT_ID);
});

beforeEach(async () => {
    currentTime = Date.now();
    fakeGoogle = await createFakeGoogle(CLIENT_ID);
    googleLogin = createGoogleLogin({
        clientId: CLIENT_ID,
        clientSecret: 'google-client-secret',
        redirectUri: REDIRECT_URI,
        adminEmails: new Set([ADMIN_EMAIL]),
        transactionSecret: 'transaction-secret',
        fetch: fakeGoogle.fetch,
        now: () => currentTime,
    });
});

function googleParams(start: GoogleLoginStart): URLSearchParams {
    return new URL(start.authorizationUrl).searchParams;
}

/** What Google sends back to the callback after a successful consent. */
function callbackQuery(start: GoogleLoginStart, extra: Record<string, string> = {}): URLSearchParams {
    const item = googleParams(start).get('state');

    return new URLSearchParams({
        state: String(item),
        code: 'google-code',
        ...extra,
    });
}

function cookiesOf(start: GoogleLoginStart): Record<string, string> {
    return { [start.cookie.name]: start.cookie.value };
}

async function finishWithClaims(claims: JsonObject) {
    const start = await googleLogin.start(request);

    fakeGoogle.setIdTokenClaims({
        nonce: googleParams(start).get('nonce'),
        ...claims,
    });

    const callbackQueryResult = callbackQuery(start);
    const cookiesOfResult = cookiesOf(start);

    return (await googleLogin.finish(callbackQueryResult, cookiesOfResult)).result;
}

describe('parseGoogleAdminEmails', () => {
    it('trims and lowercases every entry', () => {
        const parsedGoogleAdminEmails = parseGoogleAdminEmails(' Admin@Gmail.com , other.name@gmail.com');

        expect(parsedGoogleAdminEmails).toEqual(new Set([
            'admin@gmail.com',
            'other.name@gmail.com',
        ]));
    });

    it('rejects empty entries and addresses that are not Gmail', () => {
        for (const value of [
            '',
            'admin@gmail.com,',
            'admin@example.com',
            'admin@gmail.com.evil.com',
            'not-an-email',
        ]) {
            expect(() => parseGoogleAdminEmails(value)).toThrow(/GOOGLE_OAUTH_ADMIN_EMAILS/);
        }
    });
});

describe('start', () => {
    it('builds a Google authorization URL with PKCE, state and nonce', async () => {
        const start = await googleLogin.start(request);
        const url = new URL(start.authorizationUrl);

        expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
        const record = fromEntries(url.searchParams);

        expect(record).toMatchObject({
            client_id: CLIENT_ID,
            redirect_uri: REDIRECT_URI,
            response_type: 'code',
            scope: 'openid email',
            code_challenge_method: 'S256',
        });
        const item3 = url.searchParams.get('state');

        expect(item3).toMatch(/^[\w-]{43}$/);
        const item = url.searchParams.get('nonce');

        expect(item).toBeTruthy();
        const item2 = url.searchParams.get('code_challenge');

        expect(item2).toBeTruthy();
        // Google's state is its own, never ChatGPT's.
        const item4 = url.searchParams.get('state');

        expect(item4).not.toBe(request.state);
    });

    it('keeps the transaction in a cookie named by the state, with unreadable content', async () => {
        const start = await googleLogin.start(request);

        expect(start.cookie.name).toBe(`__Host-google-login-${googleParams(start).get('state')}`);
        expect(start.cookie.maxAgeSeconds).toBe(600);
        expect(start.cookie.value).not.toContain('chatgpt');
        const text = Buffer.from(start.cookie.value.split('.')[3] ?? '', 'base64url').toString();

        expect(text).not.toContain('chatgpt');
    });
});

describe('finish', () => {
    it('allows a verified admin Gmail account and returns the original request', async () => {
        const finishWithClaimsResult = await finishWithClaims({
            email: 'Admin@Gmail.com',
            email_verified: true,
        });

        expect(finishWithClaimsResult).toEqual({
            kind: 'allowed',
            request,
            email: ADMIN_EMAIL,
        });

        const [tokenRequest] = fakeGoogle.tokenRequests;

        const item = tokenRequest?.get('code');

        expect(item).toBe('google-code');
        const item2 = tokenRequest?.get('code_verifier');

        expect(item2).toBeTruthy();
        const item3 = tokenRequest?.get('redirect_uri');

        expect(item3).toBe(REDIRECT_URI);
    });

    it('denies an unverified, missing or non-admin email', async () => {
        for (const claims of [
            {
                email: ADMIN_EMAIL,
                email_verified: false,
            },
            { email: ADMIN_EMAIL },
            { email_verified: true },
            {
                email: 'stranger@gmail.com',
                email_verified: true,
            },
        ]) {
            const finishWithClaimsResult = await finishWithClaims(claims);

            expect(finishWithClaimsResult).toMatchObject({ kind: 'denied' });
        }
    });

    it('fails on a wrong nonce or an ID token not signed by Google', async () => {
        const finishWithClaimsResult2 = await finishWithClaims({
            email: ADMIN_EMAIL,
            email_verified: true,
            nonce: 'other-nonce',
        });

        expect(finishWithClaimsResult2).toMatchObject({ kind: 'failed' });

        fakeGoogle.signWithUnknownKey();

        const finishWithClaimsResult = await finishWithClaims({
            email: ADMIN_EMAIL,
            email_verified: true,
        });

        expect(finishWithClaimsResult).toMatchObject({ kind: 'failed' });
    });

    it('reports cancelled consent and other Google errors', async () => {
        const start = await googleLogin.start(request);
        const item = googleParams(start).get('state');
        const state = String(item);

        const deniedQuery = new URLSearchParams({
            state,
            error: 'access_denied',
        });
        const deniedCookies = cookiesOf(start);
        const deniedLogin = await googleLogin.finish(deniedQuery, deniedCookies);

        expect(deniedLogin.result).toEqual({
            kind: 'cancelled',
            request,
        });
        const errorQuery = new URLSearchParams({
            state,
            error: 'server_error',
        });
        const errorCookies = cookiesOf(start);
        const failedLogin = await googleLogin.finish(errorQuery, errorCookies);

        expect(failedLogin.result).toMatchObject({ kind: 'failed' });
    });

    it('treats a missing, foreign, changed or expired transaction as expired', async () => {
        const start = await googleLogin.start(request);
        const other = await googleLogin.start(request);

        const callbackQueryResult4 = callbackQuery(start);
        const finishResult = await googleLogin.finish(callbackQueryResult4, {});

        expect(finishResult).toEqual({
            result: { kind: 'expired' },
            cookieName: start.cookie.name,
        });
        const callbackQueryResult2 = callbackQuery(start);

        expect((await googleLogin.finish(callbackQueryResult2, { [start.cookie.name]: other.cookie.value })).result).toEqual({ kind: 'expired' });
        const callbackQueryResult3 = callbackQuery(start);

        expect((await googleLogin.finish(callbackQueryResult3, { [start.cookie.name]: `${start.cookie.value}x` })).result).toEqual({ kind: 'expired' });
        const missingStateQuery = new URLSearchParams({ code: 'google-code' });
        const missingStateCookies = cookiesOf(start);
        const missingStateLogin = await googleLogin.finish(missingStateQuery, missingStateCookies);

        expect(missingStateLogin).toEqual({
            result: { kind: 'expired' },
            cookieName: undefined,
        });

        currentTime += 601_000;

        const callbackQueryResult = callbackQuery(start);
        const cookiesOfResult = cookiesOf(start);

        expect((await googleLogin.finish(callbackQueryResult, cookiesOfResult)).result).toEqual({ kind: 'expired' });
        expect(fakeGoogle.tokenRequests).toHaveLength(0);
    });
});
