import type {
    Heading, Node, Paragraph, PhrasingContent, RootContent, Table, TableCell,
} from 'mdast';

import { parseMarkdown } from '../obsidianMarkdown/parseMarkdown';

import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from './diaryScores';
import type { DiaryTrackingItemExplanation } from './diaryTrackingItemsMessage';

type ValidationIssue = { message: string; line: number | null };

type Section = { heading: Heading; blocks: RootContent[] };

type ParseResult = { explanation: DiaryTrackingItemExplanation } | { issues: ValidationIssue[] };

type Rating = DiaryTrackingItemExplanation['ratings'][number] & { label: string };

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

function addIssue(issues: ValidationIssue[], message: string, node: Node | undefined): void {
    issues.push({
        message,
        line: node?.position?.start.line ?? null,
    });
}

function isRatingTable(table: Table, meaningColumn: string): boolean {
    const columns = table.children[0]?.children.map((cell) => parsedText(cell).trim()) ?? [];

    return columns.length === 2 && columns[0] === 'Score' && columns[1] === meaningColumn;
}

function readRatings({
    note, table, issues,
}: {
    note: string;
    table: Table;
    issues: ValidationIssue[];
}): Rating[] {
    const [
        header,
        ...rows
    ] = table.children;
    const seen = new Set<number>();
    const ratings = new Map<number, Rating>();

    for (const row of rows) {
        const [
            score,
            meaning,
        ] = row.children;

        if (row.children.length !== 2 || score === undefined || meaning === undefined) {
            addIssue(issues, 'A rating row must have exactly two cells', row);
            continue;
        }

        const scoreText = parsedText(score).trim();
        const value = Number(scoreText);
        const inRange = value >= DIARY_SCORE_MIN && value <= DIARY_SCORE_MAX;

        if (!Number.isInteger(value) || String(value) !== scoreText || !inRange) {
            addIssue(issues, `A rating must be a whole number from ${DIARY_SCORE_MIN} to ${DIARY_SCORE_MAX}`, row);
            continue;
        }

        if (seen.has(value)) {
            addIssue(issues, `Rating ${value} appears more than once`, row);
            if (ratings.has(value)) {
                continue;
            }
        }

        seen.add(value);
        const label = parsedText(meaning).trim();

        if (label === '') {
            addIssue(issues, `Rating ${value} has no meaning`, row);
            continue;
        }

        ratings.set(value, {
            value,
            description: originalMarkdown(note, meaning.children),
            label,
        });
    }

    for (let value = DIARY_SCORE_MIN; value <= DIARY_SCORE_MAX; value += 1) {
        if (!seen.has(value)) {
            addIssue(issues, `Rating ${value} is missing`, header ?? table);
        }
    }

    return [...ratings.values()].sort((left, right) => left.value - right.value);
}

function readScoreNote(content: string) {
    const note = content.replaceAll('\r\n', '\n');
    const { children } = parseMarkdown(note);
    const blocks = children[0]?.type === 'yaml' ? children.slice(1) : children;
    const [firstBlock] = blocks;
    const title = firstBlock?.type === 'heading' && firstBlock.depth === 1 ? firstBlock : undefined;
    const issues: ValidationIssue[] = [];

    if (title === undefined || parsedText(title).trim() === '') {
        addIssue(issues, 'The note must start with a level-one title', firstBlock);
    }

    const headings = blocks.flatMap((block, index) => block.type === 'heading' && block.depth < 3
        ? [
            {
                block,
                index,
            },
        ]
        : []);
    const sections = new Map<string, Section[]>();

    for (const [
        index,
        { block, index: start },
    ] of headings.entries()) {
        if (block.depth === 1) {
            if (start !== 0) {
                addIssue(issues, 'The note must have only one level-one title', block);
            }

            continue;
        }

        const heading = parsedText(block).trim();
        const matches = sections.get(heading) ?? [];

        matches.push({
            heading: block,
            blocks: blocks.slice(start + 1, headings[index + 1]?.index),
        });
        sections.set(heading, matches);
    }

    function requiredSection(heading: string): Section | undefined {
        const [
            first,
            duplicate,
        ] = sections.get(heading) ?? [];

        if (first === undefined) {
            addIssue(issues, `The ${heading} section is missing`, undefined);
        } else if (duplicate !== undefined) {
            addIssue(issues, `The ${heading} section appears more than once`, duplicate.heading);
        }

        return first;
    }

    const description = requiredSection('Description');
    const question = requiredSection('Key question');
    const scale = requiredSection('Ratings');
    const guidance = requiredSection('Guidance');

    if (description !== undefined && !description.blocks.some(isNonemptyParagraph)) {
        addIssue(issues, 'Description must contain a paragraph', description.heading);
    }

    if (question !== undefined && (question.blocks.length !== 1 || !isNonemptyParagraph(question.blocks[0]))) {
        addIssue(issues, 'Key question must contain one paragraph', question.heading);
    }

    const hasGuidanceBullet = guidance?.blocks.some((block) =>
        block.type === 'list' && block.ordered !== true && block.children.some((item) => item.children.some(isNonemptyParagraph)));

    if (guidance !== undefined && !hasGuidanceBullet) {
        addIssue(issues, 'Guidance must contain at least one nonempty bullet', guidance.heading);
    }

    const table = scale?.blocks.find((block) => block.type === 'table');
    let ratings: Rating[] = [];

    if (scale === undefined) {
        // The plugin can still label scores for notes written before the Ratings section was introduced.
        const legacyTable = blocks.filter((block) => block.type === 'table')
            .find((candidate) => isRatingTable(candidate, 'Meaning') || isRatingTable(candidate, 'Description'));

        if (legacyTable !== undefined) {
            ratings = readRatings({
                note,
                table: legacyTable,
                issues: [],
            });
        }
    } else if (table === undefined || scale.blocks.length !== 1) {
        addIssue(issues, 'Ratings must contain one Markdown table', scale.heading);
    }

    if (table !== undefined) {
        if (!isRatingTable(table, 'Meaning')) {
            addIssue(issues, 'The ratings table must have Score and Meaning columns', table.children[0] ?? table);
        }

        ratings = readRatings({
            note,
            table,
            issues,
        });
    }

    return {
        name: originalMarkdown(note, title?.children ?? []),
        description: originalMarkdown(note, description?.blocks ?? []),
        keyQuestion: originalMarkdown(note, question?.blocks ?? []),
        ratings,
        guidance: originalMarkdown(note, guidance?.blocks ?? []),
        issues,
    };
}

/** Reads the required sections of a score note, preserving its Markdown and full-file line numbers. */
export function parseDiaryScoreExplanation(content: string): ParseResult {
    const {
        ratings, issues, ...sections
    } = readScoreNote(content);

    if (issues.length > 0) {
        return { issues };
    }

    return {
        explanation: {
            ...sections,
            ratings: ratings.map(({ value, description }) => {
                return {
                    value,
                    description,
                };
            }),
        },
    };
}

/** Plain-text labels for the usable score buttons, including from incomplete or older notes. */
export function readDiaryScoreDescriptions(content: string): Map<number, string> {
    const { ratings } = readScoreNote(content);

    return new Map(ratings.map(({ value, label }) => [
        value,
        label,
    ]));
}
