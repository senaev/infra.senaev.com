import type {
    Heading, Node, Paragraph, PhrasingContent, RootContent, TableCell,
} from 'mdast';

import { parseMarkdown } from '../obsidianMarkdown/parseMarkdown';

/**
 * The note that defines a diary tracking item (a score or a check): a level-one title and `##` sections
 * with fixed names. Other sections, such as dated logs, may follow; level-three headings stay in their section.
 */

export type TrackingNoteSection = { heading: Heading; blocks: RootContent[] };

export type TrackingNote = {
    /** The note text with `\n` line ends, which the positions of the blocks point into. */
    note: string;
    /** The blocks of the note, without the frontmatter. */
    blocks: RootContent[];
    /** The `##` sections by their heading text; a repeated heading has several. */
    sections: Map<string, TrackingNoteSection[]>;
};

/** A broken tracking note: `line` is the line of the note to fix, or `null` for a missing part. */
export class DiaryTrackingNoteError extends Error {
    public readonly line: number | null;

    public constructor(message: string, node: Node | undefined) {
        super(message);
        this.line = node?.position?.start.line ?? null;
    }
}

export function parsedText(node: Heading | Paragraph | PhrasingContent | TableCell): string {
    if ('children' in node) {
        return node.children.map(parsedText).join('');
    }

    if (node.type === 'text' || node.type === 'inlineCode') {
        return node.value;
    }

    if ('alt' in node) {
        return node.alt ?? '';
    }

    return '';
}

export function isNonemptyParagraph(node: RootContent | undefined): boolean {
    return node?.type === 'paragraph' && parsedText(node).trim() !== '';
}

/** The Markdown of `nodes` as written in `note`, from the first to the last. */
export function originalMarkdown(note: string, nodes: readonly Node[]): string {
    const start = nodes[0]?.position?.start.offset;
    const end = nodes[nodes.length - 1]?.position?.end.offset;

    if (start === undefined || end === undefined) {
        return '';
    }

    return note.slice(start, end).trim();
}

export function readTrackingNote(content: string): TrackingNote {
    const note = content.replaceAll('\r\n', '\n');
    const { children } = parseMarkdown(note);
    const blocks = children[0]?.type === 'yaml' ? children.slice(1) : children;
    const sections = new Map<string, TrackingNoteSection[]>();
    let section: TrackingNoteSection | undefined;

    for (const block of blocks) {
        if (block.type !== 'heading' || block.depth > 2) {
            section?.blocks.push(block);
            continue;
        }

        if (block.depth === 1) {
            section = undefined;
            continue;
        }

        const heading = parsedText(block).trim();
        const matches = sections.get(heading) ?? [];

        section = {
            heading: block,
            blocks: [],
        };
        matches.push(section);
        sections.set(heading, matches);
    }

    return {
        note,
        blocks,
        sections,
    };
}

/** The title of the note: its first block, the only level-one heading. */
export function readTrackingNoteTitle({ note, blocks }: TrackingNote): string {
    const [title] = blocks;

    if (title?.type !== 'heading' || title.depth !== 1 || parsedText(title).trim() === '') {
        throw new DiaryTrackingNoteError('The note must start with a level-one title', title);
    }

    const extraTitle = blocks.slice(1).find((block) => block.type === 'heading' && block.depth === 1);

    if (extraTitle !== undefined) {
        throw new DiaryTrackingNoteError('The note must have only one level-one title', extraTitle);
    }

    return originalMarkdown(note, title.children);
}

/** The section `heading`, which the note must have exactly once. */
export function readRequiredSection({ sections }: TrackingNote, heading: string): TrackingNoteSection {
    const [
        first,
        duplicate,
    ] = sections.get(heading) ?? [];

    if (first === undefined) {
        throw new DiaryTrackingNoteError(`The ${heading} section is missing`, undefined);
    }

    if (duplicate !== undefined) {
        throw new DiaryTrackingNoteError(`The ${heading} section appears more than once`, duplicate.heading);
    }

    return first;
}

/** The one paragraph of the section `heading`, e.g. the key question. */
export function readOneParagraphSection(trackingNote: TrackingNote, heading: string): string {
    const section = readRequiredSection(trackingNote, heading);

    if (section.blocks.length !== 1 || !isNonemptyParagraph(section.blocks[0])) {
        throw new DiaryTrackingNoteError(`${heading} must contain one paragraph`, section.heading);
    }

    return originalMarkdown(trackingNote.note, section.blocks);
}
