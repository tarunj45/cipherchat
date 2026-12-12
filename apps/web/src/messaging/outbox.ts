import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { Attachment } from './attachments';

export interface Draft {
  body: string;
  replyTo?: string;
  attachment?: Attachment;
}

export interface PendingMessage {
  id: string;
  room: string;
  created: number;
  nonce: Uint8Array<ArrayBuffer>;
  sealed: ArrayBuffer;
}

interface OutboxSchema extends DBSchema {
  secrets: { key: 'outbox'; value: CryptoKey };
  pending: { key: string; value: PendingMessage };
}

const MAX_PENDING = 100;
const associatedData = (item: Pick<PendingMessage, 'room' | 'id' | 'created'>) =>
  new TextEncoder().encode(JSON.stringify([item.room, item.id, item.created]));

export class Outbox {
  static async open(scope: string) {
    const db = await openDB<OutboxSchema>(`cipherchat-outbox:${scope}`, 1, {
      upgrade(database) {
        database.createObjectStore('secrets');
        database.createObjectStore('pending', { keyPath: 'id' });
      },
    });
    return new Outbox(db);
  }

  private constructor(private db: IDBPDatabase<OutboxSchema>) {}

  async add(room: string, content: Draft) {
    const key = await this.getOrCreateKey();
    const entry = { id: crypto.randomUUID(), room, created: Date.now() };
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: associatedData(entry) },
      key, new TextEncoder().encode(JSON.stringify(content)),
    );
    const transaction = this.db.transaction('pending', 'readwrite');
    if (await transaction.store.count() >= MAX_PENDING) {
      await transaction.done;
      throw new Error('The offline queue is full. Send or remove a queued message first.');
    }
    await transaction.store.add({ ...entry, nonce, sealed });
    await transaction.done;
  }

  async read(item: PendingMessage): Promise<Draft> {
    const key = await this.db.get('secrets', 'outbox');
    if (!key) throw new Error('This device has lost its offline queue key.');
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: item.nonce, additionalData: associatedData(item) }, key, item.sealed,
    );
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async list() {
    return (await this.db.getAll('pending')).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  }

  async remove(id: string) {
    await this.db.delete('pending', id);
  }

  close() { this.db.close(); }

  private async getOrCreateKey() {
    const existing = await this.db.get('secrets', 'outbox');
    if (existing) return existing;
    const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const transaction = this.db.transaction('secrets', 'readwrite');
    const saved = await transaction.store.get('outbox');
    if (!saved) await transaction.store.add(generated, 'outbox');
    await transaction.done;
    return saved ?? generated;
  }
}
