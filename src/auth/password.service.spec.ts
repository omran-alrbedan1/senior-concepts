import { describe, it, expect } from 'vitest';
import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const config = { getOrThrow: (key: string) => (key === 'auth.bcryptSaltRounds' ? 10 : undefined) };
  const service = new PasswordService(config as never);

  it('hashes and verifies a password', async () => {
    const hash = await service.hash('Str0ngP@ss!');
    expect(hash).not.toBe('Str0ngP@ss!');
    expect(hash.startsWith('$2')).toBe(true);
    await expect(service.compare('Str0ngP@ss!', hash)).resolves.toBe(true);
    await expect(service.compare('wrong', hash)).resolves.toBe(false);
  });
});
