import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';

import { logger } from '../logger';

import {
    createJobSearchRoundMessage, deliverJobSearchRoundReport, type JobSearchRoundReportTargets,
} from './deliverJobSearchRoundReport';
import {
    JOB_SEARCH_ROUND_ANSWER_FORMAT, JOB_SEARCH_ROUND_ANSWER_SCHEMA, type JobSearchRoundEngine, type JobSearchRoundRun,
} from './jobSearchRoundAnswer';
import type { PromptApi } from './promptApi';

export type JobSearchRound = {
    /**
     * Starts a round in the background, and returns a promise that settles when it has ended and
     * been reported; it never rejects. Undefined when a round is already running.
     */
    start: () => Promise<void> | undefined;
    /** On shutdown: stops the round in progress and reports it to the cluster chat. */
    stop: () => Promise<void>;
};

export function createJobSearchRoundPrompt({
    date, time, engine,
}: JobSearchRoundRun): string {
    return [
        `Read the note "LLM Job Search Playbook" in the Obsidian vault with the obsidian MCP tools, and do one round exactly as it says. It is now ${date} ${time} UTC. This round runs in ${engine}.`,
        JOB_SEARCH_ROUND_ANSWER_FORMAT,
    ].join('\n\n');
}

/**
 * One job search round: Claude Code runs the playbook, and Codex runs it when the Claude limit is
 * used up. The answer becomes one message, sent to Telegram and to the LLM Recommendations Log.
 * Each failure goes to the cluster chat as `notify` text. One round at a time.
 */
export function createJobSearchRound({
    claude, codex, targets, notify,
}: {
    claude: PromptApi;
    codex: PromptApi;
    targets: JobSearchRoundReportTargets;
    /** Posts a message to the cluster chat. */
    notify: (text: string) => Promise<unknown>;
}): JobSearchRound {
    let current: { controller: AbortController; done: Promise<void> } | undefined;

    /** Runs the round in the engine; the prompt names the engine, so the log record can name it too. */
    function runIn(engine: JobSearchRoundEngine, date: string, time: string, signal: AbortSignal) {
        const promptApi = engine === 'Codex' ? codex : claude;

        return promptApi({
            prompt: createJobSearchRoundPrompt({
                date,
                time,
                engine,
            }),
            jsonSchema: JOB_SEARCH_ROUND_ANSWER_SCHEMA,
            sessionId: undefined,
            model: undefined,
            reasoningEffort: undefined,
            withoutTools: false,
        }, signal);
    }

    /** The answer and the engine that gave it. */
    async function runPrompt(date: string, time: string, signal: AbortSignal): Promise<{ answer: string; engine: JobSearchRoundEngine }> {
        const claudeResult = await runIn('Claude Code', date, time, signal);

        if (claudeResult.ok) {
            return {
                answer: claudeResult.result,
                engine: 'Claude Code',
            };
        }

        if (!claudeResult.limitReached) {
            throw new Error(`Claude Code: ${claudeResult.message}`);
        }

        logger.warn({ message: claudeResult.message }, '⚠️ The Claude limit is used up, running the job search round in Codex');

        const codexResult = await runIn('Codex', date, time, signal);

        if (codexResult.ok) {
            return {
                answer: codexResult.result,
                engine: 'Codex',
            };
        }

        throw new Error(`Claude Code: the limit is used up. Codex: ${codexResult.message}`);
    }

    async function runRound(signal: AbortSignal): Promise<void> {
        const iso = new Date().toISOString();
        const date = iso.slice(0, 10);
        const time = iso.slice(11, 16);

        logger.info({
            date,
            time,
        }, '🆕 Starting a job search round');

        const { answer, engine } = await runPrompt(date, time, signal);
        const text = createJobSearchRoundMessage(answer, {
            date,
            time,
            engine,
        });
        const failures = await deliverJobSearchRoundReport({
            date,
            time,
            text,
        }, targets);

        if (failures.length > 0) {
            // The other target was still delivered; no retry, the message may already be in Telegram.
            throw new Error(`delivered only in part: ${failures.join('; ')}`);
        }

        logger.info({
            date,
            time,
        }, '✅ Job search round delivered');
    }

    async function notifySafely(text: string): Promise<void> {
        try {
            await notify(text);
        } catch (error) {
            logger.error(error, '❌ Failed to report the job search round to the cluster chat');
        }
    }

    return {
        start: () => {
            if (current !== undefined) {
                return undefined;
            }

            const controller = new AbortController();
            const done = runRound(controller.signal)
                .catch(async (error: unknown) => {
                    // `stop` reports the round that it stopped.
                    if (controller.signal.aborted) {
                        return;
                    }

                    logger.error(error, '❌ The job search round failed');
                    await notifySafely(`⚠️ Failed to run the job search round: ${stringifyUnknownError(error)}`);
                })
                .finally(() => {
                    current = undefined;
                });

            current = {
                controller,
                done,
            };

            return done;
        },
        stop: async () => {
            if (current === undefined) {
                return;
            }

            const { controller, done } = current;

            controller.abort();
            await notifySafely('⚠️ The job search round was stopped by a restart of cluster-helper. The next one starts on schedule, or start it in n8n.');
            await done;
        },
    };
}
