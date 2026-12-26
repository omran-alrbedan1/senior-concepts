import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from './entities/tenant.entity.js';
import { TenantsService } from './tenants.service.js';
import { TenantsController } from './tenants.controller.js';
import { TenantsMiddleware } from './tenants.middleware.js';
import { AuthModule } from '../auth/auth.module.js';
import { UsersModule } from '../users/users.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant]), AuthModule, UsersModule],
  controllers: [TenantsController],
  providers: [TenantsService, TenantsMiddleware],
  exports: [TenantsService],
})
export class TenancyModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantsMiddleware).forRoutes(
      { path: 'products', method: RequestMethod.ALL },
      { path: 'products/*', method: RequestMethod.ALL },
      { path: 'auth/login', method: RequestMethod.ALL },
    );
  }
}
