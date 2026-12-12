import { EventType, MsgType, SyncState } from 'matrix-js-sdk';
import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { canSend, joinedContact } from './client';

const DELIVERY = 'org.cipherchat.delivered';

export function isDecryptedMessage(event: MatrixEvent) {
  const type = event.getContent().msgtype;
  return event.isEncrypted() && !event.isDecryptionFailure() && event.getType() === EventType.RoomMessage
    && (type === MsgType.Text || type === MsgType.File);
}

export function deliveredIds(room: Room, peer: string) {
  const delivered = new Set<string>();
  for (const event of room.getLiveTimeline().getEvents()) {
    if (!event.isEncrypted() || event.isDecryptionFailure() || event.getSender() !== peer || event.getType() !== EventType.RoomMessage) continue;
    const content = event.getContent();
    const entries: unknown = content[DELIVERY];
    if (content.msgtype !== MsgType.Notice || !Array.isArray(entries) || entries.length > 20) continue;
    for (const entry of entries) if (typeof entry === 'string' && entry.length <= 255) delivered.add(entry);
  }
  return delivered;
}

export class DeliveryReceipts {
  private active = false;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private acknowledged = new Set<string>();
  private storageKey: string;

  constructor(private client: MatrixClient) {
    this.storageKey = `cipherchat:delivered:${client.getUserId()}:${client.getDeviceId()}`;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(this.storageKey) ?? '[]');
      if (Array.isArray(saved)) this.acknowledged = new Set(saved.filter((id): id is string => typeof id === 'string'));
    } catch { /* a subsequent sync can reconstruct delivery receipts */ }
  }

  schedule() {
    if (this.timer || this.stopped) return;
    this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, 250);
  }

  stop() { this.stopped = true; clearTimeout(this.timer); }

  private async flush() {
    if (this.stopped || this.active || !navigator.onLine || this.client.getSyncState() !== SyncState.Syncing) return;
    this.active = true;
    try {
      for (const room of this.client.getRooms()) {
        if (this.stopped) return;
        const contact = joinedContact(this.client, room);
        if (!contact) continue;
        const ids = room.getLiveTimeline().getEvents().slice(-20).filter((event) =>
          event.getSender() === contact.userId && isDecryptedMessage(event))
          .map((event) => event.getId()).filter((id): id is string => !!id && !this.acknowledged.has(id));
        if (!ids.length || !await canSend(this.client, room) || this.stopped) continue;
        const input = new TextEncoder().encode(JSON.stringify(ids));
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
        const transaction = 'delivery-' + Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
        const content = { msgtype: MsgType.Notice as const, body: 'Delivery receipt', [DELIVERY]: ids };
        await this.client.sendEvent(room.roomId, EventType.RoomMessage, content, transaction);
        for (const id of ids) this.acknowledged.add(id);
        this.acknowledged = new Set([...this.acknowledged].slice(-1000));
        try { localStorage.setItem(this.storageKey, JSON.stringify([...this.acknowledged])); }
        catch { /* in-memory receipt deduplication remains active for this session */ }
      }
    } catch { /* a later sync retries; the message itself is already stored by Synapse */ }
    finally { this.active = false; }
  }
}
