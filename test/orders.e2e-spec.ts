import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AppDataSource } from '../src/database/data-source';
import { Order } from '../src/orders/entities/order.entity';
import { User } from '../src/users/entities/user.entity';
import { OrderStatus } from '../src/orders/entities/order-status.enum';

describe('Orders API + PostgreSQL migrations/indexes (integration)', () => {
  let app: INestApplication;
  let userA: User;
  let userB: User;
  let createdOrderIds: string[] = [];

  beforeAll(async () => {
    await AppDataSource.initialize();
    await AppDataSource.runMigrations();

    await AppDataSource.query('TRUNCATE TABLE orders, users');

    const usersRepository = AppDataSource.getRepository(User);
    [userA, userB] = await usersRepository.save([
      usersRepository.create({
        email: 'alice@integration.test',
        name: 'Alice',
      }),
      usersRepository.create({
        email: 'bob@integration.test',
        name: 'Bob',
      }),
    ]);

    const ordersRepository = AppDataSource.getRepository(Order);
    const baseDate = new Date('2026-06-01T00:00:00.000Z');
    const rows: Order[] = [];
    for (let i = 0; i < 30; i += 1) {
      rows.push(
        ordersRepository.create({
          userId: i % 2 === 0 ? userA.id : userB.id,
          referenceCode: `ORD-INT-${String(i + 1).padStart(6, '0')}`,
          status: i % 3 === 0 ? OrderStatus.COMPLETED : OrderStatus.PENDING,
          total: 10 + i,
          createdAt: new Date(baseDate.getTime() + i * 60_000),
          updatedAt: new Date(baseDate.getTime() + i * 60_000),
        }),
      );
    }
    const saved = await ordersRepository.save(rows);
    createdOrderIds = saved.map((order) => order.id);
    await AppDataSource.query('ANALYZE users, orders');
    await AppDataSource.destroy();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  });

  it('creates an order and retrieves it by id', async () => {
    const createResponse = await request(app.getHttpServer())
      .post('/orders')
      .send({
        userId: userA.id,
        status: OrderStatus.PROCESSING,
        total: 249.99,
        referenceCode: 'ORD-INT-CREATED',
      })
      .expect(201);

    expect(createResponse.body.id).toBeDefined();
    expect(createResponse.body.total).toBe(249.99);

    const getResponse = await request(app.getHttpServer())
      .get(`/orders/${createResponse.body.id}`)
      .expect(200);
    expect(getResponse.body.referenceCode).toBe('ORD-INT-CREATED');
  });

  it('validates input and enforces database constraints', async () => {
    await request(app.getHttpServer())
      .post('/orders')
      .send({ userId: userA.id, status: 'unknown', total: 10 })
      .expect(400);

    await request(app.getHttpServer())
      .post('/orders')
      .send({ userId: userA.id, status: OrderStatus.PENDING, total: -1 })
      .expect(400);

    await request(app.getHttpServer())
      .post('/orders')
      .send({
        userId: '00000000-0000-4000-8000-000000000000',
        status: OrderStatus.PENDING,
        total: 10,
      })
      .expect(404);

    await request(app.getHttpServer())
      .post('/orders')
      .send({
        userId: userA.id,
        status: OrderStatus.PENDING,
        total: 10,
        referenceCode: 'ORD-INT-000001',
      })
      .expect(409);

    await AppDataSource.initialize();
    await expect(
      AppDataSource.query(
        `INSERT INTO orders (id, user_id, reference_code, status, total)
         VALUES (gen_random_uuid(), $1, 'ORD-INT-BAD-TOTAL', 'pending', -5)`,
        [userA.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await AppDataSource.destroy();
  });

  it('supports pagination, sorting and filtering', async () => {
    const page = await request(app.getHttpServer())
      .get('/orders')
      .query({ limit: 5, offset: 2, sortBy: 'total', sortOrder: 'ASC' })
      .expect(200);

    expect(page.body.data).toHaveLength(5);
    expect(page.body.pagination).toEqual({
      limit: 5,
      offset: 2,
      hasMore: true,
    });
    expect(page.body.data.map((order: Order) => order.total)).toEqual([
      12, 13, 14, 15, 16,
    ]);

    const filtered = await request(app.getHttpServer())
      .get('/orders')
      .query({ status: OrderStatus.COMPLETED, from: '2026-06-01T00:10:00.000Z' })
      .expect(200);
    expect(
      filtered.body.data.every(
        (order: Order) => order.status === OrderStatus.COMPLETED,
      ),
    ).toBe(true);
    expect(filtered.body.data.length).toBeGreaterThan(0);
  });

  it('returns user orders and completed user orders sorted by created_at DESC', async () => {
    const byUser = await request(app.getHttpServer())
      .get(`/orders/user/${userA.id}`)
      .query({ limit: 5 })
      .expect(200);

    expect(byUser.body.data).toHaveLength(5);
    expect(
      byUser.body.data.every((order: Order) => order.userId === userA.id),
    ).toBe(true);
    const dates = byUser.body.data.map((order: Order) =>
      new Date(order.createdAt).getTime(),
    );
    expect([...dates].sort((a, b) => b - a)).toEqual(dates);

    const completed = await request(app.getHttpServer())
      .get(`/orders/user/${userA.id}/completed`)
      .query({ limit: 20 })
      .expect(200);
    expect(
      completed.body.data.every(
        (order: Order) =>
          order.userId === userA.id && order.status === OrderStatus.COMPLETED,
      ),
    ).toBe(true);
  });

  it('returns analytics grouped by status', async () => {
    const response = await request(app.getHttpServer())
      .get('/orders/analytics')
      .query({ userId: userA.id })
      .expect(200);

    expect(response.body.byStatus.length).toBeGreaterThan(0);
    expect(response.body.totals.orders).toBeGreaterThanOrEqual(15);
    expect(
      response.body.byStatus.reduce(
        (sum: number, row: { count: number }) => sum + row.count,
        0,
      ),
    ).toBe(response.body.totals.orders);
    expect(response.body.totals.revenue).toBeGreaterThan(0);
  });

  it('runs migrations and creates all expected named indexes', async () => {
    await AppDataSource.initialize();
    const migrations = await AppDataSource.query(
      'SELECT name FROM migrations ORDER BY timestamp',
    );
    expect(migrations.map((row: { name: string }) => row.name)).toEqual([
      'CreateSchema1700000000001',
      'CreateProductionIndexes1700000000002',
      'CreateExperimentalIndexes1700000000003',
      'CreatePartialIndexConcurrently1700000000004',
    ]);

    const indexes = await AppDataSource.query<Array<{ indexname: string }>>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'orders'",
    );
    const names = indexes.map((row) => row.indexname);
    expect(names).toEqual(
      expect.arrayContaining([
        'orders_pkey',
        'idx_orders_user_created',
        'idx_orders_user_status_created',
        'idx_orders_created_at',
        'idx_orders_reference_code',
        'idx_orders_completed_created_at',
      ]),
    );

    const experimentalIndexes = await AppDataSource.query<
      Array<{ indexname: string }>
    >(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename LIKE 'exp_%'",
    );
    expect(experimentalIndexes.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'idx_exp_order_events_occurred_at_brin',
        'idx_exp_order_events_payload_gin',
        'idx_exp_order_events_lower_type_expr',
        'idx_exp_order_events_created_date_expr',
        'idx_exp_order_notes_search_gin',
      ]),
    );

    await expect(
      AppDataSource.query(
        `INSERT INTO orders (id, user_id, reference_code, status, total)
         VALUES (gen_random_uuid(), $1, 'ORD-INT-000001', 'pending', 10)`,
        [userA.id],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    await AppDataSource.destroy();
  });

  it('demonstrates CREATE INDEX CONCURRENTLY cannot run inside a transaction block', async () => {
    await AppDataSource.initialize();
    const queryRunner = AppDataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      await expect(
        queryRunner.query(
          `CREATE INDEX CONCURRENTLY idx_orders_tx_test ON orders (status)`,
        ),
      ).rejects.toMatchObject({ code: '25001' });
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
      await AppDataSource.destroy();
    }
  });

  it('exposes live EXPLAIN (ANALYZE, BUFFERS) results through the API', async () => {
    const response = await request(app.getHttpServer())
      .get('/orders/explain/user_orders')
      .query({ userId: userA.id })
      .expect(200);

    expect(response.body.summary.executionTimeMs).toBeGreaterThan(0);
    expect(response.body.summary.scanTypes).toContain('Limit');

    await request(app.getHttpServer())
      .get('/orders/explain/does_not_exist')
      .expect(400);
  });

  it('returns 404 for an unknown order', async () => {
    await request(app.getHttpServer())
      .get('/orders/00000000-0000-4000-8000-000000000000')
      .expect(404);
    expect(createdOrderIds.length).toBeGreaterThan(0);
  });
});
