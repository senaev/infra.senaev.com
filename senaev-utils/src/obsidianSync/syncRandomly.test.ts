import {
    describe, expect, it,
} from 'vitest';

import type { UnsignedInteger } from '../types/Number/UnsignedInteger';
import type { RelativePath } from '../types/Path/RelativePath';
import { createIntegerSequenceArray } from '../utils/Array/createIntegerSequenceArray/createIntegerSequenceArray';
import { getObjectEntries } from '../utils/Object/getObjectEntries/getObjectEntries';

import { syncVault } from './syncVault';
import { createInterruption } from './test-utils/createInterruption.test-util';
import { createMemorySyncClient, type MemorySyncClient } from './test-utils/createMemorySyncClient.test-util';
import { createMemorySyncServer } from './test-utils/createMemorySyncServer.test-util';
import { createRandomInteger } from './test-utils/createRandomInteger.test-util';
import { doNothing } from './test-utils/syncAfterChanges.test-util';

const PATHS: RelativePath[] = [
    'note.md',
    'other.md',
    'folder/note.md',
    'folder/inner/note.md',
    'image.png',
    'folder/image.png',
];

function getWords(text: string): string[] {
    return text.split(/\s+/).filter((word) => word !== '');
}

/** The words of a file, or of all files in a folder. */
function getWordsAt(client: MemorySyncClient, path: RelativePath): string[] {
    const contents = client.getContents();

    return getObjectEntries(contents)
        .filter(([other]) => other === path || other.startsWith(`${path}/`))
        .flatMap(([
            , text,
        ]) => getWords(text ?? ''));
}

/** Three devices edit, move and delete files and sync in a random order, and the server loses files. */
async function syncRandomly(seed: UnsignedInteger) {
    const getRandomInteger = createRandomInteger(seed);
    const {
        server, loseFiles, loseEverything,
    } = createMemorySyncServer();
    const clients = [
        createMemorySyncClient(),
        createMemorySyncClient(),
        createMemorySyncClient(),
    ];
    /** Every edit adds a word that is nowhere else. Only a word that a user removed may be missing in the end. */
    const keptWords = new Set<string>();
    let wordNumber = 0;
    let time = 0;
    let hasServerLostData = false;

    function pick<T>(items: T[]): T {
        return items[getRandomInteger(items.length)]!;
    }

    function getTime(): number {
        time += 1;

        return time;
    }

    function createWord(): string {
        wordNumber += 1;
        const word = `word${wordNumber}`;

        keptWords.add(word);

        return word;
    }

    function removeWords(words: string[]): void {
        words.forEach((word) => keptWords.delete(word));
    }

    function editFile(client: MemorySyncClient, path: RelativePath): void {
        const lines = (client.getContents()[path] ?? '').split('\n');
        const index = getRandomInteger(lines.length);
        const line = lines[index]!;
        const lineWords = getWords(line);
        const newWord = createWord();

        switch (getRandomInteger(4)) {
        case 0:
            lines.splice(index, 0, newWord);
            break;
        case 1:
            lines[index] = `${line} ${newWord}`;
            break;
        case 2:
            removeWords(lineWords);
            lines[index] = newWord;
            break;
        default:
            removeWords([
                ...lineWords,
                newWord,
            ]);
            lines.splice(index, 1);
        }

        client.edit({
            path,
            text: lines.join('\n'),
            modifiedAt: getTime(),
        });
    }

    function clearPath(client: MemorySyncClient, path: RelativePath): void {
        const ownWords = getWordsAt(client, path);

        // After a loss, a deletion also deletes another version of the file that a device has not brought back yet.
        if (hasServerLostData) {
            const otherWords = clients
                .flatMap((other) => getWordsAt(other, path))
                .filter((word) => !ownWords.includes(word));

            removeWords(otherWords);
        }

        client.remove(path);
    }

    function moveFile({
        client, from, to,
    }: { client: MemorySyncClient; from: RelativePath; to: RelativePath }): void {
        const contents = client.getContents();
        const text = contents[from] ?? null;

        if (text === null || contents[to] !== undefined) {
            return;
        }

        clearPath(client, from);
        client.edit({
            path: to,
            text,
            modifiedAt: getTime(),
        });
    }

    async function syncWithInterruption(client: MemorySyncClient): Promise<void> {
        const callsBefore = getRandomInteger(40);
        const { watch } = createInterruption(callsBefore);
        const isAppClosed = getRandomInteger(2) === 0;
        const { fileSystem, syncState } = client.device;
        const device = {
            ...client.device,
            now: getTime,
            fileSystem: isAppClosed ? watch(fileSystem) : fileSystem,
            syncState: isAppClosed ? watch(syncState) : syncState,
        };
        const interruptedServer = watch(server);

        await syncVault(device, interruptedServer).catch(doNothing);
    }

    async function syncAll(): Promise<void> {
        for (const client of clients) {
            await syncVault({
                ...client.device,
                now: getTime,
            }, server);
        }
    }

    async function doRandomStep(): Promise<void> {
        const client = pick(clients);
        const path = pick(PATHS);
        const step = getRandomInteger(20);

        if (step < 6) {
            editFile(client, path);
        } else if (step < 8) {
            const removedPath = pick([
                path,
                'folder',
            ]);
            const words = getWordsAt(client, removedPath);

            removeWords(words);
            clearPath(client, removedPath);
        } else if (step < 11) {
            moveFile({
                client,
                from: path,
                to: pick(PATHS),
            });
        } else if (step < 18) {
            await syncWithInterruption(client);
        } else if (step < 19) {
            hasServerLostData = true;
            loseFiles([path]);
        } else if (getRandomInteger(3) === 0) {
            hasServerLostData = true;
            loseEverything();
        }
    }

    await syncAll();

    for (const _ of createIntegerSequenceArray(1, 40)) {
        await doRandomStep();
    }

    // The last device sends its changes only at the end of the first round, and a merge can need one more.
    await syncAll();
    await syncAll();
    await syncAll();
    clients.forEach((client) => client.takeActions());
    await syncAll();

    const contents = clients.map((client) => client.getContents());
    const finalWords = getObjectEntries(contents[0]!)
        .flatMap(([
            , text,
        ]) => getWords(text ?? ''));

    return {
        contents,
        lateActions: clients.flatMap((client) => client.takeActions()),
        lostWords: [...keptWords].filter((word) => !finalWords.includes(word)),
    };
}

describe('syncVault', () => {
    it('ends with equal devices and loses no text after random histories', async () => {
        for (const seed of createIntegerSequenceArray(1, 10)) {
            const {
                contents, lateActions, lostWords,
            } = await syncRandomly(seed);
            const [
                first,
                ...others
            ] = contents;

            expect(others, `seed ${seed}`).toEqual([
                first,
                first,
            ]);
            expect(lateActions, `seed ${seed}`).toEqual([]);
            expect(lostWords, `seed ${seed}`).toEqual([]);
        }
    });
});
