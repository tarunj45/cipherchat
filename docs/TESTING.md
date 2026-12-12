# Testing and release checks

## Independent checks

- Run `npm ci`, `npm run build`, and `npx playwright install chromium` in `apps/web`, then run `npm test`. Browser tests cover mobile and desktop signed-out routes, IndexedDB queue persistence, attachment encryption and hash verification, and the Matrix WASM protocol fixture.
- Run `python -m pip install -r requirements-dev.txt` and `python -m unittest discover -s tests -v` in `apps/api`. API unit tests use controlled fixtures for external providers.
- Run the full-stack Playwright check with `CIPHERCHAT_E2E=1` once local Supabase, Synapse and FastAPI are running. The test creates disposable accounts, receives email codes through Mailpit, verifies two devices, checks the network message is ciphertext, and tests delivery to a recipient after reconnection.

## Staging release checks

1. Sign in with Google OAuth and email OTP, and verify that logout clears the session.
2. Create two accounts and exchange messages after comparing security codes. Check that a third account cannot join the private room or decrypt a captured fixture event.
3. Disconnect the recipient. Send a message, reconnect, and inspect accepted, delivered and read states separately. Then disconnect the sender, queue a message, recover from a dropped network response, and check for one logical event.
4. Verify remotely revoked devices cannot sync old tokens or re-enroll the same device ID. Confirm that unknown devices must verify through an existing trusted device.
5. Upload, cancel, and download encrypted attachments. Inspect the Matrix network request, media store, and database for fixture content and keys. Confirm that the filename and file key appear only after client decryption.
6. Test local blocking, opted-in presence and receipts, username visibility, history limits, account deletion in staging, and PWA install and offline navigation.
7. Run sustained multi-client latency and connection tests before publishing throughput figures. Record host size, versions, concurrency, payload size, sample count, and p50/p95 results.

Keep release-only controls disabled until the matching checks pass in the intended environment. GitHub Actions runs the integrated suite on an isolated Docker stack when the repository is connected.
