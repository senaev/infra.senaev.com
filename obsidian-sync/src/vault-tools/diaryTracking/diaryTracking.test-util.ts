/** A vault with two checks and a score, for the diary tracking tests. */
export const TRACKING_DEFINITION_NOTES: Record<string, string> = {
    'habits/Shower.md': '---\ndiary_check: shower\ndiary_check-section: morning\n---\n# Shower\n',
    'habits/Journal.md': '---\ndiary_check: journal\ndiary_check-section: evening\ndiary_check-label: Write the journal\n---\n# Journal\n',
    'habits/Mood.md': '---\ndiary_score: mood\ndiary_score-min: 0\ndiary_score-max: 10\n---\n# Mood\n\n| Score | Description |\n| --- | --- |\n| 10 | Great. |\n',
};

export const SHOWER = {
    id: 'diary_check-shower',
    name: 'Shower',
    notePath: 'habits/Shower.md',
    section: 'morning',
    kind: 'check',
};

export const JOURNAL = {
    id: 'diary_check-journal',
    name: 'Write the journal',
    notePath: 'habits/Journal.md',
    section: 'evening',
    kind: 'check',
};

export const MOOD = {
    id: 'diary_score-mood',
    name: 'Mood',
    notePath: 'habits/Mood.md',
    section: 'evening',
    kind: 'score',
    min: 0,
    max: 10,
    higherIsBetter: true,
};

/** A daily note with these frontmatter lines and the diary marker. */
export function dailyNoteWith(frontmatter: string): string {
    return `---\n${frontmatter}---\n\n⬆️ Daily Note ⬆️\n`;
}
