import Fastify from 'fastify';
import pino from 'pino';
import {
    afterEach, describe, expect, it,
} from 'vitest';

import type { PromptRunner } from './promptApiContract';
import { registerPromptApiRoutes } from './registerPromptApiRoutes';

// A real connection: only a closed socket shows that the caller dropped the request.
describe('registerPromptApiRoutes over HTTP', () => {
    const server = Fastify();

    afterEach(async () => {
        await server.close();
    });

    it('stops the run when the caller drops the request', async () => {
        let started: () => void = () => {};
        const runStarted = new Promise<void>((resolve) => {
            started = resolve;
        });
        let cancelled: () => void = () => {};
        const runCancelled = new Promise<void>((resolve) => {
            cancelled = resolve;
        });
        const runPrompt: PromptRunner = (_request, signal) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
                cancelled();
                reject(new Error('The caller cancelled the run'));
            });
            started();
        });

        registerPromptApiRoutes({
            server,
            runPrompt,
            logger: pino({ enabled: false }),
        });
        const address = await server.listen({
            host: '127.0.0.1',
            port: 0,
        });
        const caller = new AbortController();
        const request = fetch(`${address}/run`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: 'x' }),
            signal: caller.signal,
        });
        const requestFailure = expect(request).rejects.toThrow();

        await runStarted;
        caller.abort();

        await requestFailure;
        await runCancelled;
    });
});
