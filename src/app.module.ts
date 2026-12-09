import { ExecutionContext, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { minutes, seconds, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { validationSchema } from './config/validation.schema.js';
import configuration from './config/configuration.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        `.env.${process.env.NODE_ENV || 'development'}.local`,
        `.env.${process.env.NODE_ENV || 'development'}`,
        '.env',
      ],
      load: [...configuration],
      validationSchema,
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const rateLimitConfig = configService.get('rateLimit');
        const redisConfig = configService.get('redis');

        return {
          throttlers: [
            {
              name: 'short',
              ttl: seconds(rateLimitConfig.short.ttl),
              limit: rateLimitConfig.short.limit,
              blockDuration: minutes(rateLimitConfig.short.blockDuration / 60),
            },
            {
              name: 'medium',
              ttl: seconds(rateLimitConfig.medium.ttl),
              limit: rateLimitConfig.medium.limit,
            },
            {
              name: 'long',
              ttl: seconds(rateLimitConfig.long.ttl),
              limit: rateLimitConfig.long.limit,
            },
          ],
          errorMessage: rateLimitConfig.errorMessage,
          storage: new ThrottlerStorageRedisService({
            host: redisConfig.host,
            port: redisConfig.port,
            password: redisConfig.password,
            db: redisConfig.db,
          }),
          getTracker: (req: Record<string, any>, _context: ExecutionContext) => {
            //Track requests by tenantId rather than IP address (You can also customize trackers per endpoints and/or throttlers)
            console.log(req.headers['x-tenant-id']);
            return req.headers['x-tenant-id'];
          },
          //Overidden default implementation, to block access to all endpoints
          generateKey: (
            _context: ExecutionContext,
            trackerString: string,
            _throttlerName: string,
          ) => {
            //TODO: Needs hashing, for security purposes
            return trackerString;
          },
        };
      },
    }),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
