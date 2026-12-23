import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyReminderUpdateToNote } from './applyReminderUpdateToNote';

const update = {
	ok: true as const,
	line: '- [x] Pay 🔁 every week 📅 2026-12-21 ✅ 2026-12-21 ^bills',
	nextOccurrence: '- [ ] Pay 🔁 every week 📅 2026-12-28',
};

void test('puts the next occurrence after nested content and preserves each newline', () => {
	const content = '# Bills\n\n- [ ] Pay 🔁 every week 📅 2026-12-21 ^bills\r\n  - Check invoice\r\n    Add a note\r\n- Next\n';
	const result = applyReminderUpdateToNote({ content, line: 2, update });

	assert.equal(result, `# Bills\n\n${update.line}\r\n  - Check invoice\r\n    Add a note\r\n${update.nextOccurrence}\r\n- Next\n`);
});

void test('preserves the absence of a final newline when the reminder ends a CRLF note', () => {
	const content = '# Bills\r\n\r\n- [ ] Pay 🔁 every week 📅 2026-12-21 ^bills';

	const result = applyReminderUpdateToNote({ content, line: 2, update });

	assert.equal(result, `# Bills\r\n\r\n${update.line}\r\n${update.nextOccurrence}`);
});
