import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { appConfigModule } from '@app/common';
import { AuthServiceController } from './auth-service.controller';
import { AuthServiceService } from './auth-service.service';
import { AccountEntity } from './entities/account.entity';

@Module({
  imports: [
    appConfigModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('AUTH_DB_HOST', '127.0.0.1'),
        port: Number(config.get('AUTH_DB_PORT', 5437)),
        username: config.get<string>('AUTH_DB_USERNAME', 'postgres'),
        password: config.get<string>('AUTH_DB_PASSWORD', 'postgres'),
        database: config.get<string>('AUTH_DB_NAME', 'auth_db'),
        entities: [AccountEntity],
        synchronize: config.get<string>('NODE_ENV', 'development') !== 'production',
      }),
    }),
    TypeOrmModule.forFeature([AccountEntity]),
  ],
  controllers: [AuthServiceController],
  providers: [AuthServiceService],
})
export class AuthServiceModule {}
