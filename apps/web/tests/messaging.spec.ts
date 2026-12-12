import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const mail = 'http://127.0.0.1:54324';

test.skip(process.env.CIPHERCHAT_E2E !== '1', 'Requires local Synapse, Supabase, and FastAPI');

async function signIn(page: Page, request: APIRequestContext, username: string) {
  const email = `${username}@cipherchat.invalid`;
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Send sign-in email' }).click();
  await expect(page.getByLabel('Sign-in code')).toBeVisible();
  let code: string | undefined;
  await expect.poll(async () => {
    const response = await request.get(`${mail}/api/v1/messages`);
    if (!response.ok()) return false;
    const { messages } = await response.json();
    const letter = messages.find((item: { To: { Address: string }[] }) => item.To.some((entry) => entry.Address === email));
    if (!letter) return false;
    const full = await request.get(`${mail}/api/v1/message/${encodeURIComponent(letter.ID)}`);
    const content = await full.json();
    code = String(content.Text || content.HTML).match(/\b\d{6}\b/)?.[0];
    return Boolean(code);
  }).toBe(true);
  await page.getByLabel('Sign-in code').fill(code!);
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.getByLabel('Display name').fill(username);
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  await page.getByRole('link', { name: 'Open messages' }).click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 40_000 });
}

test('two verified clients send ciphertext and recover a message after reconnect', async ({ browser, request, baseURL }) => {
  test.setTimeout(180_000);
  const left = await browser.newContext({ baseURL });
  const right = await browser.newContext({ baseURL });
  try {
    const alice = await left.newPage();
    const bob = await right.newPage();
    const salt = randomBytes(5).toString('hex');
    await signIn(alice, request, `alice_${salt}`);
    await signIn(bob, request, `bob_${salt}`);
    await alice.getByLabel('Find a username').fill(`bob_${salt}`);
    await alice.getByRole('button', { name: 'Find', exact: true }).click();
    await alice.getByRole('button', { name: 'Invite to chat' }).click();
    await bob.getByRole('button', { name: /Invitation/ }).click();
    await bob.getByRole('button', { name: 'Accept invitation' }).click();
    await alice.getByRole('button', { name: 'Verify contact' }).click();
    await bob.getByRole('button', { name: 'Accept verification' }).click();
    await alice.getByRole('button', { name: 'Compare security codes' }).click();
    await expect(alice.getByRole('button', { name: 'They match' })).toBeVisible();
    await expect(bob.getByRole('button', { name: 'They match' })).toBeVisible();
    expect(await alice.locator('.verification-codes').textContent()).toEqual(await bob.locator('.verification-codes').textContent());
    await Promise.all([alice.getByRole('button', { name: 'They match' }).click(), bob.getByRole('button', { name: 'They match' }).click()]);
    await expect(alice.getByText('Encrypted · Verified contact')).toBeVisible();
    await expect(bob.getByText('Encrypted · Verified contact')).toBeVisible();

    await right.setOffline(true);
    const payload = `private-text-${salt}`;
    const submitted = alice.waitForRequest((outbound) => /\/send\/m\.room\.encrypted\//.test(outbound.url()));
    await alice.getByRole('textbox', { name: 'Message', exact: true }).fill(payload);
    await alice.getByRole('button', { name: 'Send', exact: true }).click();
    const wire = (await submitted).postData()!;
    expect(wire).not.toContain(payload);
    expect(JSON.parse(wire)).toHaveProperty('ciphertext');
    await expect(alice.getByText(payload, { exact: true })).toBeVisible();
    await right.setOffline(false);
    await expect(bob.getByText(payload, { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(bob.getByText(payload, { exact: true })).toHaveCount(1);
  } finally {
    await left.close();
    await right.close();
  }
});
