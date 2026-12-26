import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { SelectQueryBuilder, Repository } from 'typeorm';
import { OrderStatus } from './entities/order-status.enum';
import { Order } from './entities/order.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { FindOrdersDto, OrderAnalyticsDto, OrderSortBy } from './dto/find-orders.dto';
import { UsersService } from '../users/users.service';

const ORDER_COLUMNS = [
  'o.id',
  'o.userId',
  'o.referenceCode',
  'o.status',
  'o.total',
  'o.createdAt',
  'o.updatedAt',
];

const SORT_COLUMN_MAP: Record<OrderSortBy, string> = {
  createdAt: 'o.createdAt',
  total: 'o.total',
  status: 'o.status',
};

export interface PaginatedOrders {
  data: Order[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
  };
}

export interface AnalyticsResult {
  filters: OrderAnalyticsDto;
  totals: {
    orders: number;
    revenue: number;
    averageTotal: number;
  };
  byStatus: Array<{
    status: string;
    count: number;
    revenue: number;
    averageTotal: number;
  }>;
}

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly ordersRepository: Repository<Order>,
    private readonly usersService: UsersService,
  ) {}

  async create(dto: CreateOrderDto): Promise<Order> {
    await this.usersService.assertExists(dto.userId);

    const referenceCode =
      dto.referenceCode ?? `ORD-${Date.now()}-${randomUUID().slice(0, 8)}`;

    try {
      const order = this.ordersRepository.create({
        userId: dto.userId,
        status: dto.status,
        total: dto.total,
        referenceCode,
      });
      return await this.ordersRepository.save(order);
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new ConflictException(
          `Order with reference code ${referenceCode} already exists`,
        );
      }
      throw error;
    }
  }

  async findAll(dto: FindOrdersDto): Promise<PaginatedOrders> {
    const query = this.ordersRepository
      .createQueryBuilder('o')
      .select(ORDER_COLUMNS)
      .orderBy(SORT_COLUMN_MAP[dto.sortBy], dto.sortOrder)
      .addOrderBy('o.id', 'ASC')
      .limit(dto.limit + 1)
      .offset(dto.offset);

    this.applyFilters(query, dto);

    const rows = await query.getMany();
    return this.paginate(rows, dto.limit, dto.offset);
  }

  async findOne(id: string): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id },
      select: ORDER_COLUMNS.map((column) => column.slice(2) as keyof Order),
    });

    if (!order) {
      throw new NotFoundException(`Order ${id} not found`);
    }
    return order;
  }

  async findByUser(
    userId: string,
    dto: FindOrdersDto,
    status?: OrderStatus,
  ): Promise<PaginatedOrders> {
    const query = this.ordersRepository
      .createQueryBuilder('o')
      .select(ORDER_COLUMNS)
      .andWhere('o.userId = :userId', { userId })
      .orderBy(SORT_COLUMN_MAP[dto.sortBy], dto.sortOrder)
      .addOrderBy('o.id', 'ASC')
      .limit(dto.limit + 1)
      .offset(dto.offset);

    this.applyFilters(query, { ...dto, userId, status });

    const rows = await query.getMany();
    return this.paginate(rows, dto.limit, dto.offset);
  }

  async findCompletedByUser(
    userId: string,
    dto: FindOrdersDto,
  ): Promise<PaginatedOrders> {
    return this.findByUser(userId, dto, OrderStatus.COMPLETED);
  }

  async getAnalytics(dto: OrderAnalyticsDto): Promise<AnalyticsResult> {
    const query = this.ordersRepository
      .createQueryBuilder('o')
      .select('o.status', 'status')
      .addSelect('COUNT(o.id)', 'count')
      .addSelect('COALESCE(SUM(o.total), 0)', 'revenue')
      .addSelect('COALESCE(AVG(o.total), 0)', 'averageTotal')
      .groupBy('o.status');

    this.applyFilters(query, dto);

    const rows = await query.getRawMany<{
      status: string;
      count: string;
      revenue: string;
      averageTotal: string;
    }>();

    const byStatus = rows.map((row) => ({
      status: row.status,
      count: Number(row.count),
      revenue: Number(row.revenue),
      averageTotal: Number(Number(row.averageTotal).toFixed(2)),
    }));

    const orders = byStatus.reduce((sum, row) => sum + row.count, 0);
    const revenue = byStatus.reduce((sum, row) => sum + row.revenue, 0);

    return {
      filters: dto,
      totals: {
        orders,
        revenue: Number(revenue.toFixed(2)),
        averageTotal: orders > 0 ? Number((revenue / orders).toFixed(2)) : 0,
      },
      byStatus,
    };
  }

  private applyFilters(
    query: SelectQueryBuilder<Order>,
    dto: Partial<FindOrdersDto & OrderAnalyticsDto>,
  ): void {
    if (dto.userId) {
      query.andWhere('o.userId = :userId', { userId: dto.userId });
    }
    if (dto.status) {
      query.andWhere('o.status = :status', { status: dto.status });
    }
    if (dto.from) {
      query.andWhere('o.createdAt >= :from', { from: dto.from });
    }
    if (dto.to) {
      query.andWhere('o.createdAt <= :to', { to: dto.to });
    }
  }

  private paginate(
    rows: Order[],
    limit: number,
    offset: number,
  ): PaginatedOrders {
    const hasMore = rows.length > limit;
    return {
      data: hasMore ? rows.slice(0, limit) : rows,
      pagination: { limit, offset, hasMore },
    };
  }
}
