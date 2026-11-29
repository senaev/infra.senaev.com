import {
    describe, expect, it,
} from 'vitest';

import { shellQuote } from './shellQuote';

describe('shellQuote', () => {
    it('wraps a value in single quotes', () => {
        const shellQuoteResult = shellQuote('echo $HOME; rm -rf /');

        expect(shellQuoteResult).toBe('\'echo $HOME; rm -rf /\'');
    });

    it('closes the quotes around a single quote and escapes it', () => {
        const shellQuoteResult = shellQuote('it\'s');

        expect(shellQuoteResult).toBe('\'it\'\\\'\'s\'');
    });

    it('quotes an empty value as an empty argument', () => {
        const shellQuoteResult = shellQuote('');

        expect(shellQuoteResult).toBe('\'\'');
    });
});
