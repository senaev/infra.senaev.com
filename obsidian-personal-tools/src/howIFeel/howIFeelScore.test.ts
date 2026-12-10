import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractFrontmatterYaml, parseHowIFeelScore } from './howIFeelScore';

void test('reads only whole scores from 0 to 10', () => {
	assert.equal(parseHowIFeelScore(0), 0);
	assert.equal(parseHowIFeelScore(10), 10);
	assert.equal(parseHowIFeelScore('7'), 7);
	for (const value of [undefined, null, '', ' ', -1, 11, 6.5, 'seven', true, [7]]) {
		assert.equal(parseHowIFeelScore(value), undefined, String(value));
	}
});

void test('extracts the frontmatter of the editor text', () => {
	assert.equal(extractFrontmatterYaml('---\nhow-i-feel: 7\ntags: [a]\n---\n\ntext'), 'how-i-feel: 7\ntags: [a]');
	assert.equal(extractFrontmatterYaml('---\n---\n'), '');
	assert.equal(extractFrontmatterYaml('text\n---\nhow-i-feel: 7\n---'), undefined);
	assert.equal(extractFrontmatterYaml('---\nhow-i-feel: 7'), undefined);
});
