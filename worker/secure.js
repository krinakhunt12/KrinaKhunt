// Encryption for the few sensitive values that are stored (AES-GCM, with a key from the DATA_KEY secret).
const bytes = text => new TextEncoder().encode(text);
const toBase64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

const key = async secret => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', bytes(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function encrypt(secret, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), bytes(JSON.stringify(value)));
  return `v1.${toBase64(iv)}.${toBase64(sealed)}`;
}

/** null when it cannot be read: a different key, or changed since it was written. */
export async function decrypt(secret, text) {
  try {
    const [version, iv, sealed] = text.split('.');
    if (version !== 'v1') return null;
    const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, await key(secret), fromBase64(sealed));
    return JSON.parse(new TextDecoder().decode(open));
  } catch {
    return null;
  }
}
