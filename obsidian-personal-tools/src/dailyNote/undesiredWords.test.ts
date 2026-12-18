import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findUndesiredWords, UNDESIRED_WORDS } from './undesiredWords';

void test('the list holds "sex"', () => {
	assert.deepEqual(UNDESIRED_WORDS, ['sex']);
});

void test('finds a word of the list in the body, in any case', () => {
	assert.deepEqual(findUndesiredWords('- [x] Sex with her'), ['sex']);
	assert.deepEqual(findUndesiredWords('# Day\nsex'), ['sex']);
});

void test('ignores the frontmatter', () => {
	assert.deepEqual(findUndesiredWords('---\ntags: [sex]\n---\nNothing here'), []);
	assert.deepEqual(findUndesiredWords('---\r\ntags: [sex]\r\n---\r\nNothing here'), []);
});

void test('ignores other words that contain it', () => {
	assert.deepEqual(findUndesiredWords('Essex and sexton'), []);
});

void test('returns every word found, in the order of the list, in any script', () => {
	assert.deepEqual(findUndesiredWords('Пиво, then beer and more пиво', ['beer', 'wine', 'пиво']), ['beer', 'пиво']);
});
