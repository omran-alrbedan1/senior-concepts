import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';

const HIBP_RANGE_URL = 'https://api.pwnedpasswords.com/range';
const REQUEST_TIMEOUT_MS = 3000;

@Injectable()
export class PasswordBreachService {
  private readonly logger = new Logger(PasswordBreachService.name);
  private readonly enabled: boolean;

  constructor(configService: ConfigService) {
    this.enabled = configService.getOrThrow<boolean>('auth.passwordBreachCheckEnabled');
  }

  async isBreached(password: string): Promise<boolean> {
    if (!this.enabled) {
      return false;
    }

    try {
      const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
      const prefix = sha1.slice(0, 5);
      const suffix = sha1.slice(5);

      const response = await fetch(`${HIBP_RANGE_URL}/${prefix}`, {
        headers: { 'Add-Padding': 'true' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        this.logger.warn(`HIBP request failed with status ${response.status}; allowing password`);
        return false;
      }

      const body = await response.text();
      return body
        .split('\n')
        .some((line) => line.split(':')[0]?.trim() === suffix);
    } catch (error) {
      this.logger.warn(
        `HIBP breach check failed; allowing password: ${(error as Error).message}`,
      );
      return false;
    }
  }
}
