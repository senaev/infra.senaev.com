import { join } from 'node:path';

import { includeIgnoreFile } from '@eslint/compat';
import pluginJs from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import pluginImportX from 'eslint-plugin-import-x';
import pluginNoOnlyTests from 'eslint-plugin-no-only-tests';
import pluginReact from 'eslint-plugin-react';
import pluginReactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import noParenthesizedArrowBody from './eslint-rules/no-parenthesized-arrow-body.mjs';

const INDENT = 4;

const gitIgnorePath = join(import.meta.dirname, '.gitignore');
const reactRecommended = pluginReact.configs.flat.recommended;
const reactHooksRecommended = pluginReactHooks.configs.flat.recommended;
const callArgumentWrappers = `:matches(${[
    'AwaitExpression',
    'ChainExpression',
    'SpreadElement',
    'TSAsExpression',
    'TSInstantiationExpression',
    'TSNonNullExpression',
    'TSSatisfiesExpression',
    'TSTypeAssertion',
].join(', ')})`;

// Only tests and test utilities may import a test (`*.test.ts`) or a test utility (`*.test-util.ts`).
const TEST_FILES = [
    '**/*.test.*',
    '**/*.test-util.*',
];
const TEST_CODE_IMPORT_PATTERN = {
    regex: String.raw`\.test(-util)?(\.[a-z]+)?$`,
    message: 'Only *.test.* and *.test-util.* files may import a test or a test utility.',
};

const VAULT_FILE_ACCESS_MESSAGE = 'Read and write the vault through `VaultFileManager` (obsidian-sync/src/vault-store).';

// Native `Object.*` helpers and their typed senaev-utils replacements.
const UNTYPED_OBJECT_HELPERS = [
    [
        'keys',
        'getObjectKeys',
    ],
    [
        'values',
        'getObjectValues',
    ],
    [
        'entries',
        'getObjectEntries',
    ],
    [
        'fromEntries',
        'fromEntries',
    ],
    [
        'hasOwn',
        'hasOwnProperty',
    ],
];

