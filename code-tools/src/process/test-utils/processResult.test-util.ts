import type { ProcessResult } from '../runProcess';

/** What runProcess resolves with: a successful run with no output, unless overridden. */
export function processResult(result: Partial<ProcessResult> = {}): ProcessResult {
    return {
        exitCode: 0,
        signal: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        outputTruncated: false,
        durationMs: 1,
        ...result,
    };
}

export type RipgrepLine = {
    path: string;
    line: number;
    text: string;
    /** A context line when false. */
    isMatch?: boolean;
    /** Where the first match starts in the line. */
    start?: number;
};

/** The `rg --json` events for these lines, as ripgrep prints them: paths start with "./". */
export function ripgrepJson(lines: readonly RipgrepLine[]): string {
    return lines.map(({
        path, line, text, isMatch = true, start = 0,
    }) => JSON.stringify({
        type: isMatch ? 'match' : 'context',
        data: {
            path: { text: `./${path}` },
            lines: { text: `${text}\n` },
            line_number: line,
            submatches: isMatch ? [{ start }] : [],
        },
    })).join('\n');
}
