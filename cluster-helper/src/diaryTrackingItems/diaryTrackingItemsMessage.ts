import type { Integer } from 'senaev-utils/src/types/Number/Integer';
import type { DateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import {
    DIARY_SCORE_MAX, DIARY_SCORE_MIN, diaryScoreProperty,
} from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import type {
    DiaryTrackingItemExplanation, DiaryTrackingItemState, DiaryTrackingItemsState,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import { telegramBold } from 'senaev-utils/src/utils/TelegramApi/formatTelegramMarkdown/formatTelegramMarkdown';
import type { InlineKeyboardButton, InlineKeyboardMarkup } from 'senaev-utils/src/utils/TelegramApi/types';

export const DIARY_TRACKING_ITEM_CALLBACK_PREFIX = 'diary-tracking-item:';

/** Telegram limits `callback_data` to 64 bytes. */
const MAX_CALLBACK_DATA_BYTES = 64;

/** Telegram shows at most 8 buttons in a row, so the 11 values take two rows. */
const VALUES_PER_ROW = 6;

/** `diary_score-mood` gives `mood`, which keeps the button data short. */
const SCORE_PROPERTY_PREFIX = diaryScoreProperty('');

/** Stands in the button data for the value of a button that clears its score. */
const CLEAR_VALUE = '-';

/** The emoji that a score name can start with, e.g. `🙂 Mood`. */
const LEADING_EMOJI = /^\p{Extended_Pictographic}\S*\s+/u;

export type DiaryTrackingItemButtonPress =
    /** A value of an empty score, or `null`: the button of a set score, which clears it. */
    | { kind: 'value'; date: DateString; id: string; value: Integer | null }
    /** The button with the name of an empty score, above its values. */
    | { kind: 'name'; date: DateString; id: string };

function callbackData(parts: readonly (string | number)[]): string {
    const data = `${DIARY_TRACKING_ITEM_CALLBACK_PREFIX}${parts.join(':')}`;

    if (Buffer.byteLength(data) > MAX_CALLBACK_DATA_BYTES) {
        throw new Error(`The button data "${data}" is longer than ${MAX_CALLBACK_DATA_BYTES} bytes`);
    }

    return data;
}

function scoreName(id: string): string {
    return id.startsWith(SCORE_PROPERTY_PREFIX) ? id.slice(SCORE_PROPERTY_PREFIX.length) : id;
}

function scoreButtons(date: DateString, score: DiaryTrackingItemState): InlineKeyboardButton[][] {
    const name = scoreName(score.id);

    if (score.value !== null) {
        const label = score.name.replace(LEADING_EMOJI, '');

        return [
            [
                {
                    text: `✅ ${label}: ${score.value}/${DIARY_SCORE_MAX}`,
                    callback_data: callbackData([
                        date,
                        name,
                        CLEAR_VALUE,
                    ]),
                },
            ],
        ];
    }

    const values = Array.from({ length: DIARY_SCORE_MAX - DIARY_SCORE_MIN + 1 }, (_, index) => DIARY_SCORE_MIN + index);
    const rows: InlineKeyboardButton[][] = [
        [
            {
                text: score.name,
                callback_data: callbackData([
                    date,
                    name,
                ]),
            },
        ],
    ];

    for (let start = 0; start < values.length; start += VALUES_PER_ROW) {
        const rowValues = values.slice(start, start + VALUES_PER_ROW);
        const row = rowValues.map((value): InlineKeyboardButton => {
            return {
                text: String(value),
                callback_data: callbackData([
                    date,
                    name,
                    value,
                ]),
            };
        });

        rows.push(row);
    }

    return rows;
}

/** The empty scores of `state`, the ones the message asks for. */
export function emptyDiaryTrackingItems(state: DiaryTrackingItemsState): DiaryTrackingItemState[] {
    return state.items.filter((score) => score.value === null);
}

function formatScoreExplanation({
    name, description, keyQuestion, ratings, guidance,
}: DiaryTrackingItemExplanation): string {
    const ratingRows = ratings.map((meaning, score) => `| ${score} | ${meaning} |`);
    const scale = [
        '| Score | Meaning |',
        '| --- | --- |',
        ...ratingRows,
    ].join('\n');

    return [
        `# ${name}`,
        description,
        keyQuestion ? `**Key question:** ${keyQuestion}` : '',
        ratings.length === 0 ? '' : scale,
        keyQuestion && guidance ? `## Guidance\n\n${guidance}` : guidance,
    ].filter((section) => section !== '').join('\n\n');
}

/** The dated prompt and the keyboard: the values of each empty score and one button for each set score. */
export function formatDiaryTrackingItemsMessage(
    state: DiaryTrackingItemsState,
    explanation: DiaryTrackingItemExplanation | undefined
): { text: string; replyMarkup: InlineKeyboardMarkup } {
    const heading = telegramBold(`Diary tracking, ${state.date}:`);

    return {
        text: explanation === undefined ? heading : `${heading}\n\n${formatScoreExplanation(explanation)}`,
        replyMarkup: { inline_keyboard: state.items.flatMap((score) => scoreButtons(state.date, score)) },
    };
}

/** Whether the button belongs to a diary tracking items message. */
export function isDiaryTrackingItemButton(data: string | undefined): data is string {
    return data?.startsWith(DIARY_TRACKING_ITEM_CALLBACK_PREFIX) === true;
}

/** The pressed button of a diary tracking items message, or `undefined` for another or a malformed button. */
export function parseDiaryTrackingItemButton(data: string | undefined): DiaryTrackingItemButtonPress | undefined {
    if (!isDiaryTrackingItemButton(data)) {
        return undefined;
    }

    const [
        date,
        name,
        value,
        ...rest
    ] = data.slice(DIARY_TRACKING_ITEM_CALLBACK_PREFIX.length).split(':');

    if (date === undefined || rest.length > 0) {
        return undefined;
    }

    if (name === undefined || name === '') {
        return undefined;
    }

    const id = diaryScoreProperty(name);

    if (value === undefined) {
        return {
            kind: 'name',
            date,
            id,
        };
    }

    if (value === CLEAR_VALUE) {
        return {
            kind: 'value',
            date,
            id,
            value: null,
        };
    }

    const number = value === '' ? Number.NaN : Number(value);

    if (!Number.isInteger(number) || number < DIARY_SCORE_MIN || number > DIARY_SCORE_MAX) {
        return undefined;
    }

    return {
        kind: 'value',
        date,
        id,
        value: number,
    };
}
