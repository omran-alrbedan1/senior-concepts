import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateExperimentalIndexes1700000000003
  implements MigrationInterface
{
  name = 'CreateExperimentalIndexes1700000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE exp_order_events (
        id bigserial NOT NULL,
        occurred_at timestamptz NOT NULL,
        user_id uuid NOT NULL,
        event_type varchar(30) NOT NULL,
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        CONSTRAINT exp_order_events_pkey PRIMARY KEY (id)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_exp_order_events_occurred_at_brin
      ON exp_order_events USING BRIN (occurred_at) WITH (pages_per_range = 32)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_exp_order_events_payload_gin
      ON exp_order_events USING GIN (payload)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_exp_order_events_lower_type_expr
      ON exp_order_events (lower(event_type))
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_exp_order_events_created_date_expr
      ON exp_order_events (((occurred_at AT TIME ZONE 'UTC')::date))
    `);

    await queryRunner.query(`
      CREATE TABLE exp_order_notes (
        id bigserial NOT NULL,
        order_id uuid NOT NULL,
        body text NOT NULL,
        search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english', body)) STORED,
        CONSTRAINT exp_order_notes_pkey PRIMARY KEY (id)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_exp_order_notes_search_gin
      ON exp_order_notes USING GIN (search_vector)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS exp_order_notes`);
    await queryRunner.query(`DROP TABLE IF EXISTS exp_order_events`);
  }
}
