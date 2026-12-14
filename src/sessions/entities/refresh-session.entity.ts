import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { User } from '../../users/entities/user.entity.js';

@Entity('refresh_sessions')
@Index('idx_refresh_sessions_user_family', ['userId', 'familyId'])
export class RefreshSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_refresh_sessions_user_id')
  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Index('idx_refresh_sessions_token_hash')
  @Column({ type: 'varchar', length: 128, name: 'token_hash' })
  tokenHash: string;

  @Index('idx_refresh_sessions_family_id')
  @Column({ type: 'uuid', name: 'family_id' })
  familyId: string;

  @Index('idx_refresh_sessions_expires_at')
  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', name: 'revoked_at', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'uuid', name: 'replaced_by_session_id', nullable: true })
  replacedBySessionId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
