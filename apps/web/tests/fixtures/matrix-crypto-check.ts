import {
  DecryptionSettings, DeviceId, DeviceLists, EncryptionAlgorithm, EncryptionSettings, HistoryVisibility,
  OlmMachine, RequestType, RoomId, TrustRequirement, UserId, initAsync,
} from '@matrix-org/matrix-sdk-crypto-wasm';

const ALICE = '@alice:cipherchat.invalid';
const BOB = '@bob:cipherchat.invalid';
const ROOM = '!cipherchat-test:cipherchat.invalid';
const DEVICE = 'FIXTURE';

export async function checkMatrixCryptography(body: string, samples = 0) {
  await initAsync();
  const alice = await OlmMachine.initialize(new UserId(ALICE), new DeviceId(DEVICE));
  const bob = await OlmMachine.initialize(new UserId(BOB), new DeviceId(DEVICE));
  const outsider = await OlmMachine.initialize(new UserId('@outside:cipherchat.invalid'), new DeviceId(DEVICE));
  const directory: Record<string, Record<string, unknown>> = {};
  const bobPrekeys: Record<string, unknown> = {};

  try {
    // Test-only transport for the public key and to-device responses from the documented Matrix API.
    for (const [user, machine] of [[ALICE, alice], [BOB, bob]] as const) {
      for (const packet of await machine.outgoingRequests()) {
        if (packet.type !== RequestType.KeysUpload) continue;
        const upload = JSON.parse(packet.body);
        directory[user] = { [DEVICE]: upload.device_keys };
        if (user === BOB) Object.assign(bobPrekeys, upload.one_time_keys);
        await machine.markRequestAsSent(packet.id, packet.type, JSON.stringify({
          one_time_key_counts: { signed_curve25519: Object.keys(upload.one_time_keys).length },
        }));
      }
    }
    await alice.updateTrackedUsers([new UserId(BOB)]);
    for (const packet of await alice.outgoingRequests()) {
      if (packet.type !== RequestType.KeysQuery) continue;
      await alice.markRequestAsSent(packet.id, packet.type, JSON.stringify({ device_keys: directory, failures: {} }));
    }
    const claim = await alice.getMissingSessions([new UserId(BOB)]);
    if (!claim) throw new Error('The SDK did not ask for a recipient prekey.');
    const bobKey = Object.entries(bobPrekeys)[0];
    await alice.markRequestAsSent(claim.id, claim.type, JSON.stringify({
      one_time_keys: { [BOB]: { [DEVICE]: Object.fromEntries([bobKey]) } }, failures: {},
    }));

    const settings = new EncryptionSettings();
    settings.algorithm = EncryptionAlgorithm.MegolmV1AesSha2;
    settings.historyVisibility = HistoryVisibility.Joined;
    for (const packet of await alice.shareRoomKey(new RoomId(ROOM), [new UserId(BOB)], settings)) {
      const { messages } = JSON.parse(packet.body);
      if (messages[BOB]?.[DEVICE]) {
        const content = messages[BOB][DEVICE];
        await bob.receiveSyncChanges(JSON.stringify([{ type: packet.event_type, content, sender: ALICE }]), new DeviceLists(), new Map());
      }
      await alice.markRequestAsSent(packet.id, packet.type, '{}');
    }

    const encrypted = await alice.encryptRoomEvent(new RoomId(ROOM), 'm.room.message', JSON.stringify({ msgtype: 'm.text', body }));
    const event = JSON.stringify({
      type: 'm.room.encrypted', content: JSON.parse(encrypted), sender: ALICE,
      event_id: '$cipherchat-fixture', origin_server_ts: Date.now(),
    });
    const unlocked = await bob.decryptRoomEvent(event, new RoomId(ROOM), new DecryptionSettings(TrustRequirement.Untrusted));
    const outsiderDenied = await outsider.decryptRoomEvent(event, new RoomId(ROOM), new DecryptionSettings(TrustRequirement.Untrusted))
      .then(() => false, () => true);
    const milliseconds: number[] = [];
    for (let i = 0; i < samples; i++) {
      const content = JSON.stringify({ msgtype: 'm.text', body });
      const start = performance.now();
      const cipher = await alice.encryptRoomEvent(new RoomId(ROOM), 'm.room.message', content);
      const wire = JSON.stringify({ type: 'm.room.encrypted', content: JSON.parse(cipher), sender: ALICE,
        event_id: `$cipherchat-sample-${i}`, origin_server_ts: Date.now() });
      await bob.decryptRoomEvent(wire, new RoomId(ROOM), new DecryptionSettings(TrustRequirement.Untrusted));
      milliseconds.push(performance.now() - start);
    }
    return { recovered: JSON.parse(unlocked.event).content.body, ciphertextOnly: !event.includes(body), outsiderDenied, milliseconds };
  } finally {
    alice.close(); bob.close(); outsider.close();
  }
}
