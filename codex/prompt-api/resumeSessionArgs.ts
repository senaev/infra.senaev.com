import { MAX_PROMPT_LENGTH } from 'senaev-utils/src/promptApi/promptApiContract';

export type ResumeSessionRequest = {
    /** The UUID of the session. */
    sessionId: string;
    /** The text of the new turn. */
    message: string;
};

export const RESUME_SESSION_USAGE = `Usage: resumeSession.ts <session UUID> <message up to ${MAX_PROMPT_LENGTH} characters>`;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The request in the command line arguments, or `undefined` when they are not valid. Only a UUID
 * is accepted as the session, so it cannot be read as an option of the CLI.
 */
export function parseResumeSessionArgs(args: string[]): ResumeSessionRequest | undefined {
    const [
        sessionId,
        message,
    ] = args;

    if (args.length !== 2 || sessionId === undefined || message === undefined) {
        return undefined;
    }

    const isSessionIdValid = UUID_PATTERN.test(sessionId);
    const isMessageValid = message.trim() !== '' && message.length <= MAX_PROMPT_LENGTH;

    if (!isSessionIdValid || !isMessageValid) {
        return undefined;
    }

    return {
        sessionId,
        message,
    };
}
