import type {
    Node, Table, TableCell,
} from 'mdast';

import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from './diaryScores';
import type { DiaryTrackingItemExplanation } from './diaryTrackingItemsMessage';
import {
    DiaryTrackingNoteError, isNonemptyParagraph, originalMarkdown, parsedText, readOneParagraphSection,
    readRequiredSection, readTrackingNote, readTrackingNoteTitle,
} from './diaryTrackingNote';

type Rating = { meaning: TableCell; label: string };

function isRatingTable(table: Table, meaningColumn: string): boolean {
    const columns = table.children[0]?.children.map((cell) => parsedText(cell).trim()) ?? [];

    return columns.length === 2 && columns[0] === 'Score' && columns[1] === meaningColumn;
}

function readRatings(table: Table, strict: boolean): Map<number, Rating> {
    const ratings = new Map<number, Rating>();

    function reject(message: string, node: Node): void {
        if (strict) {
            throw new DiaryTrackingNoteError(message, node);
        }
    }

    for (const row of table.children.slice(1)) {
        const [
            score,
            meaning,
        ] = row.children;

        if (row.children.length !== 2 || score === undefined || meaning === undefined) {
            reject('A rating row must have exactly two cells', row);
            continue;
        }

        const scoreText = parsedText(score).trim();
        const value = Number(scoreText);
        const inRange = value >= DIARY_SCORE_MIN && value <= DIARY_SCORE_MAX;

        if (!Number.isInteger(value) || String(value) !== scoreText || !inRange) {
            reject(`A rating must be a whole number from ${DIARY_SCORE_MIN} to ${DIARY_SCORE_MAX}`, row);
            continue;
        }

        if (ratings.has(value)) {
            reject(`Rating ${value} appears more than once`, row);
            continue;
        }

        const label = parsedText(meaning).trim();

        if (label === '') {
            reject(`Rating ${value} has no meaning`, row);
            continue;
        }

        ratings.set(value, {
            meaning,
            label,
        });
    }

    return ratings;
}

/** Reads the required sections of a score note, preserving its Markdown and full-file line numbers. */
export function parseDiaryScoreExplanation(content: string): DiaryTrackingItemExplanation {
    const trackingNote = readTrackingNote(content);
    const { note } = trackingNote;
    const name = readTrackingNoteTitle(trackingNote);
    const description = readRequiredSection(trackingNote, 'Description');

    if (!description.blocks.some(isNonemptyParagraph)) {
        throw new DiaryTrackingNoteError('Description must contain a paragraph', description.heading);
    }

    const keyQuestion = readOneParagraphSection(trackingNote, 'Key question');
    const scale = readRequiredSection(trackingNote, 'Ratings');
    const [table] = scale.blocks;

    if (scale.blocks.length !== 1 || table?.type !== 'table') {
        throw new DiaryTrackingNoteError('Ratings must contain one Markdown table', scale.heading);
    }

    if (!isRatingTable(table, 'Meaning')) {
        throw new DiaryTrackingNoteError('The ratings table must have Score and Meaning columns', table.children[0] ?? table);
    }

    const rows = readRatings(table, true);
    const ratings: string[] = [];

    for (let value = DIARY_SCORE_MIN; value <= DIARY_SCORE_MAX; value += 1) {
        const rating = rows.get(value);

        if (rating === undefined) {
            throw new DiaryTrackingNoteError(`Rating ${value} is missing`, table.children[0] ?? table);
        }

        const meaning = originalMarkdown(note, rating.meaning.children);

        ratings.push(meaning);
    }

    const guidance = readRequiredSection(trackingNote, 'Guidance');
    const hasGuidanceBullet = guidance.blocks.some((block) =>
        block.type === 'list' && block.ordered !== true && block.children.some((item) => item.children.some(isNonemptyParagraph)));

    if (!hasGuidanceBullet) {
        throw new DiaryTrackingNoteError('Guidance must contain at least one nonempty bullet', guidance.heading);
    }

    return {
        name,
        description: originalMarkdown(note, description.blocks),
        keyQuestion,
        ratings,
        guidance: originalMarkdown(note, guidance.blocks),
    };
}

/** Plain-text labels for the usable score buttons, including from incomplete or older notes. */
export function readDiaryScoreDescriptions(content: string): Map<number, string> {
    const { blocks, sections } = readTrackingNote(content);
    const scale = sections.get('Ratings')?.[0];
    const table = scale === undefined
        ? blocks.filter((block) => block.type === 'table')
            .find((candidate) => isRatingTable(candidate, 'Meaning') || isRatingTable(candidate, 'Description'))
        : scale.blocks.find((block) => block.type === 'table');
    const descriptions = new Map<number, string>();

    if (table === undefined) {
        return descriptions;
    }

    for (const [
        value,
        { label },
    ] of readRatings(table, false)) {
        descriptions.set(value, label);
    }

    return descriptions;
}
