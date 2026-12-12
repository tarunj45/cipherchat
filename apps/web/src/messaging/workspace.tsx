import { A } from '@solidjs/router';
import type { Session } from '@supabase/supabase-js';
import { For, Match, Show, Switch, createEffect, createResource, createSignal, onCleanup, onMount } from 'solid-js';
import {
  ClientEvent, EventType, MatrixEventEvent, MsgType, PendingEventOrdering, RoomMemberEvent,
  SyncState, UserEvent,
} from 'matrix-js-sdk';
import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk';
import { CryptoEvent } from 'matrix-js-sdk/lib/crypto-api/index.js';
import type { VerificationRequest } from 'matrix-js-sdk/lib/crypto-api/index.js';
import { findContact, matrixUrl, profileRequest, revokeMessagingDevice } from '../services';
import type { DirectoryContact, Profile } from '../services';
import { Relay, canSend, createConversation, joinedContact, startMessaging, watchConnection } from './client';
import type { Draft, PendingMessage } from './outbox';
import { Verification } from './verification';
import { downloadAttachment, MAX_FILE_BYTES, uploadAttachment } from './attachments';
import { deliveredIds, DeliveryReceipts } from './delivery';
import { RecoverySettings } from './recovery';

type Connection = Awaited<ReturnType<typeof startMessaging>>;

export function Messaging(props: { session: Session }) {
  const [profile] = createResource(() => props.session.user.id,
    () => profileRequest<Profile | null>(props.session.access_token));
  return <Switch>
    <Match when={!matrixUrl}><section class="panel"><h1>Messages</h1><p>Messaging is unavailable until its server is configured.</p></section></Match>
    <Match when={profile.loading}><p class="panel" role="status">Opening your account…</p></Match>
    <Match when={profile.error}><section class="panel"><h1>Messages</h1><p role="alert">Could not open your account.</p><A href="/app">Go to your profile</A></section></Match>
    <Match when={profile.state === 'ready' && !profile()}><section class="panel"><h1>Set up your profile</h1><p>Choose a username to use for private conversations.</p><A class="button primary" href="/app">Set up profile</A></section></Match>
    <Match when={profile.state === 'ready' && profile()}><Connect session={props.session} /></Match>
  </Switch>;
}

function Connect(props: { session: Session }) {
  const [connection, setConnection] = createSignal<Connection>();
  const [error, setError] = createSignal('');
  const controller = new AbortController();
  let release: (() => void) | undefined;

  onMount(() => {
    if (!navigator.locks || !window.indexedDB || !window.isSecureContext) {
      setError('Messaging requires a secure browser with IndexedDB and Web Locks.');
      return;
    }
    void navigator.locks.request(`cipherchat:client:${props.session.user.id}`, { signal: controller.signal }, async () => {
      const next = await startMessaging(props.session.user.id, props.session.access_token);
      try {
        if (controller.signal.aborted) return;
        await new Promise<void>((resolve) => { release = resolve; setConnection(next); });
      } finally {
        next.client.stopClient();
        next.outbox.close();
      }
    }).catch(() => { if (!controller.signal.aborted) setError('Could not open this messaging device. Check your connection and try again.'); });
  });

  onCleanup(() => { controller.abort(); release?.(); });
  return <Show when={connection()} keyed fallback={<section class="panel"><h1>Messages</h1>
    <Show when={error()} fallback={<p role="status">Opening this device. If CipherChat is open in another tab, close it to continue.</p>}>
      <p role="alert" class="error">{error()}</p><button class="button secondary" onClick={() => location.reload()}>Retry</button>
    </Show>
  </section>}>
    {(current) => <Workspace connection={current} session={props.session} />}
  </Show>;
}

