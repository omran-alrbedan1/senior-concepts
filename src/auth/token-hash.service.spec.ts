import { describe, it, expect } from 'vitest';
import { TokenHashService } from './token-hash.service.js';

describe('TokenHashService', () => {
  const service = new TokenHashService();

  it('generates random tokens and stable hashes', () => {
    const token = service.generateRandomToken();
    expect(token).toHaveLength(96);
    const hash1 = service.hashToken(token);
    const hash2 = service.hashToken(token);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(token);
    expect(service.hashToken('different')).not.toBe(hash1);
  });

  it('generates ids', () => {
    const a = service.generateId();
    const b = service.generateId();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
  });
});
