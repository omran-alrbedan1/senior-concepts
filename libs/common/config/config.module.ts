import { ConfigModule } from '@nestjs/config';
import { envValidationSchema } from './env.validation';

export const appConfigModule = ConfigModule.forRoot({
  isGlobal: true,
  cache: true,
  validationSchema: envValidationSchema,
});

export * from './env.validation';
