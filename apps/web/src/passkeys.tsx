import { For, Show, createResource, createSignal } from 'solid-js';
import { auth, passkeysAvailable } from './services';

export function PasskeySettings() {
  if (!auth || !passkeysAvailable()) return null;
  const provider = auth;
  const [keys, { refetch }] = createResource(async () => {
    const { data, error } = await provider.passkey.list();
    return error ? null : data;
  });
  const [working, setWorking] = createSignal(false);
  const [confirming, setConfirming] = createSignal('');
  const [status, setStatus] = createSignal('');

  async function change(task: () => Promise<{ error: unknown }>, success: string) {
    setWorking(true); setStatus('');
    try {
      const { error } = await task();
      if (error) throw new Error();
      setConfirming(''); setStatus(success); await refetch();
    } catch { setStatus('Could not update your passkeys. Try again.'); }
    finally { setWorking(false); }
  }

  return <fieldset class="privacy-controls"><legend>Passkeys</legend>
    <p>Passkeys sign you into your account. Verify messaging devices separately in the Trust Center.</p>
    <Show when={keys.loading}><p role="status">Loading passkeys…</p></Show>
    <Show when={keys() === null}><p role="status">Passkeys are unavailable on this account.</p></Show>
    <ul class="passkey-list"><For each={keys()}>{(key) => <li>
      <span>{key.friendly_name || `Passkey registered ${new Date(key.created_at).toLocaleDateString()}`}</span>
      <Show when={confirming() === key.id} fallback={<button class="text-button" disabled={working()} onClick={() => setConfirming(key.id)}>Remove</button>}>
        <button class="text-button" disabled={working()} onClick={() => change(() => provider.passkey.delete({ passkeyId: key.id }), 'Passkey removed.')}>Confirm removal</button>
        <button class="text-button" disabled={working()} onClick={() => setConfirming('')}>Cancel</button>
      </Show>
    </li>}</For></ul>
    <button class="button secondary" disabled={working() || keys() === null} onClick={() => change(() => provider.registerPasskey(), 'Passkey added.')}>Add passkey</button>
    <Show when={status()}><p role="status">{status()}</p></Show>
  </fieldset>;
}
