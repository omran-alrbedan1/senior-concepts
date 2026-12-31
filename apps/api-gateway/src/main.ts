import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { appConfigModule } from '@app/common';
import { ApiGatewayModule } from './api-gateway.module';

async function bootstrap() {
  const app = await NestFactory.create(ApiGatewayModule);
  const config = app.get(ConfigService);
  await app.listen(Number(config.get('API_GATEWAY_PORT', 3000)));
}
bootstrap();
