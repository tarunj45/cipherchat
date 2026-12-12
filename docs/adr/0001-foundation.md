# 0001 · Accounts, hosting, and protocol feasibility

**Status** Superseded for the message relay by [0002](0002-matrix-messaging.md).

**Reviewed** 12 December 2026

The original reference repository contains frontend, backend, infrastructure, and educational source under AGPL-3.0. Its documentation describes WebAuthn, server-side infrastructure, and a Signal-based protocol design. CipherChat uses it as a research reference. [Reference directory](https://github.com/CarterPerez-dev/Cybersecurity-Projects/tree/main/PROJECTS/advanced/encrypted-p2p-chat)

Use SolidJS on Vercel for the browser app, FastAPI on Vercel for application APIs, and Supabase for managed Auth and Postgres. Profile routes act as a thin API over PostgREST with the caller's token. Postgres is the authority for ownership and uniqueness.

Plan for durable message rows and cursor recovery backed by Postgres with private Realtime notifications as wakeups, subject to the protocol validation. Background processing should be bounded and idempotent.

| Encryption candidate | Finding |
| --- | --- |
| Signal libsignal | Upstream documents unsupported external use. Its JavaScript distribution targets Node and native bindings. [Upstream](https://github.com/signalapp/libsignal) |
| Matrix JavaScript SDK with Rust crypto | Browser WebAssembly and IndexedDB are documented. The client SDK expects Matrix Client-Server API behavior. [SDK docs](https://matrix-org.github.io/matrix-js-sdk/) |
| Matrix Rust crypto WASM bindings | Browser-compatible Apache-2.0 bindings expose a crypto state machine without networking. Its outgoing requests still require correct Matrix device, key upload, key claim, to-device, and synchronization semantics. [Bindings](https://github.com/matrix-org/matrix-sdk-crypto-wasm) |

Matrix Rust crypto WASM 19.2.0 initialized in Chromium and retained distinct device identities across reload in two isolated contexts. The next protocol validation is encrypted exchange between clients and a review of every required server API. Integrating against a compatible Matrix server remains a candidate if implementing the required server semantics exceeds the project scope. Hosting implications follow from that decision.
