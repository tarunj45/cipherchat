# Message delivery

| State | Meaning |
| --- | --- |
| Queued on this device | The local outbox stored an encrypted draft in IndexedDB. |
| Accepted by server | Synapse accepted the encrypted Matrix event and assigned an event ID. |
| Delivered to a verified device | A verified recipient browser decrypted the event and sent an encrypted delivery acknowledgement. The app batches acknowledgements for recent visible timeline events. |
| Read | The recipient sent a read receipt after opting into that control. |

The outbox assigns a stable transaction ID to every draft and reuses it for retry. The same Matrix device and session keep this identity across reconnect. The queue bounds stored drafts at 100 and retries transient failures with backoff. A queue removal cancels future retries from that browser. The recipient may still have the event if acceptance occurred before removal.

Matrix assigns timeline order, with the SDK reconciling local events and paginated events. CipherChat does not promise cross-room ordering or delivery to every device. Browsers may evict local drafts and keys. Signing out revokes the local Matrix session and a new browser device can require verification. Message bodies can become unavailable if the only copy of the decryption keys is lost.
