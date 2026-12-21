import type { Node, Parent } from 'mdast';

import { parseMarkdown } from '../obsidianMarkdown/parseMarkdown';

function findListItemEndLine(node: Node, line: number): number | null {
    const { position } = node;

    if (position === undefined || line < position.start.line || line > position.end.line) {
        return null;
    }

    if (node.type === 'listItem' && position.start.line === line) {
        return position.end.line;
    }

    for (const child of (node as Partial<Parent>).children ?? []) {
        const endLine = findListItemEndLine(child, line);

        if (endLine !== null) {
            return endLine;
        }
    }

    return null;
}

/** The last line of the list item that starts on `line` (1-based), including its nested content. */
export function getReminderEndLine(content: string, line: number): number {
    const root = parseMarkdown(content);

    return findListItemEndLine(root, line) ?? line;
}
