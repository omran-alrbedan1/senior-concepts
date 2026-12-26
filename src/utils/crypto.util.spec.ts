import { describe, it, expect } from 'vitest';
import { decrypt, encrypt } from './crypto.util.js';

describe('crypto.util', () => {
  it('encrypts and decrypts roundtrip', () => {
    const plain = 'postgresql://user:secret@host:5432/db';
    const payload = encrypt(plain);
    expect(payload).not.toContain(plain);
    expect(decrypt(payload)).toBe(plain);
  });

  it('produces different ciphertext each time (random IV)', () => {
    expect(encrypt('same')).not.toBe(encrypt('same'));
  });

  it('fails to decrypt tampered payload', () => {
    const payload = encrypt('secret');
    const tampered = `${payload.slice(0, -2)}ff`;
    expect(() => decrypt(tampered)).toThrow();
  });
});
