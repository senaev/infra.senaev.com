import { type IconName, type Plugin, setIcon, setTooltip } from 'obsidian';
import type { ClientSyncAction } from 'senaev-utils/src/obsidianSync/ClientSyncAction';
import { createHttpSyncApi, type SyncHttpRequest } from 'senaev-utils/src/obsidianSync/createHttpSyncApi';
import { startSyncLoop, type SyncLoop } from 'senaev-utils/src/obsidianSync/startSyncLoop';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
import { subscribeSignalAndCallWithCurrentValue } from 'senaev-utils/src/utils/Signal/subscribeSignalAndCallWithCurrentValue/subscribeSignalAndCallWithCurrentValue';
import { createVaultFileSystem } from './createVaultFileSystem';
import { describeSyncStatus, type VaultSyncStatus } from './describeSyncStatus';
import { openSyncState } from './openSyncState';
import { skipSettingsFolder } from './skipSettingsFolder';
import { getSyncDatabaseName, readVaultSyncSettings } from './vaultSyncSettings';

export type VaultSync = {
	status: Signal<VaultSyncStatus>;
	syncNow: VoidFunction;
	/** After a change of the settings. */
	restart: VoidFunction;
};

/** Icons, because a text would move the status bar at each sync. */
const STATUS_ICONS: Record<VaultSyncStatus['type'], IconName> = {
	off: 'cloud-off',
	syncing: 'refresh-cw',
	synced: 'cloud',
	unfinished: 'upload',
	interrupted: 'cloud-lightning',
};

type RunningSync = Pick<SyncLoop, 'syncNow' | 'stop'>;

/** `fetch` and not `requestUrl` of Obsidian, which cannot cancel a request. */
function sendRequest({ serverAddress, request, signal }: {
	serverAddress: string;
	request: SyncHttpRequest;
	signal: AbortSignal;
}): Promise<Response> {
	const { method, url, content } = request;

	return fetch(`${serverAddress}${url}`, {
		method,
		signal,
		// The app must not keep copies of the notes outside the vault.
		cache: 'no-store',
		...content && {
			body: content,
			headers: { 'content-type': 'application/octet-stream' },
		},
	});
}

export function registerVaultSync(plugin: Plugin): VaultSync {
	const { app } = plugin;
	const status = new Signal<VaultSyncStatus>({ type: 'off' });
	let running: RunningSync | null = null;
	let lastRestart = Promise.resolve();
	let isUnloaded = false;

	async function start(): Promise<RunningSync | null> {
		const { isOn, serverAddress, deviceName } = readVaultSyncSettings(app);

		if (isUnloaded || !isOn) {
			return null;
		}

		const databaseName = getSyncDatabaseName(app);
		const { syncState, close } = await openSyncState(databaseName);
		const stopped = new AbortController();

		function reportFailure(action: ClientSyncAction): void {
			// After the stop, every file that is left fails.
			if (action.type === 'failed' && !stopped.signal.aborted) {
				console.error(`Sync of ${action.path} failed: ${action.message}`);
			}
		}

		const server = createHttpSyncApi({
			device: deviceName,
			send: (request, signal) => sendRequest({
				serverAddress,
				request,
				signal: AbortSignal.any([signal, stopped.signal]),
			}),
		});
		const loop = startSyncLoop({
			device: {
				fileSystem: createVaultFileSystem(app),
				syncState,
				now: Date.now,
				onAction: reportFailure,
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

		plugin.registerEvent(app.vault.on('create', syncNow));
		plugin.registerEvent(app.vault.on('modify', syncNow));
		plugin.registerEvent(app.vault.on('delete', syncNow));
		plugin.registerEvent(app.vault.on('rename', syncNow));
		plugin.registerDomEvent(window, 'online', syncNow);
		plugin.registerDomEvent(app.workspace.containerEl.ownerDocument, 'visibilitychange', syncNow);
		restart();
	});

	const statusBarItem = plugin.addStatusBarItem();

	plugin.register(subscribeSignalAndCallWithCurrentValue(status, (currentStatus) => {
		setIcon(statusBarItem, STATUS_ICONS[currentStatus.type]);
		setTooltip(statusBarItem, describeSyncStatus(currentStatus), { placement: 'top' });
	}));
	plugin.register(() => {
		isUnloaded = true;
		restart();
	});

	return { status, syncNow, restart };
}
