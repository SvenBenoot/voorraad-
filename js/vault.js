// ---- Logins: versleuteld met een eigen code (sinds 1.30)
// Gebruikersnaam, wachtwoord en opmerking van een login worden op het toestel versleuteld (AES-GCM) met een sleutel
// die uit de code van de gebruiker komt (PBKDF2). Online en in de reservekopie staat enkel de versleutelde tekst;
// de code zelf gaat nooit online. Wie de code vergeet, kan de logins niet meer lezen.
// Vorm van een versleutelde waarde: "v1.<salt>.<iv>.<data>" (base64). Alle logins delen dezelfde salt, zodat de
// sleutel maar één keer berekend moet worden.
// De sleutel staat enkel in het geheugen: wie de app verlaat, vergrendelt de logins (na een minuut, zodat je een
// gekopieerd wachtwoord nog in een andere app kunt plakken). Sinds 1.31; daarvoor kon je de sleutel onthouden.

const ITER = 250000;
const AWAY_MS = 60 * 1000;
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

// Een sleutel die 1.30 op het toestel bewaarde ("onthouden"): weg ermee.
try { localStorage.removeItem('voorraad-loginsleutel'); } catch { /* niets te wissen */ }

// App verlaten (ander venster, beginscherm, scherm uit): na AWAY_MS vergrendelen. De timer kan stilvallen zolang de
// app op de achtergrond staat, daarom ook bij terugkomen de tijd nakijken.
let awaySince = 0;
let awayTimer = null;
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      awaySince = Date.now();
      clearTimeout(awayTimer);
      if (keys.size) awayTimer = setTimeout(() => lock(), AWAY_MS);
    } else {
      clearTimeout(awayTimer);
      if (awaySince && Date.now() - awaySince >= AWAY_MS && keys.size) lock();
      awaySince = 0;
    }
  });
}

export const ready = () => Promise.resolve();
export const unlocked = () => keys.size > 0;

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
 * Geeft true als de code klopt (of als er nog geen logins zijn).
 */
export async function unlock(c, secrets) {
  const salts = [...new Set(secrets.map(saltOf).filter(Boolean))];
  if (!salts.length) salts.push(b64(crypto.getRandomValues(new Uint8Array(16))));
  const found = new Map();
  for (const salt of salts) {
    const key = await derive(c, salt, false);
    const sample = secrets.find((x) => saltOf(x) === salt);
    if (sample) {
      try { await decryptWith(key, sample); } catch { return false; }
    }
    found.set(salt, key);
  }
  code = c;
  keys.clear();
  for (const [salt, key] of found) keys.set(salt, key);
  emit();
  return true;
}

/** Vergrendelen: code, sleutel en ontsleutelde waarden vergeten. */
export function lock() {
  clearTimeout(awayTimer);
  code = null;
  keys.clear();
  opened.clear();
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
