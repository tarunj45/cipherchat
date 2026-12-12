import {
  ClientEvent, EventStatus, EventType, IndexedDBStore, MsgType, Preset, RoomEvent, SyncState,
  Visibility, createClient,
} from 'matrix-js-sdk';
import type { MatrixClient, Room } from 'matrix-js-sdk';
import { OnlySignedDevicesIsolationMode } from 'matrix-js-sdk/lib/crypto-api/index.js';
import { matrixUrl, openMatrixSession } from '../services';
import type { MatrixSession } from '../services';
import { Outbox } from './outbox';
import type { PendingMessage } from './outbox';

export const matrixSessionKey = (account: string) => `cipherchat:matrix:${account}`;
const deviceKey = (account: string) => `cipherchat:device:${account}`;
const sessionIssuedKey = (account: string) => `cipherchat:matrix-issued:${account}`;
const RENEW_AFTER_MS = 6 * 24 * 60 * 60 * 1000;

export async function startMessaging(account: string, accessToken: string) {
  if (!matrixUrl) throw new Error('Messaging is unavailable until its server is configured.');
  const saved = localStorage.getItem(matrixSessionKey(account));
  let session: MatrixSession | undefined = saved ? JSON.parse(saved) : undefined;
  const issued = Number(localStorage.getItem(sessionIssuedKey(account)));
  if (!session || (navigator.onLine && Date.now() - issued >= RENEW_AFTER_MS)) {
    const deviceId = session?.device_id ?? localStorage.getItem(deviceKey(account)) ?? crypto.randomUUID().replaceAll('-', '').toUpperCase();
    localStorage.setItem(deviceKey(account), deviceId);
    session = await openMatrixSession(accessToken, deviceId);
    localStorage.setItem(matrixSessionKey(account), JSON.stringify(session));
    localStorage.setItem(sessionIssuedKey(account), String(Date.now()));
  }

  const scope = `${new URL(matrixUrl).host}:${session.user_id}:${session.device_id}`;
  const store = new IndexedDBStore({ indexedDB, dbName: `cipherchat-sync:${scope}` });
  let recoveryKey: { id: string; key: Uint8Array<ArrayBuffer> } | undefined;
  const client = createClient({
    baseUrl: matrixUrl, accessToken: session.access_token,
    userId: session.user_id, deviceId: session.device_id, store,
    timelineSupport: true, verificationMethods: ['m.sas.v1'],
    cryptoCallbacks: {
      getSecretStorageKey: async ({ keys }) => recoveryKey && Object.hasOwn(keys, recoveryKey.id)
        ? [recoveryKey.id, recoveryKey.key] : null,
      cacheSecretStorageKey: (id, _info, key) => { recoveryKey = { id, key }; },
    },
  });
  try {
    await store.startup();
    await client.initRustCrypto({ cryptoDatabasePrefix: `cipherchat:${scope}` });
    client.getCrypto()?.setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());
    const outbox = await Outbox.open(scope);
    return {
      client, outbox,
      async withRecoveryKey<T>(task: () => Promise<T>, key?: { id: string; key: Uint8Array<ArrayBuffer> }) {
        recoveryKey = key;
        try { return await task(); }
        finally { recoveryKey = undefined; }
      },
    };
  } catch (error) {
    client.stopClient();
    throw error;
  }
}

export async function revokeLocalSession(account: string) {
  const saved = localStorage.getItem(matrixSessionKey(account));
  if (!matrixUrl || !saved) return;
  const session: MatrixSession = JSON.parse(saved);
  const response = await fetch(`${matrixUrl}/_matrix/client/v3/logout`, {
    method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: '{}', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok && response.status !== 401) throw new Error('Could not revoke this messaging session. Try again when connected.');
  localStorage.removeItem(matrixSessionKey(account));
  localStorage.removeItem(deviceKey(account));
  localStorage.removeItem(sessionIssuedKey(account));
}

export function joinedContact(client: MatrixClient, room: Room) {
  if (!client.isRoomEncrypted(room.roomId) || room.getMyMembership() !== 'join') return;
  const members = room.getMembers().filter((member) => member.membership === 'join' || member.membership === 'invite');
  if (members.length !== 2) return;
  return members.find((member) => member.userId !== client.getUserId());
}

export async function createConversation(client: MatrixClient, userId: string) {
  const existing = client.getRooms().find((room) => joinedContact(client, room)?.userId === userId);
  if (existing) return existing.roomId;
  const result = await client.createRoom({
    visibility: Visibility.Private, preset: Preset.PrivateChat, is_direct: true, invite: [userId],
    creation_content: { 'm.federate': false },
    initial_state: [
      { type: EventType.RoomEncryption, state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } },
      { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'joined' } },
    ],
    power_level_content_override: { invite: 100 },
  });
  return result.room_id;
}

