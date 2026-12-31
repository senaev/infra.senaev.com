import { type IconName, Platform, type Plugin, setIcon, setTooltip } from 'obsidian';
import type { ClientSyncAction } from 'senaev-utils/src/obsidianSync/ClientSyncAction';
import { createHttpSyncApi, type SyncHttpRequest } from 'senaev-utils/src/obsidianSync/createHttpSyncApi';
import { startSyncLoop, type SyncLoop } from 'senaev-utils/src/obsidianSync/startSyncLoop';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { subscribeSignalAndCallWithCurrentValue } from 'senaev-utils/src/utils/Signal/subscribeSignalAndCallWithCurrentValue/subscribeSignalAndCallWithCurrentValue';
import { createVaultFileSystem } from './createVaultFileSystem';
import { describeSyncAction } from './describeSyncAction';
import { describeSyncStatus, TOKEN_SECRET_NAME, type VaultSyncStatus } from './describeSyncStatus';
import { getSyncDatabaseName } from './getSyncDatabaseName';
import { keepSyncLog } from './keepSyncLog';
import { openSyncState } from './openSyncState';
import { skipSettingsFolder } from './skipSettingsFolder';
import { SyncLog } from './SyncLog';
import { SyncLogModal } from './SyncLogModal';

const SERVER_ADDRESS = 'https://api.senaev.com';
const MAX_LOG_LINES = 1000;

/** Icons, because a text would move the status bar at each sync. */
const STATUS_ICONS: Record<VaultSyncStatus['type'], IconName> = {
	off: 'cloud-off',
	syncing: 'refresh-cw',
	in_progress: 'refresh-cw',
	synced: 'cloud',
	unfinished: 'upload',
	interrupted: 'cloud-lightning',
};

type RunningSync = Pick<SyncLoop, 'syncNow' | 'stop'>;

/** `fetch` and not `requestUrl` of Obsidian, which cannot cancel a request. */
function sendRequest({ token, request, signal }: {
	token: string;
	request: SyncHttpRequest;
	signal: AbortSignal;
}): Promise<Response> {
	const { method, url, content } = request;

	return fetch(`${SERVER_ADDRESS}${url}`, {
		method,
		signal,
		// The app must not keep copies of the notes outside the vault.
		cache: 'no-store',
		headers: {
			authorization: `Bearer ${token}`,
			...content && { 'content-type': 'application/octet-stream' },
		},
		body: content,
	});
}

/** The sync is on in a vault that has the token. Returns the status. */
export function registerVaultSync(plugin: Plugin): Signal<VaultSyncStatus> {
	const { app } = plugin;
	const status = new Signal<VaultSyncStatus>({ type: 'off' });
	const log = new SyncLog(MAX_LOG_LINES);
	let running: RunningSync | null = null;
	let lastRestart = Promise.resolve();
	let isUnloaded = false;
	let stopKeepingLog: VoidFunction | null = null;

	async function openLog(): Promise<void> {
		const databaseName = getSyncDatabaseName(app);

		try {
			stopKeepingLog = await keepSyncLog(log, `${databaseName}-log`);
		} catch (error) {
			// The sync itself works without the saved lines.
			log.add({ time: Date.now(), text: `⚠️ Could not open the saved log: ${stringifyUnknownError(error)}` });
		}
	}

	async function start(): Promise<RunningSync | null> {
		const token = app.secretStorage.getSecret(TOKEN_SECRET_NAME);

		if (isUnloaded || !token) {
			return null;
		}

		const databaseName = getSyncDatabaseName(app);
		const { syncState, close } = await openSyncState(databaseName);
		const stopped = new AbortController();

		function logAction(action: ClientSyncAction): void {
			// After the stop, every file that is left fails.
			if (action.type !== 'failed' || !stopped.signal.aborted) {
				log.add({ time: Date.now(), text: describeSyncAction(action) });
			}
		}

		const server = createHttpSyncApi({
			device: Platform.isMacOS ? 'mac' : 'android',
			send: (request, signal) => sendRequest({
				token,
				request,
				signal: AbortSignal.any([signal, stopped.signal]),
			}),
		});
		const loop = startSyncLoop({
			device: {
				fileSystem: createVaultFileSystem(app),
				syncState,
				now: Date.now,
				onAction: logAction,
				onProgress: (progress) => status.dispatch({ type: 'in_progress', progress }),
			},
			server: skipSettingsFolder(server, app.vault.configDir),
			onStatus: (nextStatus) => status.dispatch(nextStatus),
		});

		return {
			syncNow: loop.syncNow,
			stop: async () => {
				const ended = loop.stop();

				stopped.abort();
				await ended;
				close();
			},
		};
	}

	async function stopAndStart(): Promise<void> {
		await running?.stop();
		running = null;
		status.dispatch({ type: 'off' });

		try {
			running = await start();
		} catch (error) {
			status.dispatch({ type: 'interrupted', message: stringifyUnknownError(error) });
		}
	}

	function restart(): void {
		lastRestart = lastRestart.then(stopAndStart);
	}

	const syncNow = () => running?.syncNow();

	// Before that, Obsidian does not know all files yet, and the others would look deleted.
	app.workspace.onLayoutReady(() => {
		if (isUnloaded) {
			return;
		}

		// The user can add, replace or remove the token.
		plugin.registerEvent(app.secretStorage.on('changed', restart));
		plugin.registerEvent(app.vault.on('create', syncNow));
		plugin.registerEvent(app.vault.on('modify', syncNow));
		plugin.registerEvent(app.vault.on('delete', syncNow));
		plugin.registerEvent(app.vault.on('rename', syncNow));
		plugin.registerDomEvent(window, 'online', syncNow);
		plugin.registerDomEvent(app.workspace.containerEl.ownerDocument, 'visibilitychange', syncNow);
		lastRestart = openLog();
		restart();
	});

	plugin.addCommand({
		id: 'open-sync-log',
		name: 'Open sync log',
		callback: () => new SyncLogModal(app, { log, status }).open(),
	});

	const statusBarItem = plugin.addStatusBarItem();

	plugin.register(subscribeSignalAndCallWithCurrentValue(status, (currentStatus) => {
		setIcon(statusBarItem, STATUS_ICONS[currentStatus.type]);
		setTooltip(statusBarItem, describeSyncStatus(currentStatus), { placement: 'top' });
	}));
	plugin.register(() => {
		isUnloaded = true;
		restart();
		lastRestart = lastRestart.then(() => stopKeepingLog?.());
	});

	return status;
}
