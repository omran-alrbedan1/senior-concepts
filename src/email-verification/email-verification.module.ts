import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmailVerificationToken } from './entities/email-verification-token.entity.js';
import { EmailVerificationService } from './email-verification.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([EmailVerificationToken])],
  providers: [EmailVerificationService],
  exports: [EmailVerificationService, TypeOrmModule],
})
export class EmailVerificationModule {}
