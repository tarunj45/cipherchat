import { A, Navigate, Route, Router, useNavigate } from '@solidjs/router';
import type { Session } from '@supabase/supabase-js';
import {
  createContext, createEffect, createResource, createSignal, lazy, Match, onCleanup,
  onMount, Show, Switch, useContext,
} from 'solid-js';
import type { Accessor, ParentProps } from 'solid-js';
import { render } from 'solid-js/web';
import { accountConfigured, auth, passkeysAvailable, profilePreferences, profileRequest, setDiscoverable } from './services';
import { PasskeySettings } from './passkeys';
import { applySavedTheme, ThemeSettings } from './theme';
import { DeleteAccount } from './delete-account';
import { PrivacyInfo, SecurityInfo } from './product-info';
import type { Profile } from './services';
import './styles.css';

const Account = createContext<Accessor<Session | null | undefined>>(() => undefined);
const Messaging = lazy(() => import('./messaging/workspace').then((module) => ({ default: module.Messaging })));

function Shell(props: ParentProps) {
  const [session, setSession] = createSignal<Session | null | undefined>(auth ? undefined : null);
  if (auth) {
    const { data: { subscription } } = auth.onAuthStateChange((_event, value) => setSession(value));
    onCleanup(() => subscription.unsubscribe());
  }

  return (
    <Account.Provider value={session}>
      <div class="site-shell">
        <header class="topbar">
          <A class="brand" href="/"><img src="/favicon.svg" alt="" />CipherChat</A>
          <nav aria-label="Main navigation">
            <Show when={session()}><A class="nav-link" href="/app/chats">Messages</A></Show>
            <A class="nav-link" href={session() ? '/app' : '/login'}>{session() ? 'My account' : 'Sign in'}</A>
          </nav>
        </header>
        <main id="main">{props.children}</main>
        <footer><span>CipherChat</span><nav aria-label="Product information"><A href="/security">Security</A><A href="/privacy">Privacy</A></nav></footer>
      </div>
    </Account.Provider>
  );
}

function Landing() {
  const session = useContext(Account);
  return (
    <section class="hero" aria-labelledby="landing-title">
      <div class="hero-copy">
        <h1 id="landing-title">Your words.<br />Your frequency.<br /><em>Your privacy.</em></h1>
        <p>Find someone by username, verify your connection, and start a private conversation.</p>
        <A class="button primary" href={session() ? '/app/chats' : '/login'}>{session() ? 'Open messages' : 'Get started'}</A>
      </div>
      <div class="signal" aria-hidden="true"><img src="/favicon.svg" alt="" /></div>
    </section>
  );
}

