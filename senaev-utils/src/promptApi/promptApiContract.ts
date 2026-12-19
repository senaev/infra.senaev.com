import { isObject } from '../types/Object/Object';
import { isString } from '../utils/String/isString';
import { isUuid, type Uuid } from '../utils/String/Uuid/Uuid';

/**
 * The prompt API of the LLM workspaces: Claude Code and Codex each serve it, and cluster-helper
 * calls it. `POST` runs one prompt and answers when the run ends.
 */
export const PROMPT_API_RUN_PATH = '/run';

export const MAX_PROMPT_LENGTH = 100_000;

export type PromptApiRequest = {
    prompt: string;
    /** The JSON Schema of the answer: the CLI makes the answer match it, and `result` is its JSON text. */
    jsonSchema: Record<string, unknown> | undefined;
    /**
     * The session to add the prompt to as a new turn, instead of a new session: the ID that the CLI
     * gives its session (`$CLAUDE_CODE_SESSION_ID` in Claude Code). Only a UUID, so it cannot be
     * read as an option of the CLI.
     */
    sessionId: Uuid | undefined;
};

export type PromptRunResult = {
    /** The last message of the agent: the answer. */
    result: string;
    isError: boolean;
    durationMs: number;
    numTurns: number;
    /** Only Claude Code reports the cost. */
    costUsd: number | undefined;
};

/** The `signal` stops the run: the process is killed and the promise rejects once it closes. */
export type PromptRunner = (request: PromptApiRequest, signal: AbortSignal) => Promise<PromptRunResult>;

/** The request in a `POST` body, or `undefined` when the body is not a valid request. */
export function parsePromptApiRequest(body: unknown): PromptApiRequest | undefined {
    if (!isObject(body)) {
        return undefined;
    }

    const {
        prompt, jsonSchema, sessionId,
    } = body;
    const isPromptValid = isString(prompt) && prompt.trim() !== '' && prompt.length <= MAX_PROMPT_LENGTH;
    const isSchemaValid = jsonSchema === undefined || isObject(jsonSchema);
    const isSessionIdValid = sessionId === undefined || isUuid(sessionId);

    if (!isPromptValid || !isSchemaValid || !isSessionIdValid) {
        return undefined;
    }

    return {
        prompt,
        jsonSchema,
        sessionId,
    };
}

export const RESUME_SESSION_USAGE = `Usage: resumeSession.ts <session UUID> <message up to ${MAX_PROMPT_LENGTH} characters>`;

/**
 * The request of the resume command of an LLM workspace, from its command line arguments
 * `<session UUID> <message>`, or `undefined` when they are not valid.
 */
export function parseResumeSessionArgs(args: string[]): PromptApiRequest | undefined {
    if (args.length !== 2) {
        return undefined;
    }

    const [
        sessionId,
        message,
    ] = args;

    // Without a session, the message would run in a new session.
    if (!isUuid(sessionId)) {
        return undefined;
    }

    return parsePromptApiRequest({
        prompt: message,
        sessionId,
    });
}
