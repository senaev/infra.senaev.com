import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'tests-dist',
		'esbuild.config.mjs',
		'esbuild.tests.mjs',
		'version-bump.mjs',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mjs', 'eslint.config.mts'],
				},
				tsconfigRootDir: import.meta.dirname,
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		rules: {
			'obsidianmd/ui/sentence-case': ['error', {
				brands: ['Google', 'Google Translate', 'Tasks'],
			}],
		},
	},
	{
		files: ['src/sync/registerVaultSync.ts'],
		// Only here `fetch` is allowed: the sync cancels its requests, and `requestUrl` of Obsidian cannot do it.
		// The other globals of the recommended config stay forbidden.
		rules: { 'no-restricted-globals': ['warn', 'app', 'localStorage'] },
	},
	{
		files: ['src/**/*.test.ts'],
		languageOptions: { globals: globals.node },
		// Tests run in Node; the shipped plugin must remain browser-compatible.
		rules: { 'import/no-nodejs-modules': 'off' },
	},
	{
		files: ['src/**/*.test-util.ts'],
		// The class `TFile` exists only inside Obsidian, so a stub of a file needs a cast.
		rules: { 'obsidianmd/no-tfile-tfolder-cast': 'off' },
	},
);
