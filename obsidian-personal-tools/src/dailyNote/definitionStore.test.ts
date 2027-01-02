import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plugin } from 'obsidian';
import type { ReminderNote } from 'senaev-utils/src/obsidianDailyNotes/dailyReminders';
import { readDiaryChecks } from 'senaev-utils/src/obsidianDailyNotes/diaryChecks';
import { readDiaryScores } from 'senaev-utils/src/obsidianDailyNotes/diaryScores';
import { registerDefinitionStore } from './definitionStore';

type File = { path: string; stat: { mtime: number } };
type Cache = { frontmatter?: ReminderNote['frontmatter'] };

void test('both widget stores reject an ID shared across kinds and recover when the conflicting definition is removed', () => {
	const check = { path: 'habits/Walk.md', stat: { mtime: 1 } };
	const score = { path: 'scores/Walk.md', stat: { mtime: 1 } };
	const files = [check, score];
	const caches = new Map<File, Cache>([[score, {
		frontmatter: {
			'diary_tracking-score': 'walk',
			'diary_tracking-people': ['senaev'],
		},
	}]]);
	const listeners: ((file: File, data: string, cache: Cache) => void)[] = [];
	const plugin = {
		app: {
			vault: {
				getMarkdownFiles: () => files,
				getFileByPath: (path: string) => files.find(file => file.path === path),
				on: () => {},
			},
			metadataCache: {
				getFileCache: (file: File) => caches.get(file),
				on: (event: string, listener: typeof listeners[number]) => {
					if (event === 'changed') listeners.push(listener);
				},
			},
		},
		registerEvent: () => {},
	} as unknown as Plugin;
	const checks = registerDefinitionStore({ plugin, name: 'diary check', read: readDiaryChecks, onChange: () => {} });
	const scores = registerDefinitionStore({ plugin, name: 'diary score', read: readDiaryScores, onChange: () => {} });
	checks.recompute();
	scores.recompute();
	assert.deepEqual(scores.items.map(({ property }) => property), ['diary_tracking-senaev-walk']);

	const conflict = {
		frontmatter: {
			'diary_tracking-check': 'walk',
			'diary_tracking-people': ['senaev'],
			'diary_tracking-section': 'evening',
		},
	};
	caches.set(check, conflict);
	for (const listener of listeners) listener(check, '', conflict);
	assert.deepEqual(checks.items, []);
	assert.deepEqual(scores.items, []);

	caches.delete(check);
	for (const listener of listeners) listener(check, '', {});
	assert.deepEqual(checks.items, []);
	assert.deepEqual(scores.items.map(({ property }) => property), ['diary_tracking-senaev-walk']);
});
