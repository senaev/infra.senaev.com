import { configDefaults, defineConfig } from 'vitest/config';

// Projects are rooted in each package directory so that relative paths,
// tsconfig and node_modules resolve exactly as they would if the package still ran
// vitest itself. Packages keep their own dependencies; only the runner is shared.
//
// Everything runs under the node environment. The single test that needs a DOM asks for
// one with a `@vitest-environment jsdom` docblock at the top of the file.
const PACKAGES = [
    'claude-code',
    'codex',
    'cluster-helper',
    'code-tools',
    'llm-workspace-telegram-login',
    'media-server-helper',
    'llm-secrets',
    'nextjs-app',
    'node-shell',
    'obsidian-sync',
    'senaev-utils',
    'vpn-subscription',
];

// In every package, node:fs and node:fs/promises are memfs in tests, so no test touches the disk.
const IN_MEMORY_FILE_SYSTEM = '../senaev-utils/src/files/test-utils/inMemoryFileSystem.test-util.ts';

// obsidian-sync validates its environment at import time, so its tests need values in place
// before the module graph is evaluated. Its SQLite engine runs in the test thread.
const SETUP_FILES: Record<string, string[]> = {
    'obsidian-sync': [
        './vitest.setup.test-util.ts',
        IN_MEMORY_FILE_SYSTEM,
        './src/vault-tools/sqlite/test-utils/mockRunSqliteQuery.test-util.ts',
    ],
};

// The only packages whose tests see the real disk, and why.
const REAL_FILE_SYSTEM: Record<string, string> = {
    // The tests make their certificates with the production createCertificates: openssl
    // writes them to a temporary folder, which is removed at once.
    'llm-secrets': 'openssl',
    // The page template is read from the package; nothing is written.
    'vpn-subscription': 'reads its template',
};

// Integration tests that make file diffs in the test thread. The mock replaces a module of the
// senaev-utils copy it is loaded from, so it must come from the copy that the package imports:
// obsidian-sync pins a published version, code-tools links the folder.
const FILE_DIFF_MOCKS: Record<string, string[]> = {
    'code-tools': ['../senaev-utils/src/files/test-utils/mockFileDiff.test-util.ts'],
    'obsidian-sync': ['./node_modules/senaev-utils/src/files/test-utils/mockFileDiff.test-util.ts'],
};

// Test files share workers; this setup file runs first and resets what the file before left.
const FRESH_TEST_FILE = '../senaev-utils/src/test-utils/freshTestFile.test-util.ts';

function setupFiles(name: string): string[] {
    const own = name in REAL_FILE_SYSTEM
        ? SETUP_FILES[name] ?? []
        : SETUP_FILES[name] ?? [IN_MEMORY_FILE_SYSTEM];

    return [
        FRESH_TEST_FILE,
        ...own,
    ];
}

export default defineConfig({
    test: {
        maxWorkers: '100%',
        // Keeps the transformed modules in node_modules/.vitest-cache, so a run transforms only
        // the files that changed since the last one.
        fsModuleCache: true,
        projects: PACKAGES.flatMap((name) => {
            const unit = {
                test: {
                    name: `${name}-unit`,
                    slowTestThreshold: 100,
                    root: `./${name}`,
                    environment: 'node',
                    // Test files share worker threads: starting a worker for each file took
                    // most of the run. FRESH_TEST_FILE gives each file a clean start.
                    pool: 'threads',
                    isolate: false,
                    include: ['**/*.test.?(c|m)[jt]s?(x)'],
                    exclude: [
                        ...configDefaults.exclude,
                        '**/*.integration.test.ts',
                    ],
                    setupFiles: setupFiles(name),
                },
            };

            const integration = {
                test: {
                    name: `${name}-integration`,
                    root: `./${name}`,
                    environment: 'node',
                    pool: 'threads',
                    isolate: false,
                    include: ['**/*.integration.test.ts'],
                    setupFiles: [
                        ...setupFiles(name),
                        ...FILE_DIFF_MOCKS[name] ?? [],
                    ],
                },
            };

            return [
                unit,
                integration,
            ];
        }),
    },
});
