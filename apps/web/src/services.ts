import { createClient } from '@supabase/supabase-js';

const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_API_URL, VITE_MATRIX_URL, VITE_ENABLE_PASSKEYS } = import.meta.env;
const passkeysEnabled = VITE_ENABLE_PASSKEYS === 'true';

export const passkeysAvailable = () => passkeysEnabled && window.isSecureContext && Boolean(window.PublicKeyCredential);
export const accountDeletionEnabled = import.meta.env.VITE_ENABLE_ACCOUNT_DELETION === 'true';

export const auth = VITE_SUPABASE_URL && VITE_SUPABASE_PUBLISHABLE_KEY
  ? createClient(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, {
      auth: { flowType: 'pkce', detectSessionInUrl: false, experimental: { passkey: passkeysEnabled } },
    }).auth
  : undefined;

export const accountConfigured = Boolean(auth && VITE_API_URL);
export const matrixUrl: string | undefined = VITE_MATRIX_URL?.replace(/\/$/, '');

export type Profile = { username: string; display_name: string };
export type DirectoryContact = Profile & { matrix_id: string };
export type MatrixSession = { user_id: string; device_id: string; access_token: string };
export type Preferences = { discoverable: boolean };

async function request<T>(path: string, token: string, method: string, data?: object): Promise<T> {
  const response = await fetch(`${VITE_API_URL.replace(/\/$/, '')}/api/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(data && { 'Content-Type': 'application/json' }) },
    body: data && JSON.stringify(data),
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'Could not complete the request.');
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function profileRequest<T extends Profile | null>(token: string, profile?: Profile): Promise<T> {
  return request('profile', token, profile ? 'PUT' : 'GET', profile);
}

export function findContact(token: string, username: string): Promise<DirectoryContact | null> {
  return request('directory', token, 'POST', { username });
}

export function openMatrixSession(token: string, device_id: string): Promise<MatrixSession> {
  return request('messaging/session', token, 'POST', { device_id });
}

export function profilePreferences(token: string): Promise<Preferences | null> {
  return request('preferences', token, 'GET');
}

export function setDiscoverable(token: string, discoverable: boolean): Promise<Preferences> {
  return request('preferences', token, 'PUT', { discoverable });
}

export function revokeMessagingDevice(token: string, deviceId: string): Promise<void> {
  return request(`messaging/devices/${encodeURIComponent(deviceId)}`, token, 'DELETE');
}

export function deleteOwnAccount(token: string): Promise<void> {
  return request('account', token, 'DELETE');
}