function Login() {
  const session = useContext(Account);
  const [email, setEmail] = createSignal('');
  const [sentTo, setSentTo] = createSignal('');
  const [code, setCode] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [resendIn, setResendIn] = createSignal(0);

  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Sign-in could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  function startResendTimer() {
    const until = Date.now() + 60_000;
    setResendIn(60);
    const interval = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setResendIn(remaining);
      if (!remaining) window.clearInterval(interval);
    }, 250);
    return interval;
  }

  let resendTimer: number | undefined;
  onCleanup(() => window.clearInterval(resendTimer));

  function sendCode(address: string) {
    return run(async () => {
      if (!auth) return;
      const { error } = await auth.signInWithOtp({
        email: address, options: { emailRedirectTo: `${location.origin}/auth/callback` },
      });
      if (error) throw new Error('Could not send a sign-in email. Check the address or try again shortly.');
      setSentTo(address);
      setCode('');
      window.clearInterval(resendTimer);
      resendTimer = startResendTimer();
    });
  }

  return (
    <Show when={!session()} fallback={<Navigate href="/app" />}>
      <section class="panel">
        <h1>Sign in</h1>
        <Show when={accountConfigured && auth} fallback={<p role="status">Account access is unavailable until Supabase and the API are configured.</p>}>
          {(client) => <>
            <Show when={sentTo()} fallback={<>
              <button class="button secondary" type="button" disabled={busy()} onClick={() => run(async () => {
                const { error } = await client().signInWithOAuth({
                  provider: 'google', options: { redirectTo: `${location.origin}/auth/callback` },
                });
                if (error) throw new Error('Google sign-in is currently unavailable.');
              })}>Continue with Google</button>
              <Show when={passkeysAvailable()}><button class="button secondary alternate-login" type="button" disabled={busy()} onClick={() => run(async () => {
                const { error } = await client().signInWithPasskey();
                if (error) throw new Error('Could not sign in with a passkey. Try email or Google.');
              })}>Continue with passkey</button></Show>
              <div class="divider">or use email</div>
              <form onSubmit={(event) => { event.preventDefault(); void sendCode(email().trim()); }}>
                <label for="email">Email address</label>
                <input id="email" type="email" autocomplete="email" required value={email()} onInput={(event) => setEmail(event.currentTarget.value)} />
                <button class="button primary" disabled={busy()}>Send sign-in email</button>
              </form>
            </>}>
              <p>Check <strong>{sentTo()}</strong>. Open the sign-in link in this browser, or enter the six-digit code if your email includes one.</p>
              <form onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  const { error } = await client().verifyOtp({ email: sentTo(), token: code(), type: 'email' });
                  if (error) throw new Error('The code is invalid or expired. Try again or request a new one.');
                });
              }}>
                <label for="code">Sign-in code</label>
                <input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required
                  value={code()} onInput={(event) => setCode(event.currentTarget.value.replace(/[^0-9]/g, ''))} />
                <button class="button primary" disabled={busy()}>Verify and sign in</button>
              </form>
              <div class="actions">
                <button class="text-button" disabled={busy() || resendIn() > 0} onClick={() => sendCode(sentTo())}>
                  {resendIn() > 0 ? `Resend in ${resendIn()}s` : 'Resend email'}
                </button>
                <button class="text-button" disabled={busy()} onClick={() => { setSentTo(''); setError(''); }}>Change email</button>
              </div>
            </Show>
            <Show when={error()}><p class="error" role="alert">{error()}</p></Show>
          </>}
        </Show>
      </section>
    </Show>
  );
}

function Callback() {
  const navigate = useNavigate();
  const [failed, setFailed] = createSignal(false);
  onMount(async () => {
    const code = new URLSearchParams(location.search).get('code');
    history.replaceState(history.state, '', location.pathname);
    if (!auth || !code) { setFailed(true); return; }
    try {
      const { error } = await auth.exchangeCodeForSession(code);
      if (error) { setFailed(true); return; }
      navigate('/app', { replace: true });
    } catch {
      setFailed(true);
    }
  });
  return <section class="panel"><h1>Sign in</h1><Show when={failed()} fallback={<p role="status">Completing sign-in…</p>}>
    <p role="alert">Sign-in could not be completed. Request a new link or try another sign-in method.</p><A href="/login">Back to sign-in</A>
  </Show></section>;
}

