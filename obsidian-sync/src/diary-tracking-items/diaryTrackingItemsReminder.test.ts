import type { Integer } from 'senaev-utils/src/types/Number/Integer';
import type { PositiveInteger } from 'senaev-utils/src/types/Number/PositiveInteger';
import type {
    DiaryTrackingItemExplanation, DiaryTrackingItemState, DiaryTrackingItemsState,
} from 'senaev-utils/src/obsidianDailyNotes/diaryTrackingItemsMessage';
import {
    beforeEach, describe, expect, it, vi,
} from 'vitest';

import { formatDiaryTrackingItemsMessage } from './diaryTrackingItemsMessage';
import {
    createDiaryTrackingItemsReminder, type DiaryTrackingItemsChat, type DiaryTrackingItemsVault,
} from './diaryTrackingItemsReminder';

const DATE = '2026-12-13';
const MOOD = 'diary_score-senaev-mood';
const ENERGY = 'diary_score-senaev-energy';

/** A daily note in memory, behind the same calls as obsidian-sync. */
function createFakeVault(initial: DiaryTrackingItemsState) {
    let state = structuredClone(initial);

    return {
        state: () => state,
        setState: (change: Partial<DiaryTrackingItemsState>) => {
            state = {
                ...state,
                ...change,
            };
        },
        createMissingDailyNote: vi.fn<DiaryTrackingItemsVault['createMissingDailyNote']>(() => Promise.resolve()),
        getDiaryTrackingItems: vi.fn<DiaryTrackingItemsVault['getDiaryTrackingItems']>(() => {
            const copy = structuredClone(state);

            return Promise.resolve(copy);
        }),
        getDiaryTrackingItemExplanation: vi.fn<DiaryTrackingItemsVault['getDiaryTrackingItemExplanation']>().mockResolvedValue(undefined),
        setDiaryTrackingItem: vi.fn<DiaryTrackingItemsVault['setDiaryTrackingItem']>(({ id, value }) => {
            state = {
                ...state,
                // obsidian-sync refuses a value of another kind; the reminder sends only the values of its buttons.
                items: state.items.map((item) => item.id === id
                    ? {
                        ...item,
                        value,
                    } as DiaryTrackingItemState
                    : item),
            };

            return Promise.resolve();
        }),
        setDiaryTrackingItemsMessage: vi.fn<DiaryTrackingItemsVault['setDiaryTrackingItemsMessage']>(({ messageId }) => {
            state = {
                ...state,
                messageId,
            };

            return Promise.resolve();
        }),
    };
}

function createFakeChat() {
    return {
        send: vi.fn<DiaryTrackingItemsChat['send']>(() => Promise.resolve(77)),
        edit: vi.fn<DiaryTrackingItemsChat['edit']>(() => Promise.resolve()),
        delete: vi.fn<DiaryTrackingItemsChat['delete']>(() => Promise.resolve()),
        answerButton: vi.fn<DiaryTrackingItemsChat['answerButton']>(() => Promise.resolve()),
    };
}

let chat: ReturnType<typeof createFakeChat>;

/** A day with a message `messageId` (or none) and the scores Mood and Energy. */
function setUpDay({
    messageId, mood, energy,
}: {
    messageId: PositiveInteger | null;
    mood: Integer | null;
    energy: Integer | null;
}) {
    const vault = createFakeVault({
        date: DATE,
        messageId,
        items: [
            {
                id: MOOD,
                name: 'Mood',
                kind: 'score',
                value: mood,
            },
            {
                id: ENERGY,
                name: 'Energy',
                kind: 'score',
                value: energy,
            },
        ],
    });
    const reminder = reminderFor({
        person: 'senaev',
        vault,
        chat,
    });

    return {
        vault,
        reminder,
    };
}

