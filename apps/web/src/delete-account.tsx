import { Show, createSignal } from 'solid-js';
import { accountDeletionEnabled, auth, deleteOwnAccount } from './services';

export function DeleteAccount(props: { email: string; accountId: string }) {
  if (!auth || !accountDeletionEnabled || !props.email) return null;
  const provider = auth;
  const [started, setStarted] = createSignal(false);
  const [sending, setSending] = createSignal(false);
  const [code, setCode] = createSignal('');
  const [status, setStatus] = createSignal('');
  const [verified, setVerified] = createSignal<string>();

  async function sendCode() {
    setSending(true); setStatus(''); setVerified(undefined); setCode('');
    try {
      const { error } = await provider.signInWithOtp({ email: props.email, options: { shouldCreateUser: false } });
      if (error) throw new Error();
      setStarted(true);
    } catch { setStatus('Could not send a verification code. Try again shortly.'); }
    finally { setSending(false); }
  }

  async function removeAccount(event: SubmitEvent) {
    event.preventDefault(); setSending(true); setStatus('');
    try {
      let token = verified();
      if (!token) {
        const { data, error } = await provider.verifyOtp({ email: props.email, token: code(), type: 'email' });
        if (error || !data.session || data.user?.id !== props.accountId) throw new Error('The email code is invalid or expired.');
        token = data.session.access_token;
        setVerified(token); setCode('');
      }
      await deleteOwnAccount(token);
      localStorage.removeItem(`cipherchat:matrix:${props.accountId}`);
      localStorage.removeItem(`cipherchat:device:${props.accountId}`);
      await provider.signOut({ scope: 'local' });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not delete the account.');
    } finally { setSending(false); }
  }

  return <details class="delete-account"><summary>Delete account</summary>
    <p>Deletion deactivates your messaging identity and deletes your profile and sign-in account. Messages already received by others can remain on their devices.</p>
    <Show when={started()} fallback={<button class="button secondary" disabled={sending()} onClick={sendCode}>Send deletion verification code</button>}>
      <form onSubmit={removeAccount}>
        <Show when={!verified()}>
          <label for="deletion-code">Email verification code</label>
          <input id="deletion-code" inputmode="numeric" autocomplete="one-time-code" required maxlength="6" pattern="[0-9]{6}" value={code()} onInput={(event) => setCode(event.currentTarget.value)} />
        </Show>
        <button class="button secondary" disabled={sending()}>Permanently delete account</button>
        <button class="text-button" type="button" disabled={sending()} onClick={sendCode}>Request a new code</button>
      </form>
    </Show>
    <Show when={status()}><p role="alert" class="error">{status()}</p></Show>
  </details>;
}
