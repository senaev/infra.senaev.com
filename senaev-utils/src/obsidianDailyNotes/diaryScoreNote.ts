import type {
    Heading, Node, Paragraph, PhrasingContent, RootContent, Table, TableCell,
} from 'mdast';

import { parseMarkdown } from '../obsidianMarkdown/parseMarkdown';

import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from './diaryScores';
import type { DiaryTrackingItemExplanation } from './diaryTrackingItemsMessage';

type Section = { heading: Heading; blocks: RootContent[] };

type Rating = { meaning: TableCell; label: string };

export class DiaryScoreNoteError extends Error {
    public readonly line: number | null;

    public constructor(message: string, node: Node | undefined) {
        super(message);
        this.line = node?.position?.start.line ?? null;
    }
}

function parsedText(node: Heading | Paragraph | PhrasingContent | TableCell): string {
    if ('children' in node) {
        return node.children.map(parsedText).join('');
    }

    if (node.type === 'text' || node.type === 'inlineCode') {
        return node.value;
    }

    return 'alt' in node ? node.alt ?? '' : '';
}

function isNonemptyParagraph(node: RootContent | undefined): boolean {
    return node?.type === 'paragraph' && parsedText(node).trim() !== '';
}

function originalMarkdown(note: string, nodes: readonly Node[]): string {
    const start = nodes[0]?.position?.start.offset;
    const end = nodes[nodes.length - 1]?.position?.end.offset;

    return start === undefined || end === undefined ? '' : note.slice(start, end).trim();
}

function isRatingTable(table: Table, meaningColumn: string): boolean {
    const columns = table.children[0]?.children.map((cell) => parsedText(cell).trim()) ?? [];

    return columns.length === 2 && columns[0] === 'Score' && columns[1] === meaningColumn;
}

function readRatings(table: Table, strict: boolean): Map<number, Rating> {
    const ratings = new Map<number, Rating>();

    function reject(message: string, node: Node): void {
        if (strict) {
            throw new DiaryScoreNoteError(message, node);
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

function readScoreNote(content: string) {
    const note = content.replaceAll('\r\n', '\n');
    const { children } = parseMarkdown(note);
    const blocks = children[0]?.type === 'yaml' ? children.slice(1) : children;
    const sections = new Map<string, Section[]>();
    let section: Section | undefined;

    for (const block of blocks) {
        if (block.type !== 'heading' || block.depth > 2) {
            section?.blocks.push(block);
            continue;
        }

        if (block.depth === 1) {
            section = undefined;
            continue;
        }

        const heading = parsedText(block).trim();
        const matches = sections.get(heading) ?? [];

        section = {
            heading: block,
            blocks: [],
        };
        matches.push(section);
        sections.set(heading, matches);
    }

    return {
        note,
        blocks,
        sections,
    };
}

/** Reads the required sections of a score note, preserving its Markdown and full-file line numbers. */
export function parseDiaryScoreExplanation(content: string): DiaryTrackingItemExplanation {
    const {
        note, blocks, sections,
    } = readScoreNote(content);
    const [title] = blocks;

    if (title?.type !== 'heading' || title.depth !== 1 || parsedText(title).trim() === '') {
        throw new DiaryScoreNoteError('The note must start with a level-one title', title);
    }

    const extraTitle = blocks.slice(1).find((block) => block.type === 'heading' && block.depth === 1);

    if (extraTitle !== undefined) {
        throw new DiaryScoreNoteError('The note must have only one level-one title', extraTitle);
    }

    function requiredSection(heading: string): Section {
        const [
            first,
            duplicate,
        ] = sections.get(heading) ?? [];

        if (first === undefined) {
            throw new DiaryScoreNoteError(`The ${heading} section is missing`, undefined);
        }

        if (duplicate !== undefined) {
            throw new DiaryScoreNoteError(`The ${heading} section appears more than once`, duplicate.heading);
        }

        return first;
    }

    const description = requiredSection('Description');

    if (!description.blocks.some(isNonemptyParagraph)) {
        throw new DiaryScoreNoteError('Description must contain a paragraph', description.heading);
    }

    const question = requiredSection('Key question');

    if (question.blocks.length !== 1 || !isNonemptyParagraph(question.blocks[0])) {
        throw new DiaryScoreNoteError('Key question must contain one paragraph', question.heading);
    }

    const scale = requiredSection('Ratings');
    const [table] = scale.blocks;

    if (scale.blocks.length !== 1 || table?.type !== 'table') {
        throw new DiaryScoreNoteError('Ratings must contain one Markdown table', scale.heading);
    }

    if (!isRatingTable(table, 'Meaning')) {
        throw new DiaryScoreNoteError('The ratings table must have Score and Meaning columns', table.children[0] ?? table);
    }

    const rows = readRatings(table, true);
    const ratings: string[] = [];

    for (let value = DIARY_SCORE_MIN; value <= DIARY_SCORE_MAX; value += 1) {
        const rating = rows.get(value);

        if (rating === undefined) {
            throw new DiaryScoreNoteError(`Rating ${value} is missing`, table.children[0] ?? table);
        }

        const meaning = originalMarkdown(note, rating.meaning.children);

        ratings.push(meaning);
    }

    const guidance = requiredSection('Guidance');
    const hasGuidanceBullet = guidance.blocks.some((block) =>
        block.type === 'list' && block.ordered !== true && block.children.some((item) => item.children.some(isNonemptyParagraph)));

    if (!hasGuidanceBullet) {
        throw new DiaryScoreNoteError('Guidance must contain at least one nonempty bullet', guidance.heading);
    }

    return {
        name: originalMarkdown(note, title.children),
        description: originalMarkdown(note, description.blocks),
        keyQuestion: originalMarkdown(note, question.blocks),
        ratings,
        guidance: originalMarkdown(note, guidance.blocks),
    };
}

/** Plain-text labels for the usable score buttons, including from incomplete or older notes. */
export function readDiaryScoreDescriptions(content: string): Map<number, string> {
    const { blocks, sections } = readScoreNote(content);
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