function ProfileEditor(props: { session: Session }) {
  const [profile, { mutate, refetch }] = createResource(() => props.session.user.id,
    () => profileRequest<Profile | null>(props.session.access_token));
  const [preferences, preferencesActions] = createResource(
    () => profile.state === 'ready' && Boolean(profile()), () => profilePreferences(props.session.access_token));
  const [savingPrivacy, setSavingPrivacy] = createSignal(false);
  const [username, setUsername] = createSignal('');
  const [displayName, setDisplayName] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [feedback, setFeedback] = createSignal('');
  const [error, setError] = createSignal('');
  createEffect(() => {
    if (profile.state !== 'ready') return;
    setUsername(profile()?.username ?? '');
    setDisplayName(profile()?.display_name ?? '');
  });

  async function save(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      mutate(await profileRequest<Profile>(props.session.access_token, { username: username(), display_name: displayName() }));
      setFeedback('Profile saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  }

  async function changeDiscoverability(visible: boolean) {
    setSavingPrivacy(true); setError(''); setFeedback('');
    try {
      preferencesActions.mutate(await setDiscoverable(props.session.access_token, visible));
      setFeedback('Privacy preference saved.');
    } catch { setError('Could not save your privacy preference.'); await preferencesActions.refetch(); }
    finally { setSavingPrivacy(false); }
  }

  async function signOut() {
    setError('');
    try {
      const { revokeLocalSession } = await import('./messaging/client');
      await revokeLocalSession(props.session.user.id);
      const result = await auth?.signOut();
      if (result?.error) setError('Could not sign out. Try again.');
    } catch {
      setError('Could not sign out. Try again.');
    }
  }

  return <section class="panel">
    <h1>Your profile</h1>
    <p>{props.session.user.email}</p>
    <A class="nav-link" href="/app/chats">Open messages</A>
    <Switch>
      <Match when={profile.loading}><p role="status">Loading profile…</p></Match>
      <Match when={profile.error}><p class="error" role="alert">Could not load your profile.</p><button class="button secondary" onClick={() => refetch()}>Retry</button></Match>
      <Match when={profile.state === 'ready'}>
        <form onSubmit={save}>
          <label for="display-name">Display name</label>
          <input id="display-name" autocomplete="nickname" required maxlength="60" value={displayName()}
            onInput={(event) => setDisplayName(event.currentTarget.value)} />
          <label for="username">Username</label>
          <input id="username" autocomplete="username" autocapitalize="none" spellcheck={false} required pattern="[a-z0-9_]{3,24}"
            maxlength="24" aria-describedby="username-hint" value={username()} onInput={(event) => setUsername(event.currentTarget.value)} />
          <small id="username-hint">3–24 lowercase letters, numbers, or underscores.</small>
          <button class="button primary" disabled={busy()}>Save profile</button>
        </form>
      </Match>
    </Switch>
    <Show when={preferences.state === 'ready' && preferences()}>
      <fieldset class="privacy-controls"><legend>Privacy</legend><label>
        <input type="checkbox" checked={preferences()?.discoverable} disabled={savingPrivacy()}
          onChange={(event) => { const visible = event.currentTarget.checked; event.currentTarget.checked = !visible; void changeDiscoverability(visible); }} />
        Allow exact username lookup
      </label></fieldset>
    </Show>
    <Show when={feedback()}><p role="status">{feedback()}</p></Show>
    <Show when={error()}><p class="error" role="alert">{error()}</p></Show>
    <ThemeSettings />
    <PasskeySettings />
    <button class="text-button sign-out" onClick={signOut}>Sign out</button>
    <DeleteAccount email={props.session.user.email ?? ''} accountId={props.session.user.id} />
  </section>;
}

function PrivateAccount(props: { messaging?: boolean }) {
  const session = useContext(Account);
  return <Switch>
    <Match when={session() === undefined}><p class="panel" role="status">Checking your session…</p></Match>
    <Match when={session() === null}><Navigate href="/login" /></Match>
    <Match when={session()}>{(current) => <Show when={accountConfigured} fallback={<p class="panel" role="status">Account access is unavailable until the API is configured.</p>}>
      <Show when={current().user.id} keyed>
        <Show when={props.messaging} fallback={<ProfileEditor session={current()} />}><Messaging session={current()} /></Show>
      </Show>
    </Show>}</Match>
  </Switch>;
}

applySavedTheme();
render(() => <Router root={Shell}>
  <Route path="/" component={Landing} />
  <Route path="/login" component={Login} />
  <Route path="/auth/callback" component={Callback} />
  <Route path="/security" component={SecurityInfo} />
  <Route path="/privacy" component={PrivacyInfo} />
  <Route path="/app" component={() => <PrivateAccount />} />
  <Route path="/app/chats" component={() => <PrivateAccount messaging />} />
  <Route path="*" component={() => <section class="panel"><h1>Page unavailable</h1><A href="/">Back to CipherChat</A></section>} />
</Router>, document.getElementById('root')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}
