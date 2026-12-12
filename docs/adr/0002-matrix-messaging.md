# 0002 · Use Matrix for encrypted messaging

**Status** Implemented in the repository. Full service integration is a release gate.

CipherChat uses the Matrix JavaScript SDK, its Rust cryptographic implementation, and a persistent Synapse homeserver. This preserves the selected SolidJS and FastAPI Vercel deployments and Supabase for account data. Synapse owns encrypted event storage, message history and synchronization, public device records, and encrypted media. Using the complete Matrix protocol avoided the need to emulate Matrix security and delivery semantics in FastAPI.

The API checks the Supabase user and issues a 30-second assertion to Synapse. It derives the Matrix user ID from that validated account, never from browser input. The signing secret is distinct from Supabase signing keys. Clients hold Matrix device tokens and keep local cryptographic state in IndexedDB.

Both users compare SAS security codes before user messages can be sent. Only cross-signed devices participate in content encryption. Backup stores are encrypted through the SDK. Authorization and key-handling behavior use Matrix APIs and will be verified together with the server setup before release.

[Matrix SDK](https://matrix-org.github.io/matrix-js-sdk/) · [Matrix Client-Server API](https://spec.matrix.org/latest/client-server-api/) · [Synapse JWT login](https://element-hq.github.io/synapse/latest/jwt.html)
