import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { createHttpValidationPipe } from '@app/common';
import { ApiGatewayModule } from './api-gateway.module';
import { buildCorsOptions } from './config/cors.config';

async function bootstrap() {
  const app = await NestFactory.create(ApiGatewayModule);
  const config = app.get(ConfigService);

  app.useGlobalPipes(createHttpValidationPipe());

  app.enableCors(
    buildCorsOptions(
      config.get<string>('NODE_ENV', 'development'),
      config.get<string>('CORS_ORIGINS'),
    ),
  );

  await app.listen(Number(config.get('API_GATEWAY_PORT', 3000)));
}
bootstrap();
