import { isBoolean } from '../types/Boolean';
import { isObject } from '../types/Object/Object';
import { isString } from '../utils/String/isString';
import { isUuid, type Uuid } from '../utils/String/Uuid/Uuid';
import type { JsonObject } from '../types/Object/JsonObject';

/**
 * The prompt API of the LLM workspaces: Claude Code and Codex each serve it, and cluster-helper
 * calls it. `POST` runs one prompt and answers when the run ends.
 */
export const PROMPT_API_RUN_PATH = '/run';

export const MAX_PROMPT_LENGTH = 100_000;

/** The reasoning effort levels that both `claude --effort` and Codex `model_reasoning_effort` take. */
export const PROMPT_REASONING_EFFORTS = [
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
] as const;

export type PromptReasoningEffort = typeof PROMPT_REASONING_EFFORTS[number];

/**
 * A model name or alias, such as `haiku` or `claude-haiku-4-5[1m]`. It goes to the command line
 * as one argument; the first character is not `-`, so it is never read as an option.
 */
const MODEL_PATTERN = /^[\w.[\]][\w.:/[\]-]*$/;

function isModel(value: unknown): value is string {
    return isString(value) && MODEL_PATTERN.test(value);
}

function isReasoningEffort(value: unknown): value is PromptReasoningEffort {
    return PROMPT_REASONING_EFFORTS.some((effort) => effort === value);
}

export type PromptApiRequest = {
    prompt: string;
    /** The JSON Schema of the answer: the CLI makes the answer match it, and `result` is its JSON text. */
    jsonSchema: JsonObject | undefined;
    /**
     * The session to add the prompt to as a new turn, instead of a new session: the ID that the CLI
     * gives its session (`$CLAUDE_CODE_SESSION_ID` in Claude Code). Only a UUID, so it cannot be
     * read as an option of the CLI.
     */
    sessionId: Uuid | undefined;
    /** The model of the run instead of the model of the container. */
    model: string | undefined;
    /** The reasoning effort of the run instead of the effort of the container. */
    reasoningEffort: PromptReasoningEffort | undefined;
    /**
     * `false` when the prompt only needs an answer: the run gets no tools, MCP servers or
     * connectors. For a prompt with text from outside, such as a Telegram message.
     */
    toolsEnabled: boolean;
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
        prompt, jsonSchema, sessionId, model, reasoningEffort, toolsEnabled,
    } = body;
    const isPromptValid = isString(prompt) && prompt.trim() !== '' && prompt.length <= MAX_PROMPT_LENGTH;
    const isSchemaValid = jsonSchema === undefined || isObject(jsonSchema);
    const isSessionIdValid = sessionId === undefined || isUuid(sessionId);
    const isModelValid = model === undefined || isModel(model);
    const isReasoningEffortValid = reasoningEffort === undefined || isReasoningEffort(reasoningEffort);
    const isToolsEnabledValid = toolsEnabled === undefined || isBoolean(toolsEnabled);

    if (!isPromptValid || !isSchemaValid || !isSessionIdValid) {
        return undefined;
    }

    if (!isModelValid || !isReasoningEffortValid || !isToolsEnabledValid) {
        return undefined;
    }

    return {
        prompt,
        jsonSchema,
        sessionId,
        model,
        reasoningEffort,
        toolsEnabled: toolsEnabled ?? true,
    };
}
