import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateBackupHistory1700000000005 implements MigrationInterface {
  name = "CreateBackupHistory1700000000005";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE backup_history (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        filename varchar(255) NOT NULL,
        database_name varchar(128) NOT NULL,
        status varchar(16) NOT NULL,
        started_at timestamptz NOT NULL,
        completed_at timestamptz NULL,
        duration integer NULL,
        file_size bigint NULL,
        error_message text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT backup_history_pkey PRIMARY KEY (id),
        CONSTRAINT chk_backup_history_status CHECK (status IN ('PENDING','RUNNING','SUCCESS','FAILED'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_backup_history_status ON backup_history (status)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_backup_history_created_at ON backup_history (created_at DESC)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_backup_history_filename ON backup_history (filename)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE backup_history`);
  }
}
