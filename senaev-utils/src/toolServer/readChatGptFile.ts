import { validateDownloadUrl } from '../files/downloadChatGptFile';

import {
    optionalString, readToolArguments, requiredNonEmptyString,
} from './toolArguments';

export type ChatGptFile = {
    fileId: string;
    downloadUrl: string;
    mimeType: string | undefined;
    fileName: string | undefined;
};

/** Reads and checks a tool argument of `CHATGPT_FILE_PARAMETER_SCHEMA`, before any download. */
export function readChatGptFile(value: unknown): ChatGptFile {
    const file = readToolArguments(value, [
        'download_url',
        'file_id',
        'mime_type',
        'file_name',
    ]);
    const downloadUrl = requiredNonEmptyString(file, 'download_url', 16384);

    validateDownloadUrl(downloadUrl);

    return {
        fileId: requiredNonEmptyString(file, 'file_id', 512),
        downloadUrl,
        mimeType: optionalString(file, 'mime_type', 256),
        fileName: optionalString(file, 'file_name', 1024),
    };
}