function reminderFor({
    person, vault, chat: reminderChat,
}: {
    person: string;
    vault: ReturnType<typeof createFakeVault>;
    chat: DiaryTrackingItemsChat;
}) {
    const reminder = createDiaryTrackingItemsReminder(vault);
    const recipient = {
        person,
        chat: reminderChat,
    };

    return {
        send: async (date: typeof DATE) => {
            const [status] = await reminder.send(date, [recipient]);

            return {
                date,
                status,
            };
        },
        pressButton: ({
            id, data, messageId = vault.state().messageId ?? 77,
        }: {
            id: string;
            data: string;
            messageId?: PositiveInteger;
        }) => reminder.pressButton({
            id,
            data,
            messageId,
            recipient,
        }),
        noteChanged: (date: typeof DATE) => reminder.noteChanged(date, recipient),
    };
}

beforeEach(() => {
    chat = createFakeChat();
});

describe('a reminder of another person', () => {
    it('reads their items, keeps their message and sets their item by a press', async () => {
        const wifeMood = 'diary_score-wife-mood';
        const vault = createFakeVault({
            date: DATE,
            messageId: null,
            items: [
                {
                    id: wifeMood,
                    name: 'Mood',
                    kind: 'score',
                    value: null,
                },
            ],
        });
        const reminder = reminderFor({
            person: 'wife',
            vault,
            chat,
        });

        await reminder.send(DATE);
        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood:6`,
        });

        expect(vault.getDiaryTrackingItems).toHaveBeenCalledWith({
            date: DATE,
            person: 'wife',
        });
        expect(vault.setDiaryTrackingItemsMessage).toHaveBeenCalledExactlyOnceWith({
            date: DATE,
            person: 'wife',
            messageId: 77,
        });
        expect(vault.setDiaryTrackingItem).toHaveBeenCalledExactlyOnceWith({
            date: DATE,
            id: wifeMood,
            value: 6,
        });
    });
});

describe('send', () => {
    it('sends the message for the scores and keeps its id in the daily note', async () => {
        const { vault, reminder } = setUpDay({
            messageId: null,
            mood: null,
            energy: 4,
        });

        const result = await reminder.send(DATE);
        const keyboard = chat.send.mock.calls[0]?.[0].replyMarkup.inline_keyboard;

        expect(result).toEqual({
            status: 'sent',
            date: DATE,
        });
        expect(chat.send).toHaveBeenCalledOnce();
        expect(keyboard).toHaveLength(4);
        expect(keyboard?.[0]?.[0]?.text).toBe('Mood');
        expect(keyboard?.[3]?.[0]?.text).toBe('✅ Energy: 4/10');
        expect(vault.state().messageId).toBe(77);
    });

    it('creates a missing daily note first, then asks for its empty scores', async () => {
        const vault = createFakeVault({
            date: DATE,
            messageId: null,
            items: [],
        });

        // The new note gets the empty scores of the day from the template.
        vault.createMissingDailyNote.mockImplementationOnce(() => {
            vault.setState({
                items: [
                    {
                        id: MOOD,
                        name: 'Mood',
                        kind: 'score',
                        value: null,
                    },
                ],
            });

            return Promise.resolve();
        });

        const reminder = reminderFor({
            person: 'senaev',
            vault,
            chat,
        });

        const result = await reminder.send(DATE);

        expect(result.status).toBe('sent');
        expect(vault.createMissingDailyNote).toHaveBeenCalledExactlyOnceWith(DATE);
        expect(chat.send).toHaveBeenCalledOnce();
        expect(vault.state().messageId).toBe(77);
    });

    it('sends nothing when every score is set', async () => {
        const { vault, reminder } = setUpDay({
            messageId: null,
            mood: 7,
            energy: 4,
        });

        const result = await reminder.send(DATE);

        expect(result.status).toBe('nothing_to_ask');
        expect(chat.send).not.toHaveBeenCalled();
        expect(vault.setDiaryTrackingItemsMessage).not.toHaveBeenCalled();
    });

    it('sends nothing when the day has no scores', async () => {
        const vault = createFakeVault({
            date: DATE,
            messageId: null,
            items: [],
        });
        const reminder = reminderFor({
            person: 'senaev',
            vault,
            chat,
        });

        const result = await reminder.send(DATE);

        expect(result.status).toBe('nothing_to_ask');
        expect(chat.send).not.toHaveBeenCalled();
    });

    it('only updates the message when the day already has one, so a retry sends no second message', async () => {
        const { reminder } = setUpDay({
            messageId: 5,
            mood: null,
            energy: null,
        });

        const result = await reminder.send(DATE);

        expect(result.status).toBe('already_sent');
        expect(chat.send).not.toHaveBeenCalled();
        expect(chat.edit).toHaveBeenCalledOnce();
        expect(chat.edit.mock.calls[0]?.[0]).toBe(5);
    });

    it('deletes the sent message when its id cannot be kept, so no message is left that nothing updates', async () => {
        const { vault, reminder } = setUpDay({
            messageId: null,
            mood: null,
            energy: null,
        });

        vault.setDiaryTrackingItemsMessage.mockRejectedValueOnce(new Error('conflict'));
        const sending = reminder.send(DATE);

        await expect(sending).resolves.toMatchObject({ status: 'failed' });
        expect(chat.delete).toHaveBeenCalledExactlyOnceWith(77);
    });

    it('keeps the message when its id was kept but the answer was lost', async () => {
        const { vault, reminder } = setUpDay({
            messageId: null,
            mood: null,
            energy: null,
        });
        const error = new Error('socket hang up');

        vault.setDiaryTrackingItemsMessage.mockImplementationOnce(async ({ messageId }) => {
            vault.setState({ messageId });

            return await Promise.reject(error);
        });

        const result = await reminder.send(DATE);

        expect(result.status).toBe('sent');
        expect(chat.delete).not.toHaveBeenCalled();
        expect(vault.state().messageId).toBe(77);
    });

    it('keeps the message and fails when it cannot tell whether the id was kept', async () => {
        const { vault, reminder } = setUpDay({
            messageId: null,
            mood: null,
            energy: null,
        });
        const setError = new Error('socket hang up');
        const readError = new Error('obsidian-sync is down');

        vault.setDiaryTrackingItemsMessage.mockImplementationOnce(async () => {
            // obsidian-sync stays down for the check that follows.
            vault.getDiaryTrackingItems.mockRejectedValueOnce(readError);

            return await Promise.reject(setError);
        });
        const sending = reminder.send(DATE);

        await expect(sending).resolves.toMatchObject({ status: 'failed' });
        expect(chat.delete).not.toHaveBeenCalled();
    });
});

describe('pressButton', () => {
    it('sets the score, shows its value in the message and answers the press', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood:8`,
        });
        const keyboard = chat.edit.mock.calls[0]?.[1].replyMarkup.inline_keyboard;

        expect(vault.setDiaryTrackingItem).toHaveBeenCalledExactlyOnceWith({
            date: DATE,
            id: MOOD,
            value: 8,
        });
        expect(chat.edit).toHaveBeenCalledOnce();
        expect(keyboard).toHaveLength(4);
        expect(keyboard?.[0]?.[0]?.text).toBe('✅ Mood: 8/10');
        expect(keyboard?.[1]?.[0]?.text).toBe('Energy');
        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', '✅ 8');
    });

    it('clears a set score by its button and shows its values again', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: 8,
            energy: 4,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood:-`,
        });
        const keyboard = chat.edit.mock.calls[0]?.[1].replyMarkup.inline_keyboard;

        expect(vault.setDiaryTrackingItem).toHaveBeenCalledExactlyOnceWith({
            date: DATE,
            id: MOOD,
            value: null,
        });
        expect(keyboard).toHaveLength(4);
        expect(keyboard?.[0]?.[0]?.text).toBe('Mood');
        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', 'Cleared');
    });

    it('updates an outdated message instead of explaining or clearing a score that is already set', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: 8,
            energy: null,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood`,
        });

        expect(chat.edit.mock.calls[0]?.[1].replyMarkup.inline_keyboard[0]?.[0]?.text).toBe('✅ Mood: 8/10');
        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', 'This item is already set');
        expect(vault.getDiaryTrackingItemExplanation).not.toHaveBeenCalled();
        expect(vault.setDiaryTrackingItem).not.toHaveBeenCalled();
    });

    it('keeps the message with every value once the last score is set, and sends no second one that day', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: 3,
            energy: null,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:energy:0`,
        });
        const result = await reminder.send(DATE);
        const keyboard = chat.edit.mock.calls[0]?.[1].replyMarkup.inline_keyboard;
        const labels = keyboard?.map((row) => row.map((button) => button.text));

        expect(labels).toEqual([
            ['✅ Mood: 3/10'],
            ['✅ Energy: 0/10'],
        ]);
        expect(chat.delete).not.toHaveBeenCalled();
        expect(chat.send).not.toHaveBeenCalled();
        expect(result.status).toBe('already_sent');
        expect(vault.setDiaryTrackingItemsMessage).not.toHaveBeenCalled();
    });

    it('adds the score explanation to the original reminder and keeps its rating buttons', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });
        const explanation: DiaryTrackingItemExplanation = {
            kind: 'score',
            name: 'Mood',
            description: 'Rate how you felt across the day.',
            keyQuestion: 'How did you feel?',
            ratings: [
                'Very low \\| hard to concentrate.',
                ...Array.from({ length: 9 }, (_, index) => `Meaning of ${index + 1}.`),
                'Great.',
            ],
            guidance: '- Consider the whole day.',
        };
        const state = vault.state();
        const originalMessage = formatDiaryTrackingItemsMessage(state, undefined);
        const ratingTable = [
            '| Score | Meaning |',
            '| --- | --- |',
            '| 0 | Very low \\| hard to concentrate. |',
            ...Array.from({ length: 9 }, (_, index) => `| ${index + 1} | Meaning of ${index + 1}. |`),
            '| 10 | Great. |',
        ].join('\n');
        const expectedText = [
            originalMessage.text,
            '# Mood',
            'Rate how you felt across the day.',
            '**Key question:** How did you feel?',
            ratingTable,
            '## Guidance\n\n- Consider the whole day.',
        ].join('\n\n');

        vault.getDiaryTrackingItemExplanation.mockResolvedValueOnce(explanation);

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood`,
        });

        expect(vault.getDiaryTrackingItemExplanation).toHaveBeenCalledExactlyOnceWith(MOOD);
        expect(chat.edit).toHaveBeenCalledExactlyOnceWith(77, {
            text: expectedText,
            replyMarkup: originalMessage.replyMarkup,
        });
        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', undefined);
        expect(vault.setDiaryTrackingItem).not.toHaveBeenCalled();
        expect(vault.setDiaryTrackingItemsMessage).not.toHaveBeenCalled();
        expect(chat.send).not.toHaveBeenCalled();
        expect(chat.delete).not.toHaveBeenCalled();
    });

    it('returns to the dated prompt after recording a rating while an explanation is open', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });

        vault.getDiaryTrackingItemExplanation.mockResolvedValueOnce({
            kind: 'score',
            name: 'Mood',
            description: 'How you felt across the day.',
            keyQuestion: 'How did you feel?',
            ratings: [],
            guidance: '',
        });

        await Promise.all([
            reminder.pressButton({
                id: 'press-1',
                data: `diary-tracking-item:${DATE}:s:mood`,
            }),
            reminder.pressButton({
                id: 'press-2',
                data: `diary-tracking-item:${DATE}:s:mood:8`,
            }),
        ]);

        expect(chat.edit).toHaveBeenCalledTimes(2);
        const [
            explanationEdit,
            ratingEdit,
        ] = chat.edit.mock.calls;

        expect(explanationEdit?.[1].text).toContain('How you felt across the day.');
        expect(ratingEdit?.[1].text).toBe('**Diary tracking, 2026\\-12\\-13:**');
        expect(ratingEdit?.[1].replyMarkup.inline_keyboard[0]?.[0]?.text).toBe('✅ Mood: 8/10');
        expect(chat.send).not.toHaveBeenCalled();
    });

    it('answers a name button when the definition has no explanation', async () => {
        const { reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood`,
        });

        expect(chat.edit).not.toHaveBeenCalled();
        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', 'No explanation is available for this item');
    });

    it('answers a malformed button and changes nothing', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: 'diary-tracking-item:',
        });

        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', 'Unknown button');
        expect(chat.edit).not.toHaveBeenCalled();
        expect(vault.setDiaryTrackingItem).not.toHaveBeenCalled();
    });

    it('rejects a valid button from a different message', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood:8`,
            messageId: 76,
        });

        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', 'This item is no longer available on the reminder');
        expect(chat.edit).not.toHaveBeenCalled();
        expect(vault.setDiaryTrackingItem).not.toHaveBeenCalled();
    });

    it('shows the error in the answer when the score cannot be set', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });
        const error = new Error('"diary_score-senaev-mood" is not a diary tracking item of 2026-12-13');

        vault.setDiaryTrackingItem.mockRejectedValueOnce(error);

        await reminder.pressButton({
            id: 'press-1',
            data: `diary-tracking-item:${DATE}:s:mood:8`,
        });

        expect(chat.answerButton).toHaveBeenCalledExactlyOnceWith('press-1', 'Could not complete the button action. Try again.');
        expect(chat.edit).not.toHaveBeenCalled();
    });

    it('handles two quick presses one after another, so the message ends with the newer state', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });

        await Promise.all([
            reminder.pressButton({
                id: 'press-1',
                data: `diary-tracking-item:${DATE}:s:mood:8`,
            }),
            reminder.pressButton({
                id: 'press-2',
                data: `diary-tracking-item:${DATE}:s:energy:2`,
            }),
        ]);

        const lastKeyboard = chat.edit.mock.lastCall?.[1].replyMarkup.inline_keyboard;
        const labels = lastKeyboard?.map((row) => row.map((button) => button.text));

        expect(chat.edit).toHaveBeenCalledTimes(2);
        expect(labels).toEqual([
            ['✅ Mood: 8/10'],
            ['✅ Energy: 2/10'],
        ]);
        expect(vault.state().messageId).toBe(77);
    });
});

