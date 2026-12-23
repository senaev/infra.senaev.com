import { CommandError, type CommandErrorCode } from './CommandError';

export function isCommandErrorWithCode(error: unknown, code: CommandErrorCode): error is CommandError {
    return error instanceof CommandError && error.code === code;
}
