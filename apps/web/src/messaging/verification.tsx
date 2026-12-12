import { For, Show, createSignal, onCleanup } from 'solid-js';
import { VerificationPhase, VerificationRequestEvent, VerifierEvent } from 'matrix-js-sdk/lib/crypto-api/index.js';
import type { ShowSasCallbacks, VerificationRequest, Verifier } from 'matrix-js-sdk/lib/crypto-api/index.js';

export function Verification(props: { request: VerificationRequest; label: string; done: () => void }) {
  const [phase, setPhase] = createSignal(props.request.phase);
  const [code, setCode] = createSignal<ShowSasCallbacks>();
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  let verifying: Verifier | undefined;

  function onCode(value: ShowSasCallbacks) { setCode(value); }

  function bindVerifier() {
    const verifier = props.request.verifier;
    if (!verifier || verifying === verifier) return;
    verifying?.off(VerifierEvent.ShowSas, onCode);
    verifying = verifier;
    verifier.on(VerifierEvent.ShowSas, onCode);
    const existing = verifier.getShowSasCallbacks();
    if (existing) onCode(existing);
    void verifier.verify().catch(() => setError('Verification ended before both sides confirmed.'));
  }

  function changed() {
    setPhase(props.request.phase);
    bindVerifier();
    if (props.request.phase === VerificationPhase.Done) props.done();
  }

  props.request.on(VerificationRequestEvent.Change, changed);
  changed();
  onCleanup(() => {
    props.request.off(VerificationRequestEvent.Change, changed);
    verifying?.off(VerifierEvent.ShowSas, onCode);
  });

  async function run(action: () => Promise<unknown>) {
    setError(''); setBusy(true);
    try { await action(); }
    catch { setError('Could not complete this verification action.'); }
    finally { setBusy(false); }
  }

  return <aside class="trust-box" aria-label="Identity verification">
    <strong>Verify {props.label}</strong>
    <Show when={phase() === VerificationPhase.Requested}>
      <Show when={!props.request.initiatedByMe} fallback={<p>Waiting for the other person to accept.</p>}>
        <button class="button secondary" disabled={busy()} onClick={() => run(() => props.request.accept())}>Accept verification</button>
      </Show>
    </Show>
    <Show when={phase() === VerificationPhase.Ready}>
      <button class="button secondary" disabled={busy()} onClick={() => run(() => props.request.startVerification('m.sas.v1'))}>Compare security codes</button>
    </Show>
    <Show when={phase() === VerificationPhase.Started && !code()}><p role="status">Waiting for security codes…</p></Show>
    <Show when={code()} keyed>{(sas) => <>
      <p>Compare these codes with the other person in person or over a channel you already trust.</p>
      <Show when={sas.sas.emoji} fallback={<p class="mono">{sas.sas.decimal?.join(' · ')}</p>}>
        <ul class="verification-codes"><For each={sas.sas.emoji}>{([symbol, label]) => <li>{symbol} {label}</li>}</For></ul>
      </Show>
      <div class="actions">
        <button class="button primary" disabled={busy()} onClick={() => run(async () => { await sas.confirm(); setCode(undefined); })}>They match</button>
        <button class="button secondary" disabled={busy()} onClick={() => { sas.mismatch(); setCode(undefined); }}>They differ</button>
      </div>
    </>}</Show>
    <Show when={phase() === VerificationPhase.Done}><p role="status">Identity verified.</p><button class="text-button" onClick={props.done}>Done</button></Show>
    <Show when={phase() === VerificationPhase.Cancelled}><p role="status">Verification ended.</p><button class="text-button" onClick={props.done}>Dismiss</button></Show>
    <Show when={phase() < VerificationPhase.Cancelled}>
      <button class="text-button" disabled={busy()} onClick={() => run(() => props.request.cancel())}>Cancel verification</button>
    </Show>
    <Show when={error()}><p role="alert" class="error">{error()}</p></Show>
  </aside>;
}
