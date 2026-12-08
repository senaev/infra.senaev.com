/**
 * obsidian-sync, over mTLS (`utils/Notes/notesRemoteFetch.ts`). The host is the DNS name in the
 * server certificate of obsidian-sync, so the client checks it; 8443 is its only port.
 */
export const NOTES_REMOTE_URL = 'https://obsidian-sync.senaev-com.svc.cluster.local:8443';
