import { decryptAttachment, encryptAttachment } from 'matrix-encrypt-attachment';

export async function attachmentSelfCheck(message: string) {
  const { data, info } = await encryptAttachment(new TextEncoder().encode(message).buffer);
  const recovered = new TextDecoder().decode(await decryptAttachment(data, info));
  const copy = new Uint8Array(data.slice(0));
  copy[0] ^= 1;
  const tamperRejected = await decryptAttachment(copy.buffer, info).then(() => false, () => true);
  return { distinct: new TextDecoder().decode(data) !== message, recovered, tamperRejected };
}
