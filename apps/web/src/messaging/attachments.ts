import { decryptAttachment, encryptAttachment } from 'matrix-encrypt-attachment';
import type { IEncryptedFile } from 'matrix-encrypt-attachment';
import type { MatrixClient } from 'matrix-js-sdk';
import { matrixUrl } from '../services';

export const MAX_FILE_BYTES = 8 * 1024 * 1024;

export interface Attachment {
  file: IEncryptedFile & { url: string; v: 'v2'; hashes: { sha256: string } };
  size: number;
}

export async function uploadAttachment(client: MatrixClient, file: File, controller: AbortController,
  onProgress: (percentage: number) => void): Promise<Attachment> {
  if (!file.size || file.size > MAX_FILE_BYTES) throw new Error('Choose a file smaller than 8 MiB.');
  const { data, info } = await encryptAttachment(await file.arrayBuffer());
  if (info.v !== 'v2' || !info.hashes?.sha256) throw new Error('Unexpected encrypted file format.');
  controller.signal.throwIfAborted();
  const upload = await client.uploadContent(data, {
    includeFilename: false, type: 'application/octet-stream', abortController: controller,
    progressHandler: ({ loaded, total }) => { if (total) onProgress(Math.floor(100 * loaded / total)); },
  });
  return { file: { ...info, v: 'v2', hashes: { sha256: info.hashes.sha256 }, url: upload.content_uri }, size: file.size };
}

export async function downloadAttachment(client: MatrixClient, file: Attachment['file'], name: string) {
  if (!file?.hashes?.sha256 || file.v !== 'v2' || typeof file.url !== 'string' || !file.url.startsWith('mxc://')) {
    throw new Error('This attachment has unsupported encryption metadata.');
  }
  const url = client.mxcUrlToHttp(file.url, undefined, undefined, undefined, false, false, true);
  if (!url || !matrixUrl || new URL(url).origin !== new URL(matrixUrl).origin) throw new Error('Invalid media server.');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${client.getAccessToken()}` },
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok || !response.body) throw new Error('The encrypted file is unavailable.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FILE_BYTES) throw new Error('The encrypted file exceeds the download limit.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const encrypted = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { encrypted.set(chunk, offset); offset += chunk.byteLength; }
  const plaintext = await decryptAttachment(encrypted.buffer, file);
  const link = document.createElement('a');
  const objectUrl = URL.createObjectURL(new Blob([plaintext], { type: 'application/octet-stream' }));
  link.href = objectUrl;
  link.download = name.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 120) || 'cipherchat-attachment';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
