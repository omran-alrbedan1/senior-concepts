import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateProductionIndexes1700000000002 implements MigrationInterface {
  name = 'CreateProductionIndexes1700000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_orders_user_created
      ON orders (user_id, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_orders_user_status_created
      ON orders (user_id, status, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_orders_created_at
      ON orders (created_at)
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_reference_code
      ON orders (reference_code)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_orders_reference_code`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_orders_created_at`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_orders_user_status_created`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_orders_user_created`);
  }
}
