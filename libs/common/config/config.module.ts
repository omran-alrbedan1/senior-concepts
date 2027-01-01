import { ConfigModule } from '@nestjs/config';
import { envValidationSchema } from './env.validation';

export const appConfigModule = ConfigModule.forRoot({
  isGlobal: true,
  cache: true,
  envFilePath: [`.env.${process.env.NODE_ENV ?? 'development'}`, '.env'],
  validationSchema: envValidationSchema,
});

export * from './env.validation';
