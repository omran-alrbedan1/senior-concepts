import { CanActivate, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Configuration } from '../../config/configuration';

@Injectable()
export class MonitoringExamplesGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService<Configuration, true>,
  ) {}

  canActivate(): boolean {
    if (!this.configService.get('monitoring', { infer: true }).examplesEnabled) {
      throw new NotFoundException();
    }
    return true;
  }
}
