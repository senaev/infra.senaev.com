import { diff3Merge, diffComm } from 'node-diff3';

import type { UnsignedInteger } from '../types/Number/UnsignedInteger';

type ThreeVersions<T> = {
    base: T;
    local: T;
    server: T;
};

type MergedLines = {
    lines: string[];
    linesKeptTwice: UnsignedInteger;
};

/** Common lines once, and all different lines of both sides, the server ones first. */
function keepLinesOfBoth(local: string[], server: string[]): MergedLines {
    const lines: string[] = [];
    let linesKeptTwice = 0;

    for (const {
        common, buffer1, buffer2,
    } of diffComm(server, local)) {
        if (common) {
            lines.push(...common);
            continue;
        }

        lines.push(...buffer1, ...buffer2);
        linesKeptTwice += Math.min(buffer1.length, buffer2.length);
    }

    return {
        lines,
        linesKeptTwice,
    };
}

/** The spaces are items too, so that the joined items give the same line. */
function splitWords(line: string): string[] {
    return line.split(/(\s+)/);
}

/** One line when the sides changed different words, otherwise both lines. */
function mergeLine({
    base, local, server,
}: ThreeVersions<string>): MergedLines {
    const localWords = splitWords(local);
    const baseWords = splitWords(base);
    const serverWords = splitWords(server);
    const words: string[] = [];

    for (const { ok } of diff3Merge(localWords, baseWords, serverWords)) {
        if (!ok) {
            return {
                lines: [
                    server,
                    local,
                ],
                linesKeptTwice: 1,
            };
        }

        words.push(...ok);
    }

    const line = words.join('');

    return {
        lines: [line],
        linesKeptTwice: 0,
    };
}

function mergeChangedLines({
    base, local, server,
}: ThreeVersions<string[]>): MergedLines {
    // Only with equal numbers it is known which lines are versions of each other.
    if (base.length !== local.length || base.length !== server.length) {
        return keepLinesOfBoth(local, server);
    }

    const lines: string[] = [];
    let linesKeptTwice = 0;

    for (const [
        index,
        baseLine,
    ] of base.entries()) {
        const merged = mergeLine({
            base: baseLine,
            local: local[index] ?? '',
            server: server[index] ?? '',
        });

        lines.push(...merged.lines);
        linesKeptTwice += merged.linesKeptTwice;
    }

    return {
        lines,
        linesKeptTwice,
    };
}

export type MergedText = {
    text: string;
    /** Lines that stayed in both versions, so the user has to clean up. */
    linesKeptTwice: UnsignedInteger;
};

/**
 * Merges two versions of a note or a plain text so that no added or changed text is lost: `diff3` by lines, then by words.
 * When both sides changed the same words, both lines stay.
 */
export function mergeTexts({
    baseText, localText, serverText,
}: {
    /** The last synced version. Empty when there is none, i.e. both sides created the file. */
    baseText: string;
    localText: string;
    serverText: string;
}): MergedText {
    if (localText === '' || serverText === '') {
        return {
            text: localText || serverText,
            linesKeptTwice: 0,
        };
    }

    const localLines = localText.split('\n');
    const baseLines = baseText === '' ? [] : baseText.split('\n');
    const serverLines = serverText.split('\n');
    const lines: string[] = [];
    let linesKeptTwice = 0;

    for (const { ok, conflict } of diff3Merge(localLines, baseLines, serverLines)) {
        if (ok) {
            lines.push(...ok);
        }

        if (conflict) {
            const merged = mergeChangedLines({
                base: conflict.o,
                local: conflict.a,
                server: conflict.b,
            });
            const areOnlyAddedLines = baseText !== '' && conflict.o.length === 0;

            lines.push(...merged.lines);
            linesKeptTwice += areOnlyAddedLines ? 0 : merged.linesKeptTwice;
        }
    }

    return {
        text: lines.join('\n'),
        linesKeptTwice,
    };
}
