import { basename } from 'path';

import { fetchNotesRemote } from 'utils/Notes/notesRemoteFetch';
import { notFound } from 'next/navigation';
import { NextResponse } from 'next/server';

export async function GET(request: Request): Promise<NextResponse> {
    const fileName = basename(request.url);
    const decodedId = decodeURIComponent(fileName);

    const path = `/?file=${encodeURIComponent(decodedId)}`;
    const response = await fetchNotesRemote(path);

    if (!response.ok) {
        return notFound();
    }

    const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
    const buffer = await response.arrayBuffer();

    return new NextResponse(buffer, {
        status: 200,
        statusText: 'OK',
        headers: {
            'content-type': contentType,
        },
    });
}
