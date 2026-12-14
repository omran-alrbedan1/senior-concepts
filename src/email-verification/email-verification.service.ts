import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { EmailVerificationToken } from './entities/email-verification-token.entity.js';

@Injectable()
export class EmailVerificationService {
  constructor(
    @InjectRepository(EmailVerificationToken)
    private readonly tokenRepository: Repository<EmailVerificationToken>,
    private readonly dataSource: DataSource,
  ) {}

  getDataSource(): DataSource {
    return this.dataSource;
  }

  private repo(manager?: EntityManager): Repository<EmailVerificationToken> {
    return manager ? manager.getRepository(EmailVerificationToken) : this.tokenRepository;
  }

  async create(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    manager?: EntityManager,
  ): Promise<EmailVerificationToken> {
    const entity = this.repo(manager).create({ userId, tokenHash, expiresAt, usedAt: null });
    return this.repo(manager).save(entity);
  }

  async consumeValidToken(tokenHash: string, manager: EntityManager): Promise<EmailVerificationToken | null> {
    const repo = manager.getRepository(EmailVerificationToken);
    const token = await repo.findOne({
      where: { tokenHash, usedAt: IsNull(), expiresAt: MoreThan(new Date()) },
    });
    if (!token) {
      return null;
    }
    const result = await repo.update({ id: token.id, usedAt: IsNull() }, { usedAt: new Date() });
    if ((result.affected ?? 0) !== 1) {
      return null;
    }
    return token;
  }

  async invalidateActiveTokensForUser(userId: string, manager?: EntityManager): Promise<void> {
    await this.repo(manager).update(
      { userId, usedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      { usedAt: new Date() },
    );
  }
}
