import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { appConfigModule } from '@app/common';
import { UserEntity } from './entities/user.entity';
import { UsersServiceController } from './users-service.controller';
import { UsersServiceService } from './users-service.service';

@Module({
  imports: [
    appConfigModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('USERS_DB_HOST', '127.0.0.1'),
        port: Number(config.get('USERS_DB_PORT', 5437)),
        username: config.get<string>('USERS_DB_USERNAME', 'postgres'),
        password: config.get<string>('USERS_DB_PASSWORD', 'postgres'),
        database: config.get<string>('USERS_DB_NAME', 'users_db'),
        entities: [UserEntity],
        synchronize: config.get<string>('NODE_ENV', 'development') !== 'production',
      }),
    }),
    TypeOrmModule.forFeature([UserEntity]),
  ],
  controllers: [UsersServiceController],
  providers: [UsersServiceService],
})
export class UsersServiceModule {}
