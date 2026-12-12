import { Show, createResource, createSignal } from 'solid-js';
import { decodeRecoveryKey } from 'matrix-js-sdk/lib/crypto-api/recovery-key.js';
import type { startMessaging } from './client';

export function RecoverySettings(props: { connection: Awaited<ReturnType<typeof startMessaging>>; trusted: () => void }) {
  const { client, withRecoveryKey } = props.connection;
  const cryptoApi = client.getCrypto()!;
  const [configured, { refetch }] = createResource(() => client.secretStorage.hasKey());
  const [newKey, setNewKey] = createSignal('');
  const [entered, setEntered] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  async function setup() {
    setBusy(true); setNotice('');
    try {
      if (await client.secretStorage.hasKey()) throw new Error('A recovery key is already configured.');
      const state = await cryptoApi.getCrossSigningStatus();
      if (!state.privateKeysCachedLocally.masterKey || !state.privateKeysCachedLocally.selfSigningKey
        || !state.privateKeysCachedLocally.userSigningKey) throw new Error('Verify this device before setting up recovery.');
      await withRecoveryKey(async () => {
        const generated = await cryptoApi.createRecoveryKeyFromPassphrase();
        if (!generated.encodedPrivateKey) throw new Error('Could not generate a recovery key.');
        setNewKey(generated.encodedPrivateKey);
        await cryptoApi.bootstrapSecretStorage({ createSecretStorageKey: async () => generated, setupNewKeyBackup: true });
      });
      setNotice('Recovery is enabled. Save the key somewhere only you can access.');
      await refetch();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not enable encrypted recovery.');
    } finally { setBusy(false); }
  }

  async function restore(event: SubmitEvent) {
    event.preventDefault(); setBusy(true); setNotice('');
    try {
      const key = decodeRecoveryKey(entered().trim());
      setEntered('');
      const entry = await client.secretStorage.getKey();
      if (!entry || entry[1].algorithm !== 'm.secret_storage.v1.aes-hmac-sha2') throw new Error();
      const [id, info] = entry;
      if (!await client.secretStorage.checkKey(key, info)) throw new Error();
      if (!await cryptoApi.isSecretStorageReady() || !await cryptoApi.userHasCrossSigningKeys(client.getUserId()!, true)) throw new Error();
      await withRecoveryKey(async () => {
        await cryptoApi.bootstrapCrossSigning({});
        await cryptoApi.loadSessionBackupPrivateKeyFromSecretStorage();
        await cryptoApi.restoreKeyBackup();
      }, { id, key });
      props.trusted();
      setNotice('This device was verified and available conversation keys were restored.');
    } catch { setNotice('Could not restore keys. Check the recovery key and ensure a backup was enabled.'); }
    finally { setBusy(false); }
  }

  return <fieldset class="privacy-controls recovery"><legend>Encrypted recovery</legend>
    <p>Save a recovery key so you can verify a replacement device and restore the message keys already backed up.</p>
    <Show when={!configured.loading && !configured()}><button class="button secondary" disabled={busy()} onClick={setup}>Create recovery key</button></Show>
    <Show when={newKey()}><div class="recovery-key"><p class="mono">{newKey()}</p><button class="text-button" disabled={busy()} onClick={() => setNewKey('')}>I stored the key safely</button></div></Show>
    <Show when={configured()}><form onSubmit={restore}>
      <label for="recovery-key">Recovery key</label>
      <input id="recovery-key" type="password" autocomplete="off" required value={entered()} onInput={(event) => setEntered(event.currentTarget.value)} />
      <button class="button secondary" disabled={busy()}>Restore on this device</button>
    </form></Show>
    <Show when={notice()}><p role="status">{notice()}</p></Show>
  </fieldset>;
}
