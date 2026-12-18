import type { CommandAdapter } from 'senaev-utils/src/toolServer/createCommandAdapter';
import type { VaultCommandName } from 'senaev-utils/src/obsidianVaultTools/vaultCommands';

import { csvQueryTool } from './tools/csvQueryTool';
import { sqliteQueryTool } from './tools/sqliteQueryTool';
import { downloadTool, downloadChunkTool } from './tools/downloadTool';
import { uploadTool } from './tools/uploadTool';
import { deleteTool } from './tools/deleteTool';
import { createTool } from './tools/createTool';
import { diaryAppendTool } from './tools/diaryAppendTool';
import { diaryTrackingSetTool } from './tools/diaryTrackingSetTool';
import { linksTool } from './tools/linksTool';
import { listTool } from './tools/listTool';
import { moveTool } from './tools/moveTool';
import { patchTool } from './tools/patchTool';
import { readTool } from './tools/readTool';
import { searchTool } from './tools/searchTool';
import { remindersCreateTool } from './tools/remindersCreateTool';
import { remindersListTool } from './tools/remindersListTool';
import { remindersUpdateTool } from './tools/remindersUpdateTool';
import type { VaultToolsConfig } from './vaultToolsConfig';

export type VaultTool = CommandAdapter<VaultToolsConfig>;

/** Domain command registry; missing implementations fail to compile. */
export const VAULT_TOOLS: Readonly<Record<VaultCommandName, VaultTool>> = {
    csv_query: csvQueryTool,
    sqlite_query: sqliteQueryTool,
    download: downloadTool,
    download_chunk: downloadChunkTool,
    upload: uploadTool,
    delete: deleteTool,
    list: listTool,
    search: searchTool,
    read: readTool,
    links: linksTool,
    create: createTool,
    patch: patchTool,
    move: moveTool,
    diary_append: diaryAppendTool,
    diary_tracking_set: diaryTrackingSetTool,
    reminders_list: remindersListTool,
    reminders_create: remindersCreateTool,
    reminders_update: remindersUpdateTool,
};
