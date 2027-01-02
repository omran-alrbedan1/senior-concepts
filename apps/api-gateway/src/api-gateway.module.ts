import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { appConfigModule, AUTH_SERVICE, USERS_SERVICE } from '@app/common';
import { ApiGatewayController } from './api-gateway.controller';
import { ApiGatewayService } from './api-gateway.service';
import { AuthGuard } from './auth/auth.guard';
import { CsrfGuard } from './auth/csrf.guard';

@Module({
  imports: [
    appConfigModule,
    ClientsModule.registerAsync([
      {
        name: AUTH_SERVICE,
        imports: [appConfigModule],
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.get<string>('AUTH_SERVICE_HOST', '127.0.0.1'),
            port: Number(config.get('AUTH_SERVICE_PORT', 3001)),
          },
        }),
      },
      {
        name: USERS_SERVICE,
        imports: [appConfigModule],
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: config.get<string>('USERS_SERVICE_HOST', '127.0.0.1'),
            port: Number(config.get('USERS_SERVICE_PORT', 3002)),
          },
        }),
      },
    ]),
  ],
  controllers: [ApiGatewayController],
  providers: [
    ApiGatewayService,
    AuthGuard,
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
  ],
})
export class ApiGatewayModule {}
