import type {
    Heading, Node, RootContent,
} from 'mdast';
import { DIARY_SCORE_MAX, DIARY_SCORE_MIN } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import type { DiaryTrackingItemExplanation } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import { parseMarkdown } from 'senaev-utils/src/obsidianMarkdown/parseMarkdown';

type ValidationIssue = { message: string; line: number | null };

type Section = { heading: Heading; blocks: RootContent[] };

type ParseResult = { explanation: DiaryTrackingItemExplanation } | { issues: ValidationIssue[] };

function sourceText(note: string, nodes: readonly Node[]): string {
    const start = nodes[0]?.position?.start.offset;
    const end = nodes.at(-1)?.position?.end.offset;

    return start === undefined || end === undefined ? '' : note.slice(start, end).trim();
}

function addIssue(issues: ValidationIssue[], message: string, node: Node | undefined): void {
    issues.push({
        message,
        line: node?.position?.start.line ?? null,
    });
}

function readRatings({
    note, section, issues,
}: {
    note: string;
    section: Section;
    issues: ValidationIssue[];
}): DiaryTrackingItemExplanation['ratings'] {
    const [table] = section.blocks;

    if (section.blocks.length !== 1 || table?.type !== 'table') {
        addIssue(issues, 'Ratings must contain one Markdown table', section.heading);

        return [];
    }

    const [
        header,
        ...rows
    ] = table.children;
    const columns = header?.children.map((cell) => sourceText(note, cell.children));

    if (columns?.length !== 2 || columns[0] !== 'Score' || columns[1] !== 'Meaning') {
        addIssue(issues, 'The ratings table must have Score and Meaning columns', header ?? table);
    }

    const seen = new Set<number>();
    const ratings: DiaryTrackingItemExplanation['ratings'] = [];

    for (const row of rows) {
        const [
            score,
            meaning,
        ] = row.children;

        if (row.children.length !== 2 || score === undefined || meaning === undefined) {
            addIssue(issues, 'A rating row must have exactly two cells', row);
            continue;
        }

        const scoreText = sourceText(note, score.children);
        const value = Number(scoreText);
        const inRange = value >= DIARY_SCORE_MIN && value <= DIARY_SCORE_MAX;

        if (!Number.isInteger(value) || String(value) !== scoreText || !inRange) {
            addIssue(issues, `A rating must be a whole number from ${DIARY_SCORE_MIN} to ${DIARY_SCORE_MAX}`, row);
            continue;
        }

        if (seen.has(value)) {
            addIssue(issues, `Rating ${value} appears more than once`, row);
            continue;
        }

        seen.add(value);
        const description = sourceText(note, meaning.children);

        if (description === '') {
            addIssue(issues, `Rating ${value} has no meaning`, row);
            continue;
        }

        ratings.push({
            value,
            description,
        });
    }

    for (let value = DIARY_SCORE_MIN; value <= DIARY_SCORE_MAX; value += 1) {
        if (!seen.has(value)) {
            addIssue(issues, `Rating ${value} is missing`, header ?? table);
        }
    }

    return ratings.sort((left, right) => left.value - right.value);
}

/** Reads the required sections of a score note, preserving its Markdown and full-file line numbers. */
export function parseDiaryScoreExplanation(content: string): ParseResult {
    const note = content.replaceAll('\r\n', '\n');
    const { children } = parseMarkdown(note);
    const blocks = children[0]?.type === 'yaml' ? children.slice(1) : children;
    const [title] = blocks;
    const issues: ValidationIssue[] = [];
    const name = title?.type === 'heading' && title.depth === 1 ? sourceText(note, title.children) : '';

    if (name === '') {
        addIssue(issues, 'The note must start with a level-one title', title);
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

        const heading = sourceText(note, block.children);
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

    if (description !== undefined && !description.blocks.some((block) => block.type === 'paragraph')) {
        addIssue(issues, 'Description must contain a paragraph', description.heading);
    }

    if (question !== undefined && (question.blocks.length !== 1 || question.blocks[0]?.type !== 'paragraph')) {
        addIssue(issues, 'Key question must contain one paragraph', question.heading);
    }

    const hasGuidanceBullet = guidance?.blocks.some((block) =>
        block.type === 'list' && block.ordered !== true && block.children.some((item) => item.children.some((child) => child.type === 'paragraph')));

    if (guidance !== undefined && !hasGuidanceBullet) {
        addIssue(issues, 'Guidance must contain at least one nonempty bullet', guidance.heading);
    }

    const ratings = scale === undefined
        ? []
        : readRatings({
            note,
            section: scale,
            issues,
        });

    if (issues.length > 0) {
        return { issues };
    }

    return {
        explanation: {
            name,
            description: sourceText(note, description?.blocks ?? []),
            keyQuestion: sourceText(note, question?.blocks ?? []),
            ratings,
            guidance: sourceText(note, guidance?.blocks ?? []),
        },
    };
}
