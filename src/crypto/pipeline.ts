/**
 * Derives a cryptographic key from a password and salt using PBKDF2.
 * @param password The user password.
 * @param salt The cryptographic salt.
 * @returns The derived CryptoKey for AES-256-GCM.
 * @note In production, Argon2id should be used (requires WASM in Workers), but PBKDF2 is native to Web Crypto API.
 */
export async function deriveKeyFromPassword(
  password: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  )
  
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

/**
 * Generates a random Data Encryption Key (DEK).
 * @returns A new random AES-256-GCM CryptoKey.
 */
export async function generateDEK(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

/**
 * Encrypts a Data Encryption Key (DEK) using a Master Key.
 * @param dek The DEK to encrypt.
 * @param masterKey The master key.
 * @returns Base64 encoded encrypted DEK.
 */
export async function encryptDEK(
  dek: CryptoKey,
  masterKey: CryptoKey
): Promise<string> {
  const rawDek = await crypto.subtle.exportKey('raw', dek)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    masterKey,
    rawDek
  )
  
  const combined = new Uint8Array(iv.length + encrypted.byteLength)
  combined.set(iv)
  combined.set(new Uint8Array(encrypted), iv.length)
  
  return btoa(String.fromCharCode(...combined))
}

/**
 * Decrypts a Data Encryption Key (DEK) using a Master Key.
 * @param encryptedDek Base64 encoded encrypted DEK.
 * @param masterKey The master key.
 * @returns The decrypted DEK as a CryptoKey.
 */
export async function decryptDEK(
  encryptedDek: string,
  masterKey: CryptoKey
): Promise<CryptoKey> {
  const combined = new Uint8Array(
    atob(encryptedDek).split('').map(c => c.charCodeAt(0))
  )
  
  const iv = combined.slice(0, 12)
  const encrypted = combined.slice(12)
  
  const rawDek = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    masterKey,
    encrypted
  )
  
  return crypto.subtle.importKey(
    'raw',
    rawDek,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  )
}

/**
 * Encrypts a chunk of data.
 * @param chunk The data chunk.
 * @param dek The DEK.
 * @returns Encrypted bytes and the IV used.
 */
export async function encryptChunk(
  chunk: Uint8Array,
  dek: CryptoKey
): Promise<{ encrypted: Uint8Array; iv: Uint8Array }> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    dek,
    chunk
  )
  return { encrypted: new Uint8Array(encryptedBuffer), iv }
}

/**
 * Decrypts an encrypted data chunk.
 * @param encrypted The encrypted chunk.
 * @param iv The initialization vector.
 * @param dek The DEK.
 * @returns The decrypted plain text.
 */
export async function decryptChunk(
  encrypted: Uint8Array,
  iv: Uint8Array,
  dek: CryptoKey
): Promise<Uint8Array> {
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    dek,
    encrypted
  )
  return new Uint8Array(decryptedBuffer)
}

/**
 * Generates an obfuscated filename.
 * @param originalName The original filename.
 * @returns A randomly generated 16-hex character filename ending in .bin.
 */
export function obfuscateFilename(originalName: string): string {
  const randomBytes = crypto.getRandomValues(new Uint8Array(8))
  const hex = Array.from(randomBytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  return `${hex}.bin`
}
