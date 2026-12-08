import { fetchNotesRemote } from 'utils/Notes/notesRemoteFetch';

const FIRST_DELIMITER = '---\n';
const SECOND_DELIMITER = '\n---\n';

function removeFrontmatter(markdown: string): string {
    const trimmed = markdown.trim();

    if (!trimmed.startsWith(FIRST_DELIMITER)) {
        return markdown;
    }

    const secondDelimiter = trimmed.indexOf(SECOND_DELIMITER, FIRST_DELIMITER.length);

    if (secondDelimiter === -1) {
        return markdown;
    }

    return trimmed.substring(secondDelimiter + SECOND_DELIMITER.length);
}

export async function getNoteFromRemote(noteName: string): Promise<string | null> {
    const path = `/?note=${encodeURIComponent(noteName)}`;

    const response = await fetchNotesRemote(path);

    if (response.status === 404) {
        // Drain the body instead of response.body?.cancel(): cancel() can hang
        // indefinitely against a keep-alive connection, stalling the request.
        await response.text();

        return null;
    }

    if (!response.ok) {
        await response.text();
        throw new Error(`Failed to fetch note "${noteName}": HTTP ${response.status}`);
    }

    const content = await response.text();

    return removeFrontmatter(content);
}
