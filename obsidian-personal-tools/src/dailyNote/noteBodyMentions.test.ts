import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasSexMention } from './noteBodyMentions';

void test('finds the word in the body, in any case', () => {
	assert.equal(hasSexMention('- [x] Sex with her'), true);
	assert.equal(hasSexMention('# Day\nsex'), true);
});

void test('ignores the frontmatter', () => {
	assert.equal(hasSexMention('---\ntags: [sex]\n---\nNothing here'), false);
	assert.equal(hasSexMention('---\r\ntags: [sex]\r\n---\r\nNothing here'), false);
});

void test('ignores other words that contain it', () => {
	assert.equal(hasSexMention('Essex and sexton'), false);
});