/** @type {import('eslint').Linter.Config[]} */
export default [
    includeIgnoreFile(gitIgnorePath),
    {
        ignores: [
            '**/dist/**',
            // Vendored browser scripts and static demos are served as-is.
            'nextjs-app/public/**',
            // The Obsidian plugin uses its own ESLint rules in the release workflow.
            'obsidian-personal-tools/**',
        ],
    },
    { files: ['**/*.{js,mjs,cjs,ts,jsx,tsx}'] },
    {
        languageOptions: {
            globals: {
                ...globals.node,
                ...globals.browser,
            },
        },
    },
    pluginJs.configs.recommended,
    // No type-aware rules: they need a TypeScript program for every package, which took half of
    // the lint time. Type errors are the job of `npm run typecheck`.
    ...tseslint.configs.recommended,
    {
        files: ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
        languageOptions: reactRecommended.languageOptions,
        plugins: {
            ...reactRecommended.plugins,
            ...reactHooksRecommended.plugins,
        },
        settings: {
            react: {
                version: 'detect',
            },
        },
        rules: {
            ...reactRecommended.rules,
            ...reactHooksRecommended.rules,
            'react/jsx-boolean-value': [
                'error',
                'always',
            ],
            'react/react-in-jsx-scope': 'off',
            'react/jsx-indent': [
                'error',
                INDENT,
            ],
            'react/jsx-one-expression-per-line': [
                'error',
                { allow: 'literal' },
            ],
            'react/jsx-tag-spacing': [
                'error',
                {
                    closingSlash: 'never',
                    beforeSelfClosing: 'never',
                    afterOpening: 'never',
                    beforeClosing: 'never',
                },
            ],
            'react/jsx-curly-spacing': [
                'error',
                {
                    when: 'never',
                    children: true,
                },
                { allowMultiline: true },
            ],
            'react/jsx-curly-newline': [
                'error',
                {
                    singleline: 'consistent',
                    multiline: 'consistent',
                },
            ],
            'react/jsx-closing-bracket-location': [
                'error',
                'line-aligned',
            ],
            'react/jsx-curly-brace-presence': [
                'error',
                {
                    props: 'always',
                    children: 'always',
                },
            ],
            'react/jsx-first-prop-new-line': [
                'error',
                'multiline',
            ],
            'react/jsx-max-props-per-line': [
                'error',
                {
                    maximum: 1,
                    when: 'always',
                },
            ],
            'react/self-closing-comp': [
                'error',
                {
                    component: true,
                    html: true,
                },
            ],
            'react/jsx-wrap-multilines': [
                'error',
                {
                    declaration: 'never',
                    assignment: 'never',
                    return: 'never',
                    arrow: 'never',
                    condition: 'never',
                    logical: 'never',
                    prop: 'never',
                },
            ],
        },
    },
    {
        plugins: {
            '@stylistic': stylistic,
            'import-x': pluginImportX,
            'no-only-tests': pluginNoOnlyTests,
            local: { rules: { 'no-parenthesized-arrow-body': noParenthesizedArrowBody } },
        },
        rules: {
            'one-var': [
                'error',
                'never',
            ],
            '@stylistic/max-statements-per-line': [
                'error',
                { max: 1 },
            ],
            '@typescript-eslint/explicit-member-accessibility': [
                'error',
                {
                    accessibility: 'explicit',
                },
            ],
            'spaced-comment': [
                'error',
                'always',
                {
                    line: {
                        markers: ['/'],
                        exceptions: [
                            '-',
                            '+',
                        ],
                    },
                    block: {
                        markers: ['!'],
                        exceptions: ['*'],
                        balanced: true,
                    },
                },
            ],
            'import-x/no-unresolved': 'off',
            'import-x/named': 'off',
            'import-x/no-named-as-default': 'off',
            'import-x/order': [
                'error',
                {
                    groups: [
                        'builtin',
                        'external',
                        'parent',
                        'sibling',
                        'index',
                    ],
                    'newlines-between': 'always',
                },
            ],
            'consistent-return': 'error',
            'import-x/no-empty-named-blocks': 'error',
            'import-x/newline-after-import': [
                'error',
                {
                    count: 1,
                },
            ],
            '@stylistic/indent': [
                'error',
                INDENT,
                {
                    ignoredNodes: [
                        'FunctionExpression > .params > :matches(Identifier, AssignmentPattern, RestElement, TSParameterProperty)[decorators.length > 0]',
                        'ClassBody.body > PropertyDefinition[decorators.length > 0] > .key',
                    ],
                },
            ],
            'no-only-tests/no-only-tests': 'error',
            '@stylistic/member-delimiter-style': [
                'error',
                {
                    multiline: {
                        delimiter: 'semi',
                        requireLast: true,
                    },
                    singleline: {
                        delimiter: 'semi',
                        requireLast: false,
                    },
                    multilineDetection: 'brackets',
                },
            ],
            'linebreak-style': [
                'error',
                'unix',
            ],
            quotes: [
                'error',
                'single',
            ],
            'no-console': ['error'],
            '@stylistic/semi': [
                'error',
                'always',
            ],
            'no-trailing-spaces': 'error',
            'no-multi-spaces': 'error',
            '@stylistic/quote-props': [
                'error',
                'as-needed',
            ],
            'no-alert': 'error',
            'require-await': 'error',
            '@stylistic/key-spacing': [
                'error',
                {
                    beforeColon: false,
                    afterColon: true,
                },
            ],
            'class-methods-use-this': 'error',
            '@stylistic/type-annotation-spacing': [
                'error',
                {
                    before: true,
                    after: true,
                    overrides: {
                        colon: {
                            before: false,
                            after: true,
                        },
                    },
                },
            ],
            '@stylistic/type-generic-spacing': 'error',
            '@stylistic/type-named-tuple-spacing': 'error',
            'comma-dangle': [
                'error',
                {
                    arrays: 'always-multiline',
                    objects: 'always-multiline',
                    imports: 'always-multiline',
                    exports: 'always-multiline',
                    functions: 'never',
                },
            ],
            'comma-spacing': [
                'error',
                {
                    before: false,
                    after: true,
                },
            ],
            'semi-spacing': [
                'error',
                {
                    before: false,
                    after: true,
                },
            ],
            'no-shadow': [
                'error',
                { allow: ['this'] },
            ],
            'object-shorthand': [
                'error',
                'always',
            ],
            'no-useless-rename': [
                'error',
                {
                    ignoreDestructuring: false,
                    ignoreImport: false,
                    ignoreExport: false,
                },
            ],
            'object-curly-spacing': [
                'error',
                'always',
            ],
            'eol-last': [
                'error',
                'always',
            ],
            '@typescript-eslint/no-unused-vars': [
                'warn',
                {
                    args: 'all',
                    argsIgnorePattern: '^_',
                    caughtErrors: 'all',
                    caughtErrorsIgnorePattern: '^_',
                    destructuredArrayIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    ignoreRestSiblings: true,
                },
            ],
            '@typescript-eslint/no-empty-object-type': 'off',
            'no-unreachable': ['warn'],
            'space-in-parens': [
                'error',
                'never',
            ],
            'no-whitespace-before-property': 'error',
            'keyword-spacing': [
                'error',
                { after: true },
            ],
            '@typescript-eslint/member-ordering': 'error',
            'operator-linebreak': [
                'error',
                'none',
                {
                    overrides: {
                        '?': 'before',
                        ':': 'before',
                    },
                },
            ],
            curly: [
                'error',
                'all',
            ],
            'prefer-template': 'error',
            '@stylistic/template-tag-spacing': [
                'error',
                'never',
            ],
            '@stylistic/template-curly-spacing': [
                'error',
                'never',
            ],
            'multiline-ternary': [
                'error',
                'always-multiline',
            ],
            'comma-style': [
                'error',
                'last',
            ],
            '@stylistic/space-infix-ops': ['error'],
            '@stylistic/func-call-spacing': [
                'error',
                'never',
            ],
            'object-curly-newline': [
                'error',
                {
                    ObjectExpression: {
                        minProperties: 3,
                        multiline: true,
                        consistent: true,
                    },
                    ObjectPattern: {
                        minProperties: 3,
                        multiline: true,
                        consistent: true,
                    },
                    ImportDeclaration: {
                        minProperties: 3,
                        multiline: true,
                        consistent: true,
                    },
                    ExportDeclaration: {
                        minProperties: 3,
                        multiline: true,
                        consistent: true,
                    },
                },
            ],
            'array-element-newline': [
                'error',
                {
                    multiline: true,
                    minItems: 2,
                },
            ],
            'function-paren-newline': [
                'error',
                'multiline',
            ],
            'array-bracket-newline': [
                'error',
                {
                    multiline: true,
                    minItems: 2,
                },
            ],
            'arrow-parens': [
                'error',
                'always',
            ],
            'arrow-body-style': [
                'error',
                'as-needed',
                { requireReturnForObjectLiteral: true },
            ],
            'local/no-parenthesized-arrow-body': 'error',
            '@stylistic/no-extra-parens': [
                'error',
                'functions',
            ],
            'brace-style': [
                'error',
                '1tbs',
                { allowSingleLine: false },
            ],
            'object-property-newline': [
                'error',
                {
                    allowAllPropertiesOnSameLine: false, // Ensure every property is on its own line
                },
            ],
            'no-multiple-empty-lines': [
                'error',
                {
                    max: 1, // Allow at most 1 consecutive blank line
                    maxEOF: 0, // No blank lines at the end of a file
                    maxBOF: 0, // No blank lines at the beginning of a file
                },
            ],

            /// /////////

            'prefer-destructuring': [
                'error',
                {
                    VariableDeclarator: {
                        object: true,
                    },
                    AssignmentExpression: {},
                },
                { enforceForRenamedProperties: false },
            ],
            'no-new': 'error',
            'no-throw-literal': 'error',
            'prefer-promise-reject-errors': 'error',
            'max-params': [
                'error',
                4,
            ],
            'no-useless-return': 'error',
            'no-void': [
                'error',
                { allowAsStatement: true },
            ],

            'valid-typeof': 'error',
            'no-unneeded-ternary': 'error',
            'no-nested-ternary': 'error',
            eqeqeq: [
                'error',
                'smart',
            ],
            'no-return-assign': [
                'error',
                'always',
            ],
            '@typescript-eslint/no-unused-expressions': [
                'error',
                {
                    allowTernary: true,
                    allowShortCircuit: true,
                },
            ],
            'no-shadow-restricted-names': 'error',
            'no-restricted-globals': 'error',
            'prefer-arrow-callback': 'error',
            'no-duplicate-imports': 'error',
            '@typescript-eslint/no-shadow': 'error',
            '@typescript-eslint/ban-ts-comment': [
                'error',
                { 'ts-ignore': 'allow-with-description' },
            ],
            '@stylistic/padding-line-between-statements': [
                'error',
                {
                    blankLine: 'always',
                    prev: 'block-like',
                    next: '*',
                },
                {
                    blankLine: 'always',
                    prev: [
                        'const',
                        'let',
                        'var',
                    ],
                    next: '*',
                },
                {
                    blankLine: 'any',
                    prev: [
                        'const',
                        'let',
                        'var',
                    ],
                    next: [
                        'const',
                        'let',
                        'var',
                    ],
                },
                {
                    blankLine: 'always',
                    prev: '*',
                    next: 'return',
                },
                {
                    blankLine: 'always',
                    prev: [
                        'enum',
                        'interface',
                        'type',
                    ],
                    next: '*',
                },
            ],
            // TS handles it
            'no-undef': 'off',
            'no-empty': [
                'error',
                { allowEmptyCatch: true },
            ],
            'no-restricted-syntax': [
                'error',
                {
                    selector: [
                        'LogicalExpression[operator=/^[&|]{2}$/] > LogicalExpression[operator=/^[&|]{2}$/] > LogicalExpression[operator=/^[&|]{2}$/]',
                        'LogicalExpression[operator=/^[&|]{2}$/][left.operator=/^[&|]{2}$/][right.operator=/^[&|]{2}$/]',
                    ].join(', '),
                    message: 'Use at most two && or || operators per expression. Split this into smaller conditions.',
                },
                {
                    selector: [
                        'BinaryExpression[operator=/^[!=]==?$/][left.type="UnaryExpression"][left.operator="typeof"]:matches([right.value=/^(string|number|boolean|function)$/], [right.type="TemplateLiteral"][right.expressions.length=0][right.quasis.0.value.cooked=/^(string|number|boolean|function)$/])',
                        'BinaryExpression[operator=/^[!=]==?$/][right.type="UnaryExpression"][right.operator="typeof"]:matches([left.value=/^(string|number|boolean|function)$/], [left.type="TemplateLiteral"][left.expressions.length=0][left.quasis.0.value.cooked=/^(string|number|boolean|function)$/])',
                    ].join(', '),
                    message: 'Use the corresponding senaev-utils guard (isString, isNumber, isBoolean, or isFunction).',
                },
                {
                    selector: 'ReturnStatement > ConditionalExpression.argument',
                    message: 'Do not return a ternary. Use a guard clause: `if (condition) { return a; }`, then `return b;`.',
                },
                {
                    selector: 'CallExpression[callee.name=onBeforeMount]',
                    message:
            'Affecting template in onBeforeMount can lead to rehydration mismatches',
                },
                {
                    selector: [
                        'CallExpression > CallExpression.arguments',
                        // Inside the argument, every ancestor of the call must be a wrapper.
                        `CallExpression > ${callArgumentWrappers}.arguments:has(CallExpression:not(:not(${callArgumentWrappers}) CallExpression))`,
                    ].join(', '),
                    message: 'Assign the result of this call to a variable and pass the variable as the argument.',
                },
            ],
            'no-extra-semi': 'error',
            semi: [
                'error',
                'always',
            ],
            '@stylistic/space-unary-ops': [
                'error',
                {},
            ],
            '@stylistic/padded-blocks': [
                'error',
                {
                    blocks: 'never',
                    classes: 'never',
                    switches: 'never',
                },
            ],
        },
    },
    {
        // The native Object helpers lose key and value types; senaev-utils has typed ones.
        files: ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
        // Standalone scripts run without application modules.
        ignores: ['projects/**'],
        rules: {
            'no-restricted-properties': [
                'error',
                ...UNTYPED_OBJECT_HELPERS.map(([
                    property,
                    replacement,
                ]) => {
                    return {
                        object: 'Object',
                        property,
                        message: `Use the typed \`${replacement}\` from senaev-utils/src/utils/Object.`,
                    };
                }),
                {
                    property: 'hasOwnProperty',
                    message: 'Use the typed `hasOwnProperty` from senaev-utils/src/utils/Object.',
                },
            ],
        },
    },
    {
        files: ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
        ignores: TEST_FILES,
        rules: {
            'no-restricted-imports': [
                'error',
                { patterns: [TEST_CODE_IMPORT_PATTERN] },
            ],
        },
    },
    {
        // Only the vault store reads and writes the vault. This is the typescript-eslint version of
        // the rule, so it does not replace the options of `no-restricted-imports`.
        files: ['obsidian-sync/src/**/*.ts'],
        ignores: [
            ...TEST_FILES,
            'obsidian-sync/src/vault-store/**',
            // The byte reader that the store uses.
            'obsidian-sync/src/vault-tools/access/vaultFiles.ts',
            // `@fastify/static` can read only from the disk.
            'obsidian-sync/src/server/registerPublicStaticRoutes.ts',
            // Watches for the changes by `ob`, and reads no files.
            'obsidian-sync/src/telegram-post-sync/watchVaultForNoteChanges.ts',
        ],
        rules: {
            '@typescript-eslint/no-restricted-imports': [
                'error',
                {
                    paths: [
                        {
                            name: 'senaev-utils/src/files/readTextFile',
                            importNames: ['readTextFile'],
                            message: VAULT_FILE_ACCESS_MESSAGE,
                        },
                    ],
                    patterns: [
                        {
                            regex: String.raw`^(node:)?fs(/|$)`,
                            message: VAULT_FILE_ACCESS_MESSAGE,
                        },
                        {
                            regex: '^senaev-utils/src/(utils/fs/|files/(withExclusiveFileWrite|updateTextFileExclusively)$)',
                            allowTypeImports: true,
                            message: VAULT_FILE_ACCESS_MESSAGE,
                        },
                    ],
                },
            ],
        },
    },
    {
        // Business code may use neutral capabilities/helpers, never a transport or queue.
        // A later block replaces the whole no-restricted-imports option, so it repeats the
        // test code pattern.
        files: [
            'senaev-utils/src/commands/**/*.ts',
            'senaev-utils/src/files/**/*.ts',
            'code-tools/src/tools/*Command.ts',
            'code-tools/src/tools/projectAccess.ts',
            'obsidian-sync/src/vault-tools/tools/*Command.ts',
            'obsidian-sync/src/vault-tools/access/**/*.ts',
            'obsidian-sync/src/vault-tools/markdown/**/*.ts',
            'obsidian-sync/src/vault-tools/noteScope.ts',
        ],
        ignores: TEST_FILES,
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        TEST_CODE_IMPORT_PATTERN,
                        {
                            group: [
                                '**/toolServer/**',
                                '**/operations/**',
                                '**/server/**',
                                '**/*Tool',
                                '**/*Tool.ts',
                                '**/*Server',
                                '**/*Server.ts',
                            ],
                            message: 'Business commands and neutral helpers must not depend on transport adapters or operation management.',
                        },
                        {
                            regex: String.raw`(^|/)(codeTools|vaultTools)(\.ts)?$`,
                            message: 'Business modules must not import adapter registries.',
                        },
                    ],
                },
            ],
        },
    },
];
