import { randomUUID } from 'node:crypto';

import { createCommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import { readExpectedHash } from 'senaev-utils/src/toolServer/expectedHashArguments';
import { requiredNonEmptyString } from 'senaev-utils/src/toolServer/toolArguments';
import { MAX_FILE_BYTES } from 'senaev-utils/src/files/readTextFile';
import type { CommandExecution } from 'senaev-utils/src/commands/CommandExecution';

import { assertByteHash } from '../../vault-store/fileBytes';
import { assertFilePath } from '../access/vaultFiles';
import { normalizeVaultPath } from '../access/vaultAccess';
import { readVaultNotes } from '../access/readVaultNotes';
import { createLinkIndex, resolveLink } from '../markdown/resolveLink';
import { readVaultToolArguments } from '../toolArguments';
import type { VaultToolsConfig } from '../vaultToolsConfig';

function parse(input: unknown) {
    const args = readVaultToolArguments(input, 'delete');

    const rawPath = requiredNonEmptyString(args, 'path');

    return {
        path: normalizeVaultPath(rawPath),
        expectedHash: readExpectedHash(args, 'expectedHash'),
    };
}

async function trash(config: VaultToolsConfig, input: ReturnType<typeof parse>, execution: CommandExecution) {
    const trashPath = `.trash/mcp/${randomUUID()}/${input.path}`;

    assertFilePath(config, input.path);
    const data = await config.files.read({
        path: input.path,
        maxBytes: MAX_FILE_BYTES,
        execution,
    });

    assertByteHash(data, input.expectedHash);
    const notes = await readVaultNotes(config, execution);
    const index = createLinkIndex(notes.files, notes.aliasesByNote);
    const backlinks: { path: string; line: number }[] = [];

    for (const [
        path,
        { links },
    ] of notes.linksByNote) {
        await execution.checkpoint();
        if (path === input.path) {
            continue;
        }

        for (const link of links) {
            const target = resolveLink(index, path, link);

            if (target.status === 'resolved' && target.path === input.path) {
                backlinks.push({
                    path,
                    line: link.line,
                });
            }
        }
    }

    await config.files.write({
        writes: [
            {
                operation: 'move',
                path: input.path,
                newPath: trashPath,
                expectedHash: input.expectedHash,
            },
        ],
        execution,
    });

    return {
        path: input.path,
        trashPath,
        hash: input.expectedHash,
        size: data.length,
        backlinkCount: backlinks.length,
        backlinks: backlinks.slice(0, 50),
        ...notes.scan,
    };
}

export const deleteTool = createCommandAdapter(parse, trash);
