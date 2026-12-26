import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import {
  FindOrdersDto,
  OrderAnalyticsDto,
} from './dto/find-orders.dto';
import { ExplainService } from '../database/explain/explain.service';

class ExplainQueryDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  referenceCode?: string;
}

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly explainService: ExplainService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateOrderDto) {
    return this.ordersService.create(dto);
  }

  @Get('explain')
  listExplainScenarios() {
    return this.explainService.listScenarios();
  }

  @Get('explain/:scenario')
  explain(
    @Param('scenario') scenario: string,
    @Query() query: ExplainQueryDto,
  ) {
    return this.explainService.runScenario(scenario, query);
  }

  @Get('analytics')
  analytics(@Query() dto: OrderAnalyticsDto) {
    return this.ordersService.getAnalytics(dto);
  }

  @Get('user/:userId/completed')
  findCompletedByUser(
    @Param('userId') userId: string,
    @Query() dto: FindOrdersDto,
  ) {
    return this.ordersService.findCompletedByUser(userId, dto);
  }

  @Get('user/:userId')
  findByUser(@Param('userId') userId: string, @Query() dto: FindOrdersDto) {
    return this.ordersService.findByUser(userId, dto);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ordersService.findOne(id);
  }

  @Get()
  findAll(@Query() dto: FindOrdersDto) {
    return this.ordersService.findAll(dto);
  }
}
