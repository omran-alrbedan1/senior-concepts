import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePartialIndexConcurrently1700000000004
  implements MigrationInterface
{
  name = 'CreatePartialIndexConcurrently1700000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    try {
      await queryRunner.query(`
        CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_completed_created_at
        ON orders (created_at DESC)
        WHERE status = 'completed'
      `);
    } catch (error) {
      await queryRunner.query(
        `DROP INDEX CONCURRENTLY IF EXISTS idx_orders_completed_created_at`,
      );
      throw error;
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX CONCURRENTLY IF EXISTS idx_orders_completed_created_at`,
    );
  }
}