export async function canSend(client: MatrixClient, room: Room) {
  const other = joinedContact(client, room);
  if (!other || other.membership !== 'join' || client.isUserIgnored(other.userId)) return false;
  const cryptoApi = client.getCrypto();
  if (!cryptoApi) return false;
  const [ownDevice, peer] = await Promise.all([
    cryptoApi.getDeviceVerificationStatus(client.getUserId()!, client.getDeviceId()!),
    cryptoApi.getUserVerificationStatus(other.userId),
  ]);
  return Boolean(ownDevice?.crossSigningVerified && peer.isCrossSigningVerified());
}

export class Relay {
  private draining = false;
  private stopped = false;
  private retry?: number;
  private failures = 0;

  constructor(private client: MatrixClient, private outbox: Outbox,
    private changed: (pending: PendingMessage[], paused: boolean) => void) {}

  async refresh(paused = false) { this.changed(await this.outbox.list(), paused); }

  async drain() {
    if (this.stopped || this.draining || !navigator.onLine || this.client.getSyncState() !== SyncState.Syncing) return;
    window.clearTimeout(this.retry);
    this.draining = true;
    try {
      const blockedRooms = new Set<string>();
      for (const item of await this.outbox.list()) {
        if (this.stopped) return;
        if (blockedRooms.has(item.room)) continue;
        const room = this.client.getRoom(item.room);
        if (!room || !await canSend(this.client, room)) {
          blockedRooms.add(item.room);
          continue;
        }
        const draft = await this.outbox.read(item);
        if (this.stopped) return;
        const previous = room.getPendingEvents().find((event) => event.getTxnId() === item.id);
        if (previous?.status === EventStatus.NOT_SENT) this.client.cancelPendingEvent(previous);
        else if (previous) continue;
        const relation = draft.replyTo ? { 'm.relates_to': { 'm.in_reply_to': { event_id: draft.replyTo } } } : {};
        const content = draft.attachment ? {
          msgtype: MsgType.File as const, body: draft.body, file: draft.attachment.file, info: { size: draft.attachment.size }, ...relation,
        } : { msgtype: MsgType.Text as const, body: draft.body, ...relation };
        await this.client.sendEvent(item.room, EventType.RoomMessage, content, item.id);
        await this.outbox.remove(item.id);
      }
      this.failures = 0;
      if (!this.stopped) await this.refresh(blockedRooms.size > 0);
    } catch {
      if (this.stopped) return;
      await this.refresh(true).catch(() => undefined);
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.failures++, 5));
      this.retry = window.setTimeout(() => void this.drain(), delay);
    } finally {
      this.draining = false;
    }
  }

  stop() { this.stopped = true; window.clearTimeout(this.retry); }
}

export function watchConnection(client: MatrixClient, refresh: () => void, relay: Relay) {
  function sync() { refresh(); void relay.drain(); }
  client.on(ClientEvent.Sync, sync);
  client.on(RoomEvent.Timeline, refresh);
  client.on(RoomEvent.Receipt, refresh);
  window.addEventListener('online', sync);
  window.addEventListener('offline', refresh);
  return () => {
    client.off(ClientEvent.Sync, sync);
    client.off(RoomEvent.Timeline, refresh);
    client.off(RoomEvent.Receipt, refresh);
    window.removeEventListener('online', sync);
    window.removeEventListener('offline', refresh);
  };
}
