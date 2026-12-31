import { type IconName, type Plugin, requestUrl, setIcon, setTooltip } from 'obsidian';
import type { ClientSyncAction } from 'senaev-utils/src/obsidianSync/ClientSyncAction';
import { createHttpSyncApi, type SyncHttpRequest } from 'senaev-utils/src/obsidianSync/createHttpSyncApi';
import { startSyncLoop, type SyncLoop } from 'senaev-utils/src/obsidianSync/startSyncLoop';
import { stringifyUnknownError } from 'senaev-utils/src/utils/Error/stringifyUnknownError/stringifyUnknownError';
import { Signal } from 'senaev-utils/src/utils/Signal/Signal';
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

/** `requestUrl` and not `fetch`, because the server does not allow requests from the page of the app. */
async function sendRequest(serverAddress: string, { method, url, content }: SyncHttpRequest): Promise<Response> {
	const { status, arrayBuffer } = await requestUrl({
		url: `${serverAddress}${url}`,
		method,
		throw: false,
		...content && { body: content, contentType: 'application/octet-stream' },
	});

	return new Response(arrayBuffer, { status });
}

function reportFailure(action: ClientSyncAction): void {
	if (action.type === 'failed') {
		console.error(`Sync of ${action.path} failed: ${action.message}`);
	}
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
		const server = createHttpSyncApi({
			device: deviceName,
			send: (request) => sendRequest(serverAddress, request),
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
				await loop.stop();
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

	function showStatus(): void {
		const currentStatus = status.getValue();

		setIcon(statusBarItem, STATUS_ICONS[currentStatus.type]);
		setTooltip(statusBarItem, describeSyncStatus(currentStatus), { placement: 'top' });
	}

	showStatus();
	plugin.register(status.subscribe(showStatus));
	plugin.register(() => {
		isUnloaded = true;
		restart();
	});

	return { status, syncNow, restart };
}
