import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { appConfigModule } from '@app/common';
import { AuthServiceModule } from './auth-service.module';

async function bootstrap() {
  await appConfigModule;
  const config = new ConfigService();

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AuthServiceModule, {
    transport: Transport.TCP,
    options: {
      host: config.get<string>('AUTH_SERVICE_HOST', '127.0.0.1'),
      port: Number(config.get('AUTH_SERVICE_PORT', 3001)),
    },
  });

  await app.listen();
}

bootstrap();
