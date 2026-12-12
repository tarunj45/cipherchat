# Benchmarks

From `apps/web`, run `npm test -- --grep "measure established Matrix"` with `CIPHERCHAT_BENCH=1`. The test writes `benchmarks/local-protocol.json` with raw observations and percentiles.

The browser fixture establishes a session before starting its timer. Each measurement includes encrypting a 256-byte body, creating an encrypted event envelope, and decrypting it in a second local Matrix crypto machine. This measures local browser work and JSON serialization. Network transit, managed accounts, and Synapse processing are outside the measurement.

The recorded 12 December 2026 run completed 30 samples in Chromium 158 on an AMD Ryzen 5 7530U with Matrix WASM 18.9.2. Median latency was **1.4 ms** and p95 was **1.9 ms**. See [raw observations](local-protocol.json).

Run the full-stack suite against a persistent test service for delivery latency and concurrency measurements. Record the deployment region, infrastructure, browser, message size, sample counts, and observed failure rates alongside those results.
