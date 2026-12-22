import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { toggleClickedReminderInNote } from './toggleClickedReminderInNote';

const CLICK = { metaKey: false, altKey: false };

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 12) }));
afterEach(() => mock.timers.reset());

function toggle({ before, event }: { before: string; event: typeof CLICK }): string {
	return toggleClickedReminderInNote({ content: `# Note\n${before}\nText\n`, entry: { line: 1, raw: before }, event });
}

void test('a click closes an open reminder today and reopens a closed one', () => {
	assert.equal(toggle({ before: '- [ ] Pay 📅 2026-12-21', event: CLICK }), '# Note\n- [x] Pay 📅 2026-12-21 ✅ 2026-12-22\nText\n');
	assert.equal(toggle({ before: '- [x] Pay 📅 2026-12-21 ✅ 2026-12-22', event: CLICK }), '# Note\n- [ ] Pay 📅 2026-12-21\nText\n');
	assert.equal(toggle({ before: '- [-] Pay 📅 2026-12-21 ❌ 2026-12-22', event: CLICK }), '# Note\n- [ ] Pay 📅 2026-12-21\nText\n');
});

void test('a Command- or Option-click toggles cancelled', () => {
	for (const event of [{ metaKey: true, altKey: false }, { metaKey: false, altKey: true }]) {
		assert.equal(toggle({ before: '- [ ] Pay 📅 2026-12-21', event }), '# Note\n- [-] Pay 📅 2026-12-21 ❌ 2026-12-22\nText\n');
		assert.equal(toggle({ before: '- [-] Pay 📅 2026-12-21 ❌ 2026-12-22', event }), '# Note\n- [ ] Pay 📅 2026-12-21\nText\n');
	}
});

void test('completing a recurring reminder adds its next line and keeps CRLF', () => {
	const raw = '- [ ] Pay 🔁 every week 📅 2026-12-21';

	assert.equal(
		toggleClickedReminderInNote({ content: `# Note\r\n${raw}\r\n- Next\r\n`, entry: { line: 1, raw }, event: CLICK }),
		'# Note\r\n- [x] Pay 🔁 every week 📅 2026-12-21 ✅ 2026-12-22\r\n- [ ] Pay 🔁 every week 📅 2026-12-28\r\n- Next\r\n',
	);
});

void test('refuses a line that changed, moved or is gone', () => {
	const entry = { line: 1, raw: '- [ ] Pay 📅 2026-12-21' };

	for (const content of ['# Note\n- [ ] Pay 📅 2026-12-23\n', `# Note\nNew line\n${entry.raw}\n`, '# Note']) {
		assert.throws(() => toggleClickedReminderInNote({ content, entry, event: CLICK }), /changed in its note/u);
	}
});
