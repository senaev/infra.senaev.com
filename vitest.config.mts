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
    'mitm-proxy',
    'nextjs-app',
    'node-shell',
    'obsidian-sync',
    'senaev-utils',
    'vpn-subscription',
];

// In every package, node:fs and node:fs/promises are memfs in tests, so no test touches the disk.
const IN_MEMORY_FILE_SYSTEM = '../senaev-utils/src/files/test-utils/inMemoryFileSystem.test-util.ts';

// obsidian-sync validates its environment at import time, so its tests need values in place
// before the module graph is evaluated. Its CSV engine runs in the test thread.
const SETUP_FILES: Record<string, string[]> = {
    'obsidian-sync': [
        './vitest.setup.test-util.ts',
        IN_MEMORY_FILE_SYSTEM,
        './src/vault-tools/csv/test-utils/mockRunCsvQuery.test-util.ts',
    ],
};

// The only packages whose tests see the real disk, and why.
const REAL_FILE_SYSTEM: Record<string, string> = {
    // The tests make their certificates with the production createCertificates: openssl
    // writes them to a temporary folder, which is removed at once.
    'mitm-proxy': 'openssl',
    // The page template is read from the package; nothing is written.
    'vpn-subscription': 'reads its template',
};

function setupFiles(name: string): string[] {
    if (name in REAL_FILE_SYSTEM) {
        return SETUP_FILES[name] ?? [];
    }

    return SETUP_FILES[name] ?? [IN_MEMORY_FILE_SYSTEM];
}

// Only these audited, deterministic utility tests share workers. Keep module mocks,
// environment mutations, DOM, filesystem and process tests isolated. New directories
// stay isolated until reviewed; do not turn isolation off for an entire service.
const REUSABLE_UTIL_TESTS = [
    'src/types/**/*.test.ts',
    ...[
        'Array',
        'CircularBuffer',
        'Date',
        'Deque',
        'Error',
        'Function',
        'Latch',
        'Map',
        'Math',
        'MinHeap',
        'MinHeapUniqueNumber',
        'MinMaxHeap',
        'Number',
        'Object',
        'Pagination',
        'Ranges',
        'Signal',
        'String',
        'binarySearch',
        'binarySearchClosest',
        'getPrimeNumbersWithEratosthenesSieve',
        'random',
    ].map((folder) => `src/utils/${folder}/**/*.test.ts`),
];

export default defineConfig({
    test: {
        maxWorkers: '100%',
        // Keeps the transformed modules in node_modules/.vitest-cache, so a run transforms only
        // the files that changed since the last one.
        fsModuleCache: true,
        projects: PACKAGES.flatMap((name) => {
            const isolated = {
                test: {
                    name: `${name}-unit`,
                    slowTestThreshold: 100,
                    root: `./${name}`,
                    environment: 'node',
                    // Each file still gets a fresh module graph; a thread starts faster than a process.
                    pool: 'threads',
                    include: ['**/*.test.?(c|m)[jt]s?(x)'],
                    exclude: [
                        ...configDefaults.exclude,
                        '**/*.integration.test.ts',
                    ],
                    ...name === 'senaev-utils'
                        ? {
                            exclude: [
                                ...configDefaults.exclude,
                                '**/*.integration.test.ts',
                                ...REUSABLE_UTIL_TESTS,
                            ],
                        }
                        : {},
                    setupFiles: setupFiles(name),
                },
            };

            const integration = {
                test: {
                    name: `${name}-integration`,
                    root: `./${name}`,
                    environment: 'node',
                    pool: 'threads',
                    include: ['**/*.integration.test.ts'],
                    setupFiles: [
                        ...setupFiles(name),
                        ...[
                            'code-tools',
                            'obsidian-sync',
                        ].includes(name)
                            ? ['../senaev-utils/src/files/test-utils/mockFileDiff.test-util.ts']
                            : [],
                    ],
                },
            };

            return name === 'senaev-utils'
                ? [
                    isolated,
                    integration,
                    {
                        test: {
                            name: 'senaev-utils-pure',
                            slowTestThreshold: 100,
                            root: './senaev-utils',
                            environment: 'node',
                            pool: 'threads',
                            isolate: false,
                            include: REUSABLE_UTIL_TESTS,
                            exclude: [
                                ...configDefaults.exclude,
                                '**/*.integration.test.ts',
                            ],
                        },
                    },
                ]
                : [
                    isolated,
                    integration,
                ];
        }),
    },
});
