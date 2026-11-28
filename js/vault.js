// ---- Logins: versleuteld met een eigen code (sinds 1.30)
// Gebruikersnaam, wachtwoord en opmerking van een login worden op het toestel versleuteld (AES-GCM) met een sleutel
// die uit de code van de gebruiker komt (PBKDF2). Online en in de reservekopie staat enkel de versleutelde tekst;
// de code zelf gaat nooit online. Wie de code vergeet, kan de logins niet meer lezen.
// Vorm van een versleutelde waarde: "v1.<salt>.<iv>.<data>" (base64). Alle logins delen dezelfde salt, zodat de
// sleutel maar één keer berekend moet worden.

const ITER = 250000;
const REMEMBER = 'voorraad-loginsleutel';
const te = new TextEncoder();
const td = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

let code = null; // enkel in het geheugen, zolang de app open is
const keys = new Map(); // salt → CryptoKey
const opened = new Map(); // versleutelde tekst → ontsleuteld object
const listeners = new Set();
const emit = () => listeners.forEach((f) => f());

/** Volg ontgrendelen en vergrendelen (geeft een functie terug om te stoppen). */
export function onVault(f) { listeners.add(f); return () => listeners.delete(f); }

// Een onthouden sleutel (op dit toestel) meteen inladen.
const restored = (async () => {
  try {
    const saved = JSON.parse(localStorage.getItem(REMEMBER) ?? 'null');
    if (!saved) return;
    for (const [salt, raw] of Object.entries(saved)) {
      keys.set(salt, await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']));
    }
    emit();
  } catch { /* geen of ongeldige sleutel: gewoon vergrendeld */ }
})();
export const ready = () => restored;

export const unlocked = () => keys.size > 0;
export const remembered = () => { try { return !!localStorage.getItem(REMEMBER); } catch { return false; } };

const saltOf = (secret) => (typeof secret === 'string' && secret.startsWith('v1.') ? secret.split('.')[1] : null);

async function derive(c, salt, extractable) {
  const base = await crypto.subtle.importKey('raw', te.encode(c), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(salt), iterations: ITER, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
}

async function decryptWith(key, secret) {
  const [, , iv, data] = secret.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(data));
  return JSON.parse(td.decode(plain));
}

/**
 * Ontgrendelen met [c]. [secrets] = versleutelde waarden die al bestaan (om de code te controleren).
 * Geeft true als de code klopt (of als er nog geen logins zijn). [remember]: sleutel op dit toestel bewaren.
 */
export async function unlock(c, secrets, remember) {
  const salts = [...new Set(secrets.map(saltOf).filter(Boolean))];
  if (!salts.length) salts.push(b64(crypto.getRandomValues(new Uint8Array(16))));
  const found = new Map();
  for (const salt of salts) {
    const key = await derive(c, salt, true);
    const sample = secrets.find((x) => saltOf(x) === salt);
    if (sample) {
      try { await decryptWith(key, sample); } catch { return false; }
    }
    found.set(salt, key);
  }
  code = c;
  keys.clear();
  const store = {};
  for (const [salt, key] of found) {
    store[salt] = b64(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
    keys.set(salt, await crypto.subtle.importKey('raw', unb64(store[salt]), 'AES-GCM', false, ['encrypt', 'decrypt']));
  }
  try {
    if (remember) localStorage.setItem(REMEMBER, JSON.stringify(store)); else localStorage.removeItem(REMEMBER);
  } catch { /* geen opslag: enkel zolang de app open is */ }
  emit();
  return true;
}

/** Vergrendelen: sleutel en ontsleutelde waarden vergeten (ook op dit toestel). */
export function lock() {
  code = null;
  keys.clear();
  opened.clear();
  try { localStorage.removeItem(REMEMBER); } catch { /* niets te wissen */ }
  emit();
}

/** Ontsleutelen; null als het niet lukt (vergrendeld, andere code of beschadigd). */
export async function open(secret) {
  if (!secret) return { user: '', password: '', note: '' };
  if (opened.has(secret)) return opened.get(secret);
  const salt = saltOf(secret);
  let key = salt && keys.get(salt);
  // Login van een ander toestel met een andere salt (zelfde code): sleutel erbij berekenen.
  if (!key && salt && code) {
    key = await derive(code, salt, false);
    keys.set(salt, key);
  }
  if (!key) return null;
  try {
    const x = await decryptWith(key, secret);
    opened.set(secret, x);
    return x;
  } catch { return null; }
}

/** Versleutelen; gebruikt de salt van de bestaande logins. */
export async function seal(obj) {
  const [salt, key] = keys.entries().next().value ?? [];
  if (!key) throw new Error('vergrendeld');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj))));
  const secret = `v1.${salt}.${b64(iv)}.${b64(data)}`;
  opened.set(secret, obj);
  return secret;
}
