# Threat model

## Account and profile slice

| Boundary | Risk | Control |
| --- | --- | --- |
| Browser to Supabase Auth | OAuth code interception or callback abuse | Provider flow uses PKCE and an exact frontend callback allowlist. |
| Browser session | Token theft through malicious script | Serve browser code from the controlled Vercel deployment, avoid unrelated scripts, and apply security headers. The Supabase JavaScript client persists login sessions in browser storage. Same-origin code execution can steal them. |
| Browser to API and Supabase | Cross-account profile access | Supabase verifies the bearer token and enforces profile ownership using `auth.uid()` and RLS. The profile RPC runs with the caller's privileges. |
| User-controlled inputs | Invalid, oversized or misleading identity fields | API validation and database constraints bound the username and display name and enforce global username uniqueness. The app renders values as text. |

The production account gate includes checking OAuth callbacks and rate limits, validating session expiry and sign-out behavior, inspecting browser policy on the deployed origins, and running database isolation tests against separate accounts.

## Messaging release gate

Prove browser key persistence, authenticated device verification, key-change handling, and revocation with separate browser contexts before exposing the messaging API. Review endpoint compromise, malicious frontend updates, key substitution, replay and out-of-order delivery, and metadata retention. Keep message plaintext and private keys out of server requests, logs, and storage. State what the selected protocol guarantees and what data the servers can see.

## Current messaging controls and risks

| Boundary | Protection | Remaining exposure |
| --- | --- | --- |
| Browser to Synapse | The Matrix SDK encrypts text, attachments, and delivery acknowledgements. The app checks contact trust and uses the SDK’s signed-device mode. | Synapse can observe membership, public device keys, event timing, and payload size. A compromised homeserver can withhold or reorder events and try to present new keys. |
| Browser storage | Crypto state is scoped to a device. The outbox encrypts drafts before IndexedDB writes. A Web Lock protects the crypto store from simultaneous browser tabs. | Code running in the same origin, a compromised browser, or a privileged extension can read displayed content and interact with locally stored keys. Browser eviction or storage clearing may remove unsent messages. |
| Account to device broker | FastAPI validates the account, derives its Matrix identity, and issues a short-lived assertion to Synapse. Signed-device verification uses separate client keys. | The broker signing secret can mint Matrix account sessions. A leaked admin credential can revoke or deactivate accounts. Hold both in server-only secrets and rotate them as needed. |
| Recovery | The SDK encrypts backup keys and cross-signing secrets using a user-held recovery key. | Lose the key and the original trusted devices, and some history can become unrecoverable. Anyone who acquires that key and account access can recover available keys. |
| Files | The sender encrypts bytes and sends the filename and key within an encrypted message. The downloaded ciphertext is checked against the encrypted event’s hash. | Recipients control their copies. Encrypted files cannot be scanned for malicious plaintext by the homeserver. A recipient should treat downloaded files as untrusted. |

Public release requires full-stack and hosted checks in [Testing](../TESTING.md). The protocol fixture, unit tests, and local browser checks do not represent an independent security audit.
