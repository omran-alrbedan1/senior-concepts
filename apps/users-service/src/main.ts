import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { createRpcValidationPipe } from '@app/common';
import { UsersServiceModule } from './users-service.module';

async function bootstrap() {
  const config = new ConfigService();
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(UsersServiceModule, {
    transport: Transport.TCP,
    options: {
      host: config.get<string>('USERS_SERVICE_HOST', '127.0.0.1'),
      port: Number(config.get('USERS_SERVICE_PORT', 3002)),
    },
  });

  app.useGlobalPipes(createRpcValidationPipe());
  await app.listen();
}

bootstrap();
