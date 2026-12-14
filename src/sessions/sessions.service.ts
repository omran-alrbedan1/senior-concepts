import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { RefreshSession } from './entities/refresh-session.entity.js';

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  sessionId?: string;
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(RefreshSession)
    private readonly sessionsRepository: Repository<RefreshSession>,
    private readonly dataSource: DataSource,
  ) {}

  getDataSource(): DataSource {
    return this.dataSource;
  }

  private repo(manager?: EntityManager): Repository<RefreshSession> {
    return manager ? manager.getRepository(RefreshSession) : this.sessionsRepository;
  }

  async create(input: CreateSessionInput, manager?: EntityManager): Promise<RefreshSession> {
    const entity = this.repo(manager).create({
      ...(input.sessionId ? { id: input.sessionId } : {}),
      userId: input.userId,
      tokenHash: input.tokenHash,
      familyId: input.familyId,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedBySessionId: null,
    });
    return this.repo(manager).save(entity);
  }

  async findById(id: string): Promise<RefreshSession | null> {
    return this.sessionsRepository.findOne({ where: { id } });
  }

  async findActiveById(id: string): Promise<RefreshSession | null> {
    return this.sessionsRepository.findOne({
      where: { id, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
    });
  }

  async revokeById(id: string, manager?: EntityManager): Promise<boolean> {
    const result = await this.repo(manager).update({ id, revokedAt: IsNull() }, { revokedAt: new Date() });
    return (result.affected ?? 0) === 1;
  }

  async consumeForRotation(sessionId: string, tokenHash: string, manager: EntityManager): Promise<boolean> {
    const result = await manager.getRepository(RefreshSession).update(
      {
        id: sessionId,
        tokenHash,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
      { revokedAt: new Date() },
    );
    return (result.affected ?? 0) === 1;
  }

  async markReplaced(sessionId: string, replacedBySessionId: string, manager?: EntityManager): Promise<void> {
    await this.repo(manager).update({ id: sessionId }, { replacedBySessionId });
  }

  async revokeFamily(familyId: string, manager?: EntityManager): Promise<number> {
    const result = await this.repo(manager).update({ familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
    return result.affected ?? 0;
  }

  async revokeAllForUser(userId: string, manager?: EntityManager): Promise<number> {
    const result = await this.repo(manager).update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
    return result.affected ?? 0;
  }
}
