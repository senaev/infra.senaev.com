import {
    BinCmdOperator, parse, print,
} from 'sh-syntax/sync';
import { getObjectEntries } from 'senaev-utils/src/utils/Object/getObjectEntries/getObjectEntries';

/** Operator lengths in bytes, by the BinaryCmd operator. */
const OPERATOR_LENGTHS: Record<BinCmdOperator, number> = {
    [BinCmdOperator.AndStmt]: 2,
    [BinCmdOperator.OrStmt]: 2,
    [BinCmdOperator.Pipe]: 1,
    [BinCmdOperator.PipeAll]: 2,
};

/** Statements that do not start a line: the condition of `if` and `while`, and the sides of `|`. */
const NOT_LIST_KEYS = new Set([
    'cond',
    'x',
    'y',
]);

const NEWLINE = 0x0A;
const SPACE = 0x20;
const TAB = 0x09;

/**
 * The command as shown in the Telegram approval message, formatted with shfmt so that it reads on
 * a phone: every statement, including loop and condition bodies, and every `|`, `&&` and `||`
 * start a new line. Statements inside `$(...)` and `<(...)` stay on one line.
 *
 * Only the shown copy is formatted: the node runs the original command. The formatted text is
 * shown only when it parses to the same syntax tree as the original, apart from positions;
 * otherwise, and when the command does not parse, the original is shown.
 */
export function formatCommandForDisplay(command: string): string {
    try {
        const lineStarts: number[] = [];
        const syntaxTree = parse(command);

        collectLineStarts(syntaxTree, '', lineStarts);

        const splitCommand = splitAtOffsets(command, lineStarts);
        const formatted = print(splitCommand, {
            binaryNextLine: true,
            indent: 2,
        }).trimEnd();

        if (programKey(formatted) === programKey(command)) {
            return formatted;
        }

        return command;
    } catch {
        return command;
    }
}

/** The syntax tree of a command without positions, so that only the layout can differ. */
function programKey(command: string): string {
    const syntaxTree = parse(command);

    return JSON.stringify(syntaxTree, (key, value: unknown) => {
        if (key === 'start' || key === 'end' || isPosition(value)) {
            return undefined;
        }

        return value;
    });
}

function isPosition(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    return 'offset' in value && 'line' in value && 'column' in value;
}

/**
 * Byte offsets where a new line can start without changing the program: before each statement of
 * a list, such as the body of a loop, and right after each command operator. Not before the
 * condition of `if` and `while`, and not inside command and process substitutions.
 */
function collectLineStarts(node: unknown, key: string, lineStarts: number[]): void {
    if (Array.isArray(node)) {
        for (const child of node) {
            collectLineStarts(child, key, lineStarts);
        }

        return;
    }

    if (typeof node !== 'object' || node === null) {
        return;
    }

    const record = node as Record<string, unknown>;

    if (record['type'] === 'CmdSubst' || record['type'] === 'ProcSubst') {
        return;
    }

    // The sides of `a | b` are statements too: `a` starts where its parent does, `b` after `|`.
    const isListStatement = record['type'] === 'Stmt' && !NOT_LIST_KEYS.has(key);

    if (isListStatement) {
        const { position } = record as { position: { offset: number } };

        lineStarts.push(position.offset);
    }

    if (record['type'] === 'BinaryCmd') {
        const { opPos, op } = record as { opPos: { offset: number }; op: BinCmdOperator };

        lineStarts.push(opPos.offset + OPERATOR_LENGTHS[op]);
    }

    for (const [
        childKey,
        child,
    ] of getObjectEntries(record)) {
        collectLineStarts(child, childKey, lineStarts);
    }
}

/**
 * Inserts a newline at each byte offset inside the text, except where a line already starts, so
 * that no blank lines are added.
 */
function splitAtOffsets(text: string, offsets: number[]): string {
    const bytes = Buffer.from(text, 'utf8');
    const sortedOffsets = [...new Set(offsets)]
        .filter((offset) => offset > 0 && offset < bytes.length && !startsLine(bytes, offset))
        .sort((a, b) => a - b);
    const parts: string[] = [];
    let start = 0;

    for (const offset of sortedOffsets) {
        const part = bytes.subarray(start, offset).toString('utf8');

        parts.push(part);
        start = offset;
    }

    const lastPart = bytes.subarray(start).toString('utf8');

    parts.push(lastPart);

    return parts.join('\n');
}

/** Whether only spaces and tabs are between the previous newline and the offset. */
function startsLine(bytes: Buffer, offset: number): boolean {
    for (let index = offset - 1; index >= 0; index--) {
        const byte = bytes[index];

        if (byte === NEWLINE) {
            return true;
        }

        if (byte !== SPACE && byte !== TAB) {
            return false;
        }
    }

    return true;
}
