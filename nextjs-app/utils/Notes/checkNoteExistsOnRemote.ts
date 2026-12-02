import { fetchNotesRemote } from 'utils/Notes/notesRemoteFetch';

export async function checkNoteExistsOnRemote(noteName: string): Promise<boolean> {
    const path = `/?note=${encodeURIComponent(noteName)}`;

    try {
        const response = await fetchNotesRemote(path);

        // Drain the body instead of response.body?.cancel(): cancel() can hang
        // indefinitely against a keep-alive connection, stalling the request.
        await response.text();

        return response.status === 200;
    } catch {
        return false;
    }
}
