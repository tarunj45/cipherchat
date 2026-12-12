import { A } from '@solidjs/router';

export function SecurityInfo() {
  return <article class="info-page">
    <h1>Security</h1>
    <h2>Compare security codes before you send</h2>
    <p>When you connect with a contact, CipherChat asks you to compare a short code using a channel you already trust. The app uses device verification and Matrix encryption to protect text and files between participating devices.</p>
    <h2>Recover a trusted device</h2>
    <p>Save a recovery key from the Trust Center. It can restore available encryption keys and verify a replacement device. A Google or email sign-in restores your account access. Recovery of encrypted history depends on your trusted devices and backups.</p>
    <h2>Keep your browser secure</h2>
    <p>Messages are decrypted in your browser. Anyone with access to your unlocked browser can read them. Browser extensions and changes to the web app can affect this protection.</p>
    <A href="/privacy">Read about privacy</A>
  </article>;
}

export function PrivacyInfo() {
  return <article class="info-page">
    <h1>Privacy</h1>
    <h2>Account and directory</h2>
    <p>Your sign-in provider and CipherChat’s account service use your email address. Other users can find your display name and username when exact username lookup is enabled in your profile.</p>
    <h2>Messages and files</h2>
    <p>The messaging service stores encrypted messages and files, public device information, and delivery data. The service can see which accounts are in a room, event timing, ciphertext size, and connection information. Private message content and attachment keys are encrypted by the browser.</p>
    <h2>Sharing controls</h2>
    <p>Use the Trust Center to control typing signals, online status, read receipts, and generic browser alerts. Recipients can keep copies of messages and files they receive.</p>
    <A href="/security">Read about security</A>
  </article>;
}