describe('noteChanged', () => {
    it('updates the message after a score was set in Obsidian', async () => {
        const { reminder } = setUpDay({
            messageId: 77,
            mood: 5,
            energy: null,
        });

        await reminder.noteChanged(DATE);
        const keyboard = chat.edit.mock.calls[0]?.[1].replyMarkup.inline_keyboard;

        expect(chat.edit).toHaveBeenCalledOnce();
        expect(keyboard).toHaveLength(4);
        expect(keyboard?.[0]?.[0]?.text).toBe('✅ Mood: 5/10');
    });

    it('does nothing for a day without a message', async () => {
        const { reminder } = setUpDay({
            messageId: null,
            mood: null,
            energy: null,
        });

        await reminder.noteChanged(DATE);

        expect(chat.edit).not.toHaveBeenCalled();
    });

    it('leaves alone a message that the owner deleted in Telegram, and sends no new one', async () => {
        const { vault, reminder } = setUpDay({
            messageId: 77,
            mood: null,
            energy: null,
        });
        const error = new Error('Bad Request: message to edit not found');

        chat.edit.mockRejectedValueOnce(error);

        await reminder.noteChanged(DATE);
        const result = await reminder.send(DATE);

        expect(vault.state().messageId).toBe(77);
        expect(result.status).toBe('already_sent');
        expect(chat.send).not.toHaveBeenCalled();
    });

    it('fails when Telegram cannot edit the message for another reason, so a later change retries', async () => {
        const { reminder } = setUpDay({
            messageId: 77,
            mood: 5,
            energy: 5,
        });
        const error = new Error('Too Many Requests: retry after 5');

        chat.edit.mockRejectedValueOnce(error);
        const changing = reminder.noteChanged(DATE);

        await expect(changing).rejects.toThrow('Too Many Requests');

        await reminder.noteChanged(DATE);

        expect(chat.edit).toHaveBeenCalledTimes(2);
    });
});
