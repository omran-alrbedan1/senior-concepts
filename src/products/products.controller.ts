import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { TenantAuthenticationGuard } from '../guards/tenant-auth.guard.js';
import { ProductsService } from './products.service.js';
import { TenantId } from '../tenancy/decorators/tenant-id.decorator.js';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto.js';
import { Product } from './entities/product.entity.js';

@UseGuards(TenantAuthenticationGuard)
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Post()
  create(@TenantId() tenantId: string, @Body() dto: CreateProductDto): Promise<Product> {
    return this.productsService.create(tenantId, dto);
  }

  @Get()
  findAll(@TenantId() tenantId: string): Promise<Product[]> {
    return this.productsService.findAll(tenantId);
  }

  @Get(':id')
  findOne(@TenantId() tenantId: string, @Param('id') id: string): Promise<Product> {
    return this.productsService.findOne(tenantId, id);
  }

  @Patch(':id')
  update(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<Product> {
    return this.productsService.update(tenantId, id, dto);
  }

  @Delete(':id')
  remove(@TenantId() tenantId: string, @Param('id') id: string): Promise<void> {
    return this.productsService.remove(tenantId, id);
  }
}
