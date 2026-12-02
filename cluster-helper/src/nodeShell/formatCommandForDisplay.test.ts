import {
    describe, expect, it,
} from 'vitest';

import { formatCommandForDisplay } from './formatCommandForDisplay';

describe('formatCommandForDisplay', () => {
    it('puts statements, loop bodies and command operators on their own lines', () => {
        const formatted = formatCommandForDisplay('echo a; for s in 1 2; do ping -c 1 $s 2>&1 | tail -1; done | awk \'{n++}\' && echo ok || echo failed');

        const expected = [
            'echo a',
            'for s in 1 2; do',
            '  ping -c 1 $s 2>&1 \\',
            '    | tail -1',
            'done \\',
            '  | awk \'{n++}\' \\',
            '  && echo ok \\',
            '  || echo failed',
        ].join('\n');

        expect(formatted).toBe(expected);
    });

    it('keeps the condition of a loop on its line and adds no blank lines', () => {
        const formatted = formatCommandForDisplay('ps | while read -r pid; do\n    echo "$pid"\ndone\n\nif [ -f x ]; then cat x; fi');
        const expected = [
            'ps \\',
            '  | while read -r pid; do',
            '    echo "$pid"',
            '  done',
            '',
            'if [ -f x ]; then',
            '  cat x',
            'fi',
        ].join('\n');

        expect(formatted).toBe(expected);
    });

    it('keeps pipes inside command substitutions on one line', () => {
        const formatted = formatCommandForDisplay('echo "$(ps -e | wc -l)" |& cat');

        expect(formatted).toBe('echo "$(ps -e | wc -l)" \\\n  |& cat');
    });

    it('finds operators after multi-byte characters', () => {
        const formatted = formatCommandForDisplay('echo "ünïcode → ✅" | cat');

        expect(formatted).toBe('echo "ünïcode → ✅" \\\n  | cat');
    });

    it('keeps the text of quotes and here-documents', () => {
        const formatted = formatCommandForDisplay('awk \'a | b; c\' <<\'X\'\n   keep  ;  | \nX');

        expect(formatted).toBe('awk \'a | b; c\' << \'X\'\n   keep  ;  | \nX');
    });

    it('shows the original command when it does not parse', () => {
        const formatted = formatCommandForDisplay('echo "unterminated | cat');

        expect(formatted).toBe('echo "unterminated | cat');
    });
});
