import {
    DIARY_SCORE_MAX, DIARY_SCORE_MIN, readDiaryScoreDescriptions,
} from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import type { DiaryTrackingItemExplanation } from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import { parseMarkdown } from 'senaev-utils/src/obsidianMarkdown/parseMarkdown';
import { stripFrontmatter } from 'senaev-utils/src/obsidianNotes/stripFrontmatter';

export function parseDiaryScoreExplanation(note: string, noteName: string): DiaryTrackingItemExplanation | undefined {
    const normalizedNote = note.replaceAll('\r\n', '\n');
    const { body } = stripFrontmatter(normalizedNote);
    const { children } = parseMarkdown(body);
    const first = children[0];
    const heading = first?.type === 'heading' && first.depth === 1 ? first : undefined;
    const nameStart = heading?.children[0]?.position?.start.offset;
    const nameEnd = heading?.children.at(-1)?.position?.end.offset;
    const name = nameStart === undefined || nameEnd === undefined ? noteName : body.slice(nameStart, nameEnd);
    const descriptionStart = heading?.position?.end.offset ?? 0;

    for (const block of children) {
        const start = block.position?.start.offset;
        const end = block.position?.end.offset;

        if (block.type !== 'table' || start === undefined || end === undefined) {
            continue;
        }

        const table = body.slice(start, end);
        const descriptions = readDiaryScoreDescriptions(table);
        const ratings = Array.from(descriptions, ([
            value,
            description,
        ]) => {
            return {
                value,
                description,
            };
        }).filter(({ value }) => value >= DIARY_SCORE_MIN && value <= DIARY_SCORE_MAX);

        if (ratings.length > 0) {
            return {
                name,
                description: body.slice(descriptionStart, start).trim(),
                ratings,
                guidance: body.slice(end).trim(),
            };
        }
    }

    const description = body.slice(descriptionStart).trim();

    if (description === '') {
        return undefined;
    }

    return {
        name,
        description,
        ratings: [],
        guidance: '',
    };
}
