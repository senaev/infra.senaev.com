import { type DateString, isDateString } from 'senaev-utils/src/types/Time/DateString/DateString';
import { diaryCheckProperty } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import type { DiaryTrackingValue } from 'senaev-utils/src/obsidianDailyNotes/diaryTracking';
import {
    DIARY_SCORE_MAX, DIARY_SCORE_MIN, diaryScoreProperty,
} from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import type { Integer } from 'senaev-utils/src/types/Number/Integer';
import { getObjectKeys } from 'senaev-utils/src/utils/Object/getObjectKeys/getObjectKeys';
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

type ItemKind = DiaryTrackingItemState['kind'];

type ValueButton = { value: boolean | Integer; text: string };

/** The answers to the key question of a check. */
const CHECK_VALUES: ValueButton[] = [
    {
        value: true,
        text: 'Yes',
    },
    {
        value: false,
        text: 'No',
    },
];

function scoreValueRows(): ValueButton[][] {
    const rows: ValueButton[][] = [];

    for (let value = DIARY_SCORE_MIN; value <= DIARY_SCORE_MAX; value++) {
        if ((value - DIARY_SCORE_MIN) % VALUES_PER_ROW === 0) {
            rows.push([]);
        }

        rows.at(-1)?.push({
            value,
            text: String(value),
        });
    }

    return rows;
}

/**
 * The button data names an item by the letter of its kind and the name of the item: `diary_check-senaev-cold_shower`
 * gives `c:cold_shower`, which keeps the data short. The chat of the message gives the person. An empty item has
 * a row of buttons for each row of `valueRows`.
 */
const KINDS: Readonly<Record<ItemKind, {
    letter: string;
    property: (person: string, name: string) => string;
    valueRows: ValueButton[][];
}>> = {
    check: {
        letter: 'c',
        property: diaryCheckProperty,
        valueRows: [CHECK_VALUES],
    },
    score: {
        letter: 's',
        property: diaryScoreProperty,
        valueRows: scoreValueRows(),
    },
};

/** Stands in the button data for the value of a button that clears its item. */
const CLEAR_VALUE = '-';

/** The emoji that an item name can start with, e.g. `🙂 Mood`. */
const LEADING_EMOJI = /^\p{Extended_Pictographic}\S*\s+/u;

export type DiaryTrackingItemButtonPress =
    /** A value of an empty item, or `null`: the button of a set item, which clears it. */
    | { kind: 'value'; date: DateString; id: string; value: DiaryTrackingValue }
    /** The button with the name of an empty item, above its values. */
    | { kind: 'name'; date: DateString; id: string };

function callbackData(parts: readonly (string | number)[]): string {
    const data = `${DIARY_TRACKING_ITEM_CALLBACK_PREFIX}${parts.join(':')}`;

    if (Buffer.byteLength(data) > MAX_CALLBACK_DATA_BYTES) {
        throw new Error(`The button data "${data}" is longer than ${MAX_CALLBACK_DATA_BYTES} bytes`);
    }

    return data;
}

/** The kind letter and the short name of the item, the start of the data of each of its buttons. */
function itemKey(item: DiaryTrackingItemState): string[] {
    // The name is the last part of the property: no part has a `-` of its own.
    const name = item.id.slice(item.id.lastIndexOf('-') + 1);

    return [
        KINDS[item.kind].letter,
        name,
    ];
}

/** The text of the one button of a set item: its name without the emoji, and its value. */
function setItemText(item: DiaryTrackingItemState): string {
    const label = item.name.replace(LEADING_EMOJI, '');

    if (item.kind === 'check') {
        if (item.value === true) {
            return `✅ ${label}`;
        }

        return `❌ ${label}`;
    }

    return `✅ ${label}: ${item.value}/${DIARY_SCORE_MAX}`;
}

