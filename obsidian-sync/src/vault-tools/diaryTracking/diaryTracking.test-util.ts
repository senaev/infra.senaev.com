/** A vault with two checks and a score, for the diary tracking tests. */
export const TRACKING_DEFINITION_NOTES: Record<string, string> = {
    'habits/Shower.md': '---\ndiary_tracking-check: shower\ndiary_tracking-people: [senaev]\ndiary_tracking-section: morning\n---\n# Shower\n',
    'habits/Journal.md': '---\ndiary_tracking-check: journal\ndiary_tracking-people: [senaev]\ndiary_tracking-section: evening\ndiary_tracking-label: Write the journal\n---\n# Journal\n',
    'habits/Mood.md': '---\ndiary_tracking-score: mood\ndiary_tracking-people: [senaev]\n---\n# Mood\n\n| Score | Description |\n| --- | --- |\n| 10 | Great. |\n',
};

export const SHOWER = {
    id: 'diary_tracking-senaev-shower',
    name: 'Shower',
    notePath: 'habits/Shower.md',
    person: 'senaev',
    section: 'morning',
    kind: 'check',
};

export const JOURNAL = {
    id: 'diary_tracking-senaev-journal',
    name: 'Write the journal',
    notePath: 'habits/Journal.md',
    person: 'senaev',
    section: 'evening',
    kind: 'check',
};

export const MOOD = {
    id: 'diary_tracking-senaev-mood',
    name: 'Mood',
    notePath: 'habits/Mood.md',
    person: 'senaev',
    section: 'evening',
    kind: 'score',
    higherIsBetter: true,
};

/** A daily note with these frontmatter lines and no diary text. */
export function dailyNoteWith(frontmatter: string): string {
    return `---\n${frontmatter}---\n`;
}
