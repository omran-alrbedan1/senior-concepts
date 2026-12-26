import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { OrderStatus } from './entities/order-status.enum';
import { UsersService } from '../users/users.service';
import { FindOrdersDto } from './dto/find-orders.dto';

describe('OrdersService', () => {
  let service: OrdersService;
  let queryBuilder: Record<string, jest.Mock>;
  let repository: Record<string, jest.Mock>;
  let usersService: { assertExists: jest.Mock };

  beforeEach(async () => {
    queryBuilder = {
      select: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      getRawMany: jest.fn().mockResolvedValue([]),
    };

    repository = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      create: jest.fn((dto) => ({ ...dto })),
      save: jest.fn(async (order) => ({ id: 'generated-uuid', ...order })),
      findOne: jest.fn().mockResolvedValue(null),
    };

    usersService = { assertExists: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: repository },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    service = module.get(OrdersService);
  });

  const dto = (overrides: Partial<FindOrdersDto> = {}): FindOrdersDto =>
    Object.assign(new FindOrdersDto(), overrides);

  it('creates an order after verifying the user exists', async () => {
    const result = await service.create({
      userId: 'user-1',
      status: OrderStatus.COMPLETED,
      total: 99.9,
    });

    expect(usersService.assertExists).toHaveBeenCalledWith('user-1');
    expect(result.id).toBe('generated-uuid');
    expect(result.referenceCode).toMatch(/^ORD-/);
    expect(result.total).toBe(99.9);
  });

  it('uses the provided reference code and maps unique violations to ConflictException', async () => {
    repository.save.mockRejectedValueOnce({ code: '23505' });

    await expect(
      service.create({
        userId: 'user-1',
        status: OrderStatus.PENDING,
        total: 10,
        referenceCode: 'ORD-CUSTOM-1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects creation when the user does not exist', async () => {
    usersService.assertExists.mockRejectedValueOnce(new NotFoundException());

    await expect(
      service.create({
        userId: 'missing',
        status: OrderStatus.PENDING,
        total: 10,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('applies filters, whitelisted sorting and limit + 1 pagination', async () => {
    const orders = Array.from({ length: 4 }, (_, index) => ({ id: `${index}` }));
    queryBuilder.getMany.mockResolvedValueOnce(orders);

    const result = await service.findAll(
      dto({
        limit: 3,
        offset: 5,
        userId: 'user-1',
        status: OrderStatus.COMPLETED,
        from: '2026-01-01T00:00:00.000Z',
        to: '2026-02-01T00:00:00.000Z',
        sortBy: 'total',
        sortOrder: 'ASC',
      }),
    );

    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      'o.userId = :userId',
      expect.objectContaining({ userId: 'user-1' }),
    );
    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      'o.status = :status',
      expect.objectContaining({ status: OrderStatus.COMPLETED }),
    );
    expect(queryBuilder.orderBy).toHaveBeenCalledWith('o.total', 'ASC');
    expect(queryBuilder.limit).toHaveBeenCalledWith(4);
    expect(queryBuilder.offset).toHaveBeenCalledWith(5);
    expect(result.data).toHaveLength(3);
    expect(result.pagination).toEqual({ limit: 3, offset: 5, hasMore: true });
  });

  it('returns hasMore=false when fewer rows than limit are found', async () => {
    queryBuilder.getMany.mockResolvedValueOnce([{ id: '1' }]);

    const result = await service.findAll(dto({ limit: 10 }));

    expect(result.pagination.hasMore).toBe(false);
    expect(result.data).toHaveLength(1);
  });

  it('forces the userId predicate and completed status for user endpoints', async () => {
    await service.findByUser('user-1', dto(), OrderStatus.COMPLETED);

    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      'o.userId = :userId',
      expect.objectContaining({ userId: 'user-1' }),
    );
    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      'o.status = :status',
      expect.objectContaining({ status: OrderStatus.COMPLETED }),
    );
  });

  it('throws NotFoundException for an unknown order id', async () => {
    await expect(service.findOne('missing-id')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('aggregates analytics by status without selecting full rows', async () => {
    queryBuilder.getRawMany.mockResolvedValueOnce([
      { status: 'completed', count: '2', revenue: '200.00', averageTotal: '100' },
      { status: 'pending', count: '1', revenue: '50.00', averageTotal: '50' },
    ]);

    const result = await service.getAnalytics({});

    expect(queryBuilder.select).toHaveBeenCalledWith('o.status', 'status');
    expect(result.totals).toEqual({
      orders: 3,
      revenue: 250,
      averageTotal: 83.33,
    });
    expect(result.byStatus).toHaveLength(2);
  });
});
