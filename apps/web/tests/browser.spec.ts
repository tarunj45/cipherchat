import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { cpus, platform } from 'node:os';

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`signed-out navigation and layout at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Your words/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('link', { name: 'Get started' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.goto('/app/chats');
    await expect(page).toHaveURL(/\/login$/);
  });
}

test('outbox keeps ciphertext across reload and rejects modified metadata', async ({ page }) => {
  await page.goto('/');
  const original = await page.evaluate(async () => {
    const modulePath = '/src/messaging/outbox.ts';
    const { Outbox } = await import(modulePath);
    const outbox = await Outbox.open('test-outbox');
    await outbox.add('room-a', { body: 'cipherchat-private-fixture' });
    const [entry] = await outbox.list();
    outbox.close();
    return { id: entry.id, encrypted: Array.from(new Uint8Array(entry.sealed)) };
  });
  expect(new TextDecoder().decode(Uint8Array.from(original.encrypted))).not.toContain('cipherchat-private-fixture');
  await page.reload();
  const after = await page.evaluate(async (id) => {
    const modulePath = '/src/messaging/outbox.ts';
    const { Outbox } = await import(modulePath);
    const outbox = await Outbox.open('test-outbox');
    const [entry] = await outbox.list();
    const draft = await outbox.read(entry);
    const tampered = await outbox.read({ ...entry, room: 'room-b' }).then(() => false, () => true);
    await outbox.remove(id);
    const remaining = (await outbox.list()).length;
    outbox.close();
    return { body: draft.body, tampered, remaining };
  }, original.id);
  expect(after).toEqual({ body: 'cipherchat-private-fixture', tampered: true, remaining: 0 });
});

test('Matrix attachment ciphertext round-trips and fails hash verification after tampering', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const modulePath = '/tests/fixtures/attachment-check.ts';
    const { attachmentSelfCheck } = await import(modulePath);
    return attachmentSelfCheck('cipherchat-attachment-fixture');
  });
  expect(result).toEqual({ distinct: true, recovered: 'cipherchat-attachment-fixture', tamperRejected: true });
});

test('Matrix WASM ciphertext decrypts only on the intended recipient in a protocol fixture', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const modulePath = '/tests/fixtures/matrix-crypto-check.ts';
    const { checkMatrixCryptography } = await import(modulePath);
    return checkMatrixCryptography('cipherchat-protocol-fixture');
  });
  expect(result).toMatchObject({ recovered: 'cipherchat-protocol-fixture', ciphertextOnly: true, outsiderDenied: true });
});

test('measure established Matrix message encryption and decryption', async ({ page, browser }) => {
  test.skip(process.env.CIPHERCHAT_BENCH !== '1', 'Explicit opt-in benchmark');
  test.setTimeout(120_000);
  await page.goto('/');
  const { milliseconds, recovered } = await page.evaluate(async () => {
    const modulePath = '/tests/fixtures/matrix-crypto-check.ts';
    const { checkMatrixCryptography } = await import(modulePath);
    return checkMatrixCryptography('x'.repeat(256), 30);
  });
  expect(recovered).toHaveLength(256);
  expect(milliseconds).toHaveLength(30);
  const sorted = [...milliseconds].sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1];
  const result = {
    scenario: 'Established-session sequential Matrix message encryption and decryption in one Chromium renderer',
    platform: platform(), cpu: cpus()[0].model.trim(), chromium: browser.version(), matrixWasm: '18.9.2',
    plaintextBytes: 256, sampleCount: milliseconds.length, p50Milliseconds: percentile(0.5), p95Milliseconds: percentile(0.95),
    samplesMilliseconds: milliseconds,
  };
  await writeFile(new URL('../../../benchmarks/local-protocol.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
});
