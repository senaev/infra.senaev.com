import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepSyncLog } from './keepSyncLog';
import { SyncLog } from './SyncLog';

const LINES = ['a', 'b', 'c', 'd'].map((text, time) => ({ time, text }));

void test('the last lines survive a restart, for this vault only', async () => {
	const first = new SyncLog(3);
	const stop = await keepSyncLog(first, 'restart');

	LINES.forEach((line) => first.add(line));
	stop();

	const second = new SyncLog(3);
	const other = new SyncLog(3);
	const stopSecond = await keepSyncLog(second, 'restart');
	const stopOther = await keepSyncLog(other, 'other vault');

	assert.deepEqual(second.getLines(), LINES.slice(1));
	assert.deepEqual(other.getLines(), []);
	stopSecond();
	stopOther();
});

void test('only the last lines stay in the database', async () => {
	const log = new SyncLog(2);
	const stop = await keepSyncLog(log, 'limit');

	LINES.forEach((line) => log.add(line));
	stop();

	const bigLog = new SyncLog(100);
	const stopBigLog = await keepSyncLog(bigLog, 'limit');

	assert.deepEqual(bigLog.getLines(), LINES.slice(2));
	stopBigLog();
});
