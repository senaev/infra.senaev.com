/**
 * Disallow parentheses around an arrow function's expression body: `(x) => (x + 1)`.
 * Object literals and sequence expressions still need them, but `arrow-body-style`
 * already turns object-literal bodies into blocks.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
export default {
    meta: {
        type: 'layout',
        fixable: 'code',
        schema: [],
        messages: {
            parenthesized: 'Remove the parentheses around the arrow function body.',
        },
    },
    create(context) {
        const { sourceCode } = context;

        return {
            ArrowFunctionExpression(node) {
                const { body } = node;

                if (body.type === 'BlockStatement' || body.type === 'ObjectExpression' || body.type === 'SequenceExpression') {
                    return;
                }

                const opening = sourceCode.getTokenBefore(body);
                const closing = sourceCode.getTokenAfter(body);

                if (opening?.value !== '(' || closing?.value !== ')') {
                    return;
                }

                context.report({
                    node: body,
                    messageId: 'parenthesized',
                    fix: (fixer) => [
                        fixer.remove(opening),
                        fixer.remove(closing),
                    ],
                });
            },
        };
    },
};
