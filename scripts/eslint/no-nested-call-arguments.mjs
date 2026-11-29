const callResultWrappers = new Set([
    'AwaitExpression',
    'ChainExpression',
    'SpreadElement',
    'TSAsExpression',
    'TSInstantiationExpression',
    'TSNonNullExpression',
    'TSSatisfiesExpression',
    'TSTypeAssertion',
]);

/** @type {import('eslint').Rule.RuleModule} */
export const noNestedCallArguments = {
    meta: {
        type: 'suggestion',
        schema: [],
        messages: {
            extractCall: 'Assign the result of this call to a variable and pass the variable as the argument.',
        },
    },
    create(context) {
        return {
            CallExpression(node) {
                let argument = node;

                while (callResultWrappers.has(argument.parent.type)) {
                    argument = argument.parent;
                }

                const { parent } = argument;

                if (parent.type === 'CallExpression' && parent.arguments.includes(argument)) {
                    context.report({
                        node,
                        messageId: 'extractCall',
                    });
                }
            },
        };
    },
};