function Workspace(props: { connection: Connection; session: Session }) {
  const { client, outbox } = props.connection;
  const [version, setVersion] = createSignal(0);
  const [pending, setPending] = createSignal<PendingMessage[]>([]);
  const [queuePaused, setQueuePaused] = createSignal(false);
  const [activeId, setActiveId] = createSignal('');
  const [section, setSection] = createSignal<'chats' | 'archive' | 'devices'>('chats');
  const [lookup, setLookup] = createSignal('');
  const [contact, setContact] = createSignal<DirectoryContact | null>();
  const [verification, setVerification] = createSignal<VerificationRequest>();
  const [error, setError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const accountKey = `cipherchat:${props.session.user.id}:`;
  const [archived, setArchived] = createSignal<string[]>(readSetting(accountKey + 'archive', []));
  const [muted, setMuted] = createSignal<string[]>(readSetting(accountKey + 'mute', []));
  const [typing, setTyping] = createSignal(readSetting(accountKey + 'typing', false));
  const [receipts, setReceipts] = createSignal(readSetting(accountKey + 'receipts', false));
  const [presence, setPresence] = createSignal(readSetting(accountKey + 'presence', false));
  const [notifications, setNotifications] = createSignal(readSetting(accountKey + 'notifications', false));
  const [deviceList, setDeviceList] = createSignal<Awaited<ReturnType<MatrixClient['getDevices']>>['devices']>([]);
  const [revoking, setRevoking] = createSignal('');
  const delivery = new DeliveryReceipts(client);
  const refresh = () => { setVersion((value) => value + 1); delivery.schedule(); };
  const ready = () => { version(); return [SyncState.Prepared, SyncState.Syncing].includes(client.getSyncState()!); };
  const connectionStatus = () => {
    version();
    if (!navigator.onLine) return 'Offline';
    if (ready()) return 'Connected';
    return client.getSyncState() === SyncState.Error ? 'Connection interrupted' : 'Connecting';
  };
  const roomList = () => {
    version();
    return client.getRooms().filter((room) => {
      const membership = room.getMyMembership();
      if (membership === 'invite') return section() === 'chats';
      return membership === 'join' && client.isRoomEncrypted(room.roomId) && archived().includes(room.roomId) === (section() === 'archive');
    }).sort((a, b) => b.getLastActiveTimestamp() - a.getLastActiveTimestamp());
  };
  const active = () => { version(); return client.getRoom(activeId()) ?? undefined; };
  const relay = new Relay(client, outbox, (items, paused) => { setPending(items); setQueuePaused(paused); });
  const cryptoApi = client.getCrypto()!;
  let initialized = false;

  async function attempt(action: () => Promise<unknown>, fallback: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch { setError(fallback); }
    finally { setBusy(false); }
  }

  function onVerification(request: VerificationRequest) { setVerification((current) => current ?? request); }
  function onTrustChange() { refresh(); void relay.drain(); }
  function onSync(state: SyncState) {
    if (initialized || ![SyncState.Prepared, SyncState.Syncing].includes(state)) return;
    initialized = true;
    void setupFirstDevice().catch(() => setError('Could not set up device verification. Open Devices to retry.'));
  }
  async function setupFirstDevice() {
    if (!await cryptoApi.userHasCrossSigningKeys(client.getUserId()!, true)) {
      await cryptoApi.bootstrapCrossSigning({});
    }
    onTrustChange();
  }
  function onDecrypted() { refresh(); }
  function onInvites(event: MatrixEvent) {
    refresh();
    if (!initialized || !notifications() || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    const sender = event.getSender();
    const roomId = event.getRoomId();
    if (!sender || sender === client.getUserId() || client.isUserIgnored(sender) || !roomId || muted().includes(roomId)
      || Date.now() - event.getTs() > 20_000) return;
    const isInvite = event.getType() === EventType.RoomMember && event.getStateKey() === client.getUserId()
      && event.getContent().membership === 'invite';
    if (!isInvite && (event.getType() !== EventType.RoomMessageEncrypted || client.getRoom(roomId)?.getMyMembership() !== 'join')) return;
    const options = { body: isInvite ? 'You have a new conversation invitation.' : 'You have a new encrypted message.', tag: 'cipherchat-message' };
    void navigator.serviceWorker?.getRegistration().then((registration) => {
      if (registration) return registration.showNotification('CipherChat', options);
      new Notification('CipherChat', options);
    }).catch(() => undefined);
  }

  async function toggleNotifications() {
    if (!notifications() && await Notification.requestPermission() !== 'granted') {
      setNotice('Allow notifications in your browser to enable alerts.'); return;
    }
    setNotifications(!notifications());
    localStorage.setItem(accountKey + 'notifications', JSON.stringify(notifications()));
  }

  const unwatch = watchConnection(client, refresh, relay);
  client.on(ClientEvent.Sync, onSync);
  client.on(ClientEvent.Event, onInvites);
  client.on(MatrixEventEvent.Decrypted, onDecrypted);
  client.on(RoomMemberEvent.Typing, refresh);
  client.on(UserEvent.Presence, refresh);
  client.on(CryptoEvent.VerificationRequestReceived, onVerification);
  client.on(CryptoEvent.UserTrustStatusChanged, onTrustChange);
  client.on(CryptoEvent.DevicesUpdated, onTrustChange);
  onCleanup(() => {
    unwatch(); relay.stop(); delivery.stop();
    client.off(ClientEvent.Sync, onSync);
    client.off(ClientEvent.Event, onInvites);
    client.off(MatrixEventEvent.Decrypted, onDecrypted);
    client.off(RoomMemberEvent.Typing, refresh);
    client.off(UserEvent.Presence, refresh);
    client.off(CryptoEvent.VerificationRequestReceived, onVerification);
    client.off(CryptoEvent.UserTrustStatusChanged, onTrustChange);
    client.off(CryptoEvent.DevicesUpdated, onTrustChange);
  });
  onMount(() => {
    void relay.refresh().catch(() => setError('Could not open the local queue.'));
    void client.startClient({ initialSyncLimit: 35, pendingEventOrdering: PendingEventOrdering.Detached, disablePresence: !presence() })
      .catch(() => setError('Could not start the messaging connection.'));
  });

  function selectSection(next: ReturnType<typeof section>) {
    setActiveId(''); setSection(next); setError(''); setNotice('');
    if (next === 'devices') void attempt(async () => setDeviceList((await client.getDevices()).devices), 'Could not load devices.');
  }

  function selectRoom(room: string) { setActiveId(room); setError(''); setNotice(''); }

  async function lookupContact(event: SubmitEvent) {
    event.preventDefault(); setContact(undefined);
    await attempt(async () => setContact(await findContact(props.session.access_token, lookup().trim().toLowerCase())), 'Search is unavailable. Try again shortly.');
  }

  async function invite(target: DirectoryContact) {
    await attempt(async () => {
      if (client.isUserIgnored(target.matrix_id)) throw new Error();
      setSection('chats');
      selectRoom(await createConversation(client, target.matrix_id)); setContact(undefined);
      setNotice(`Invitation sent to ${target.display_name}.`);
    }, 'Could not open this conversation. Check your connection and blocked contacts.');
  }

  function changeArchive(room: Room) {
    const id = room.roomId;
    const items = archived().includes(id) ? archived().filter((value) => value !== id) : [...archived(), id];
    localStorage.setItem(accountKey + 'archive', JSON.stringify(items)); setArchived(items); selectRoom('');
  }

  function changeMute(room: Room) {
    return attempt(async () => {
      const id = room.roomId;
      const next = !muted().includes(id);
      await client.setRoomMutePushRule('global', id, next);
      const items = next ? [...muted(), id] : muted().filter((value) => value !== id);
      localStorage.setItem(accountKey + 'mute', JSON.stringify(items)); setMuted(items);
    }, 'Could not change notification settings.');
  }

  function blockContact(userId: string) {
    return attempt(async () => {
      const others = client.getIgnoredUsers();
      const blocked = others.includes(userId);
      await client.setIgnoredUsers(blocked ? others.filter((user) => user !== userId) : [...others, userId]);
      refresh();
    }, 'Could not update the blocked contact.');
  }

  async function queue(room: Room, draft: Draft) {
    await outbox.add(room.roomId, draft);
    await relay.refresh();
    void relay.drain();
  }

  return <section class="workspace" aria-label="Messaging workspace">
    <div class="workspace-bar">
      <h1>Messages</h1>
      <span class="signal-status" data-connected={connectionStatus() === 'Connected'} role="status">{connectionStatus()}</span>
    </div>
    <Show when={error()}><p class="error workspace-alert" role="alert">{error()}</p></Show>
    <Show when={notice()}><p class="workspace-alert" role="status">{notice()}</p></Show>
    <div class="workspace-grid" data-active={Boolean(activeId())}>
      <aside class="room-sidebar" aria-label="Conversations">
        <div class="workspace-tabs" aria-label="Messaging sections">
          <button aria-pressed={section() === 'chats'} onClick={() => selectSection('chats')}>Chats</button>
          <button aria-pressed={section() === 'archive'} onClick={() => selectSection('archive')}>Archive</button>
          <button aria-pressed={section() === 'devices'} onClick={() => selectSection('devices')}>Devices</button>
        </div>
        <Show when={section() !== 'devices'}>
          <Show when={section() === 'chats'}>
            <form class="contact-search" onSubmit={lookupContact}>
              <label for="contact-lookup">Find a username</label>
              <div class="contact-field"><input id="contact-lookup" required minlength="3" maxlength="24" pattern="[a-z0-9_]{3,24}" autocapitalize="none" autocomplete="off" value={lookup()} onInput={(event) => setLookup(event.currentTarget.value.toLowerCase())} /><button class="button secondary" disabled={busy()}>Find</button></div>
            </form>
            <Show when={contact() === null}><p class="sidebar-note" role="status">No discoverable account matches that username.</p></Show>
            <Show when={contact()} keyed>{(target) => <div class="contact-result"><strong>{target.display_name}</strong><span>@{target.username}</span><button class="text-button" disabled={busy()} onClick={() => invite(target)}>Invite to chat</button></div>}</Show>
          </Show>
          <div class="room-list">
            <For each={roomList()} fallback={<p class="sidebar-note">{section() === 'archive' ? 'No archived conversations.' : 'Your conversations and invitations appear here.'}</p>}>
              {(room) => <button class="room-row" aria-pressed={activeId() === room.roomId} onClick={() => selectRoom(room.roomId)}>
                <span>{(version(), room.name)}</span><small>{room.getMyMembership() === 'invite' ? 'Invitation' : 'Encrypted conversation'}</small>
              </button>}
            </For>
          </div>
        </Show>
      </aside>
      <div class="workspace-main">
        <Show when={verification()} keyed>{(request) => <Verification request={request}
          label={client.getUser(request.otherUserId)?.displayName || request.otherUserId}
          done={() => { setVerification(undefined); onTrustChange(); }} />}</Show>
        <Switch>
          <Match when={section() === 'devices'}>
            <div class="room-content settings-pane">
              <h2>Trust Center</h2><p>Compare security codes with a trusted device before sending encrypted messages.</p>
              <p class="mono">This device · {client.getDeviceId()}</p>
              <dl class="device-list"><For each={deviceList()}>{(device) => <>
                <dt>{device.display_name || 'Browser device'}</dt><dd class="mono">{device.device_id}{device.device_id === client.getDeviceId() ? ' · Current' : ''}</dd>
                <Show when={device.device_id !== client.getDeviceId() && /^[A-F0-9]{32}$/.test(device.device_id)}>
                  <dd><Show when={revoking() === device.device_id} fallback={<button class="text-button" onClick={() => setRevoking(device.device_id)}>Revoke device</button>}>
                    <div class="settings-actions"><button class="button secondary" disabled={busy()} onClick={() => attempt(async () => {
                      await revokeMessagingDevice(props.session.access_token, device.device_id);
                      setDeviceList((await client.getDevices()).devices); setRevoking(''); setNotice('Device revoked.');
                    }, 'Could not revoke the device. Check server configuration or try again.')}>Confirm revocation</button>
                      <button class="text-button" onClick={() => setRevoking('')}>Cancel</button></div>
                  </Show></dd>
                </Show>
              </>}</For></dl>
              <div class="settings-actions">
                <button class="button secondary" disabled={busy()} onClick={() => attempt(() => setupFirstDevice(), 'Could not initialize device verification.')}>Check device trust</button>
                <button class="button secondary" disabled={busy() || Boolean(verification())} onClick={() => attempt(async () => setVerification(await cryptoApi.requestOwnUserVerification()), 'No available trusted device responded. Try again with your original device online.')}>Verify with another device</button>
              </div>
              <fieldset class="privacy-controls"><legend>Messaging privacy</legend>
                <label><input type="checkbox" checked={typing()} onChange={(event) => { setTyping(event.currentTarget.checked); localStorage.setItem(accountKey + 'typing', JSON.stringify(typing())); }} />Share when I’m typing</label>
                <label><input type="checkbox" checked={receipts()} onChange={(event) => { setReceipts(event.currentTarget.checked); localStorage.setItem(accountKey + 'receipts', JSON.stringify(receipts())); }} />Share when I read messages</label>
                <label><input type="checkbox" checked={presence()} onChange={(event) => {
                  const value = event.currentTarget.checked;
                  setPresence(value); localStorage.setItem(accountKey + 'presence', JSON.stringify(value));
                  location.reload();
                }} />Share online status</label>
                <Show when={'Notification' in window}><button class="text-button" onClick={() => attempt(toggleNotifications, 'Could not update notifications.')}>
                  {notifications() ? 'Disable browser alerts' : 'Enable browser alerts'}
                </button></Show>
              </fieldset>
              <RecoverySettings connection={props.connection} trusted={onTrustChange} />
              <Show when={(version(), client.getIgnoredUsers().length > 0)}><h3>Blocked contacts</h3><ul class="blocked-list"><For each={client.getIgnoredUsers()}>{(id) => <li><span>{client.getUser(id)?.displayName || id}</span><button class="text-button" disabled={busy()} onClick={() => blockContact(id)}>Unblock</button></li>}</For></ul></Show>
            </div>
          </Match>
          <Match when={active()} keyed>{(room) => <>
            <div class="room-heading"><button class="text-button narrow-back" onClick={() => selectRoom('')}>All conversations</button><h2>{room.name}</h2></div>
            <Show when={(version(), room.getMyMembership() === 'invite')} fallback={<>
              <Show when={(version(), joinedContact(client, room))} keyed fallback={<p class="room-content">This conversation is unavailable until both contacts can be identified.</p>}>
                {(peer) => <Conversation room={room} client={client} version={version} refresh={refresh} busy={busy}
                  peer={peer.userId} pending={() => pending().filter((item) => item.room === room.roomId)} paused={queuePaused}
                  queue={(draft) => queue(room, draft)} discard={async (id) => { await outbox.remove(id); await relay.refresh(); }}
                  retry={() => relay.drain()} typing={typing} receipts={receipts} mute={muted().includes(room.roomId)}
                  localSettingsKey={accountKey + `hidden:${room.roomId}`}
                  archive={archived().includes(room.roomId)} onArchive={() => changeArchive(room)} onMute={() => changeMute(room)}
                  onBlock={() => blockContact(peer.userId)} onVerify={() => attempt(async () => setVerification(await cryptoApi.requestVerificationDM(peer.userId, room.roomId)), 'Could not start verification. Confirm both devices are online.')}
                  verifying={() => Boolean(verification())} />}
              </Show>
            </>}>
              <div class="room-content"><p>You have been invited to a conversation. Accept it, then verify the contact before sending a message.</p>
                <div class="settings-actions"><button class="button primary" disabled={busy()} onClick={() => attempt(async () => { await client.joinRoom(room.roomId); refresh(); }, 'Could not accept this invitation.')}>Accept invitation</button>
                  <button class="button secondary" disabled={busy()} onClick={() => attempt(async () => { await client.leave(room.roomId); selectRoom(''); refresh(); }, 'Could not decline this invitation.')}>Decline</button></div>
              </div>
            </Show>
          </>}</Match>
          <Match when={true}><div class="room-content room-empty"><h2>Open a conversation</h2><p>Choose an existing chat or find someone by username.</p></div></Match>
        </Switch>
      </div>
    </div>
  </section>;
}

function readSetting<T>(key: string, initial: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial; }
  catch { return initial; }
}

function Conversation(props: {
  room: Room; client: MatrixClient; version: () => number; refresh: () => void; busy: () => boolean;
  peer: string; pending: () => PendingMessage[]; paused: () => boolean; queue: (draft: Draft) => Promise<void>;
  discard: (id: string) => Promise<void>; retry: () => Promise<void>; typing: () => boolean;
  receipts: () => boolean; mute: boolean; archive: boolean; onArchive: () => void;
  onMute: () => Promise<void>; onBlock: () => Promise<void>; onVerify: () => Promise<void>; verifying: () => boolean;
  localSettingsKey: string;
}) {
  const [text, setText] = createSignal('');
  const [search, setSearch] = createSignal('');
  const [reply, setReply] = createSignal<MatrixEvent>();
  const [error, setError] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [older, setOlder] = createSignal(true);
  const [attachmentProgress, setAttachmentProgress] = createSignal<number>();
  const [hidden, setHidden] = createSignal<string[]>(readSetting(props.localSettingsKey, []));
  let messageList: HTMLDivElement | undefined;
  let uploadController: AbortController | undefined;
  const timeline = () => { props.version(); return props.room.getLiveTimeline().getEvents(); };
  const delivered = () => { props.version(); return deliveredIds(props.room, props.peer); };
  const [trusted] = createResource(props.version, () => canSend(props.client, props.room).catch(() => false));
  let typingSince = 0;
  let lastAcknowledged: string | undefined;
  const isBlocked = () => { props.version(); return props.client.isUserIgnored(props.peer); };
  const messages = () => timeline().filter((event) => {
    if (!event.isEncrypted() || hidden().includes(event.getId() ?? '') || (event.getSender() === props.peer && isBlocked())) return false;
    if (event.isDecryptionFailure() || event.isBeingDecrypted() || event.getType() === EventType.RoomMessageEncrypted) return !search().trim();
    return event.getType() === EventType.RoomMessage
      && (event.getContent().msgtype === MsgType.Text || event.getContent().msgtype === MsgType.File)
      && String(event.getContent().body ?? '').toLowerCase().includes(search().trim().toLowerCase());
  });
  createEffect(() => {
    const latest = messages().at(-1)?.getId();
    if (!latest || !messageList) return;
    const list = messageList;
    requestAnimationFrame(() => { if (list.isConnected) list.scrollTop = list.scrollHeight; });
  });

  function hideMessage(id?: string) {
    if (!id) return;
    const next = [...hidden(), id].slice(-2000);
    localStorage.setItem(props.localSettingsKey, JSON.stringify(next));
    setHidden(next);
  }

  function updateText(value: string) {
    setText(value);
    if (!props.typing() || !trusted.latest || !value || Date.now() - typingSince < 3500) return;
    typingSince = Date.now();
    void props.client.sendTyping(props.room.roomId, true, 5000).catch(() => undefined);
  }

  function stopTyping() {
    if (!typingSince) return;
    typingSince = 0;
    void props.client.sendTyping(props.room.roomId, false, 0).catch(() => undefined);
  }
  onCleanup(() => { uploadController?.abort(); stopTyping(); });
  createEffect(() => { if (!props.typing()) stopTyping(); });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const body = text().trim();
    if (!body || saving() || !trusted.latest) return;
    setSaving(true); setError('');
    try { await props.queue({ body, replyTo: reply()?.getId() }); setText(''); setReply(undefined); stopTyping(); }
    catch { setError('Could not save this message to the local queue.'); }
    finally { setSaving(false); }
  }

  async function pageHistory() {
    setSaving(true); setError('');
    try { setOlder(await props.client.paginateEventTimeline(props.room.getLiveTimeline(), { backwards: true, limit: 30 })); props.refresh(); }
    catch { setError('Could not load earlier messages.'); }
    finally { setSaving(false); }
  }

  async function attach(file: File) {
    if (!trusted.latest || uploadController) return;
    if (!file.size || file.size > MAX_FILE_BYTES) { setError('Choose a non-empty file up to 8 MiB.'); return; }
    const controller = new AbortController();
    uploadController = controller;
    setError(''); setAttachmentProgress(0);
    try {
      const attachment = await uploadAttachment(props.client, file, controller, setAttachmentProgress);
      controller.signal.throwIfAborted();
      await props.queue({ body: file.name.slice(0, 120), attachment });
    } catch {
      if (!controller.signal.aborted) setError('Could not encrypt or upload the attachment.');
    } finally {
      uploadController = undefined;
      setAttachmentProgress(undefined);
    }
  }

  async function markRead() {
    const event = messages().filter((entry) => entry.getType() === EventType.RoomMessage && !entry.isDecryptionFailure() && entry.getSender() === props.peer).at(-1);
    if (!event?.getId() || event.getId() === lastAcknowledged) return;
    try { await props.client.sendReadReceipt(event); lastAcknowledged = event.getId(); }
    catch { setError('Could not send your read receipt.'); }
  }

  return <div class="conversation">
    <div class="conversation-tools">
      <label class="message-search">Search loaded messages<input type="search" value={search()} onInput={(event) => setSearch(event.currentTarget.value)} /></label>
      <details><summary>Conversation settings</summary><div class="conversation-options">
        <button class="text-button" disabled={props.busy()} onClick={props.onArchive}>{props.archive ? 'Unarchive' : 'Archive'}</button>
        <button class="text-button" disabled={props.busy()} onClick={props.onMute}>{props.mute ? 'Unmute' : 'Mute'}</button>
        <button class="text-button" disabled={props.busy()} onClick={props.onBlock}>{isBlocked() ? 'Unblock contact' : 'Block contact'}</button>
      </div></details>
    </div>
    <Show when={!trusted.latest} fallback={<p class="trust-status">Encrypted · Verified contact</p>}>
      <div class="trust-status"><span>{isBlocked() ? 'Contact blocked.' : 'Verify this contact and your device before sending.'}</span>
        <Show when={!isBlocked() && props.room.getMember(props.peer)?.membership === 'join'}>
          <button class="text-button" disabled={props.busy() || props.verifying()} onClick={props.onVerify}>Verify contact</button>
        </Show>
      </div>
    </Show>
    <Show when={(props.version(), !isBlocked() && props.client.getUser(props.peer)?.presence === 'online')}>
      <p class="peer-presence">Contact is online</p>
    </Show>
    <div ref={messageList} class="messages" aria-label="Conversation history">
      <Show when={older()}><button class="text-button" disabled={saving()} onClick={pageHistory}>Load earlier messages</button></Show>
      <For each={messages()} fallback={<p>No messages to display.</p>}>
        {(event) => {
          function replyText() {
            const target = event.getContent()['m.relates_to']?.['m.in_reply_to']?.event_id;
            const original = target ? timeline().find((entry) => entry.getId() === target) : undefined;
            return original?.getContent().body;
          }
          const mine = event.getSender() === props.client.getUserId();
          const body = () => { props.version(); return event.getType() === EventType.RoomMessage && !event.isDecryptionFailure() ? event.getContent().body : undefined; };
          return <article class="message" data-own={mine}>
            <div class="message-meta"><span>{mine ? 'You' : props.room.getMember(props.peer)?.name || 'Contact'}</span><time datetime={new Date(event.getTs()).toISOString()}>{new Date(event.getTs()).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time></div>
            <Show when={body()} fallback={<p>Encrypted message · Waiting for a verified decryption key</p>}>
              <Show when={(props.version(), replyText())}><blockquote>{replyText()}</blockquote></Show>
              <p>{body()}</p>
              <Show when={event.getContent().msgtype === MsgType.File && event.getContent().file}>
                <button class="text-button message-action" onClick={() => downloadAttachment(props.client, event.getContent().file, String(body())).catch(() => setError('Could not download and verify the encrypted attachment.'))}>Download attachment</button>
              </Show>
              <div class="message-actions"><button class="text-button message-action" onClick={() => setReply(event)}>Reply</button>
                <button class="text-button message-action" onClick={() => hideMessage(event.getId())}>Hide locally</button></div>
            </Show>
            <Show when={mine}><small>{(props.version(), props.room.hasUserReadEvent(props.peer, event.getId()!)) ? 'Read'
              : delivered().has(event.getId()!) ? 'Delivered to a verified device' : 'Accepted by server'}</small></Show>
          </article>;
        }}
      </For>
      <For each={props.pending()}>{(item) => <article class="message pending" data-own="true"><p>Queued on this device</p><div class="actions"><button class="text-button" onClick={props.retry}>Retry</button><button class="text-button" onClick={() => props.discard(item.id).catch(() => setError('Could not remove the queued item.'))}>Remove</button></div></article>}</For>
    </div>
    <Show when={props.paused() && props.pending().length}><p role="status">A message is waiting for connection or device verification.</p></Show>
    <Show when={(props.version(), props.room.getMember(props.peer)?.typing)}><p role="status" class="typing">Contact is typing…</p></Show>
    <Show when={props.receipts()}><button class="text-button confirm-read" onClick={markRead}>Mark as read and send receipt</button></Show>
    <Show when={error()}><p class="error" role="alert">{error()}</p></Show>
    <form class="composer" onSubmit={submit}>
      <Show when={reply()}><div class="reply-preview"><span>Reply to {reply()?.getContent().body}</span><button type="button" class="text-button" onClick={() => setReply(undefined)}>Remove reply</button></div></Show>
      <label for="message-body">Message</label>
      <div class="composer-input"><textarea id="message-body" rows="2" maxlength="4000" required value={text()} onInput={(event) => updateText(event.currentTarget.value)} /><button class="button primary" disabled={saving() || !trusted.latest || !text().trim()}>Send</button></div>
      <label class="attachment-input">Attach a file <input type="file" aria-label="Attach a file" disabled={!trusted.latest || attachmentProgress() !== undefined || !navigator.onLine}
        onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void attach(file); }} /></label>
      <Show when={attachmentProgress() !== undefined}><div class="actions"><span role="status">Encrypted upload · {attachmentProgress()}%</span><button type="button" class="text-button" onClick={() => uploadController?.abort()}>Cancel upload</button></div></Show>
    </form>
  </div>;
}