function itemButtons(date: DateString, item: DiaryTrackingItemState): InlineKeyboardButton[][] {
    const key = itemKey(item);

    if (item.value !== null) {
        return [
            [
                {
                    text: setItemText(item),
                    callback_data: callbackData([
                        date,
                        ...key,
                        CLEAR_VALUE,
                    ]),
                },
            ],
        ];
    }

    const nameRow: InlineKeyboardButton[] = [
        {
            text: item.name,
            callback_data: callbackData([
                date,
                ...key,
            ]),
        },
    ];

    const valueRows = KINDS[item.kind].valueRows.map((row) => row.map(({ value, text }): InlineKeyboardButton => {
        const data = callbackData([
            date,
            ...key,
            String(value),
        ]);

        return {
            text,
            callback_data: data,
        };
    }));

    return [
        nameRow,
        ...valueRows,
    ];
}

/** The empty items of `state`, the ones the message asks for. */
export function emptyDiaryTrackingItems(state: DiaryTrackingItemsState): DiaryTrackingItemState[] {
    return state.items.filter((item) => item.value === null);
}

/** The short notice of a button press that set `value`, or cleared its item with `null`. */
export function formatDiaryTrackingValue(value: DiaryTrackingValue): string {
    if (value === null) {
        return 'Cleared';
    }

    const answer = CHECK_VALUES.find((button) => button.value === value);

    if (answer === undefined) {
        return `✅ ${value}`;
    }

    return answer.text;
}

function formatExplanation(explanation: DiaryTrackingItemExplanation): string {
    if (explanation.kind === 'check') {
        const {
            name, keyQuestion, criteria,
        } = explanation;

        return [
            `# ${name}`,
            `**Key question:** ${keyQuestion}`,
            `## Criteria\n\n${criteria}`,
        ].join('\n\n');
    }

    const {
        name, description, keyQuestion, ratings, guidance,
    } = explanation;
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

/** The dated prompt and the keyboard: the values of each empty item and one button for each set item. */
export function formatDiaryTrackingItemsMessage(
    state: DiaryTrackingItemsState,
    explanation: DiaryTrackingItemExplanation | undefined
): { text: string; replyMarkup: InlineKeyboardMarkup } {
    const heading = telegramBold(`Diary tracking, ${state.date}:`);

    return {
        text: explanation === undefined ? heading : `${heading}\n\n${formatExplanation(explanation)}`,
        replyMarkup: { inline_keyboard: state.items.flatMap((item) => itemButtons(state.date, item)) },
    };
}

/** The value of a button, or `undefined` when no button of an item of `kind` has it. */
function parseValue(kind: ItemKind, text: string): DiaryTrackingValue | undefined {
    if (text === CLEAR_VALUE) {
        return null;
    }

    const button = KINDS[kind].valueRows.flat().find(({ value }) => String(value) === text);

    return button?.value;
}

/** Whether the button belongs to a diary tracking items message. */
export function isDiaryTrackingItemButton(data: string | undefined): data is string {
    return data?.startsWith(DIARY_TRACKING_ITEM_CALLBACK_PREFIX) === true;
}

/** The day of a button of a diary tracking items message, also of one that cannot be read otherwise. */
export function diaryTrackingItemButtonDate(data: string): DateString | undefined {
    const [date] = data.slice(DIARY_TRACKING_ITEM_CALLBACK_PREFIX.length).split(':');

    if (isDateString(date)) {
        return date;
    }

    return undefined;
}

/**
 * The pressed button of a diary tracking items message in the chat of `person`, or `undefined` for
 * another or a malformed button.
 */
export function parseDiaryTrackingItemButton(data: string | undefined, person: string): DiaryTrackingItemButtonPress | undefined {
    if (!isDiaryTrackingItemButton(data)) {
        return undefined;
    }

    const [
        date,
        letter,
        name,
        text,
        ...rest
    ] = data.slice(DIARY_TRACKING_ITEM_CALLBACK_PREFIX.length).split(':');
    const kind = getObjectKeys(KINDS).find((candidate) => KINDS[candidate].letter === letter);

    if (date === undefined || kind === undefined || rest.length > 0) {
        return undefined;
    }

    if (name === undefined || name === '') {
        return undefined;
    }

    const id = KINDS[kind].property(person, name);

    if (text === undefined) {
        return {
            kind: 'name',
            date,
            id,
        };
    }

    const value = parseValue(kind, text);

    if (value === undefined) {
        return undefined;
    }

    return {
        kind: 'value',
        date,
        id,
        value,
    };
}
