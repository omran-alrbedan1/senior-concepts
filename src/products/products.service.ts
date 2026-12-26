import { Injectable, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TenantConnectionService } from '../tenancy/tenant-connection.service.js';
import { Product } from './entities/product.entity.js';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto.js';

@Injectable()
export class ProductsService {
  constructor(private readonly tenantConnectionService: TenantConnectionService) {}

  private repository(tenantId: string): Promise<Repository<Product>> {
    return this.tenantConnectionService.getTenantRepository(Product, tenantId);
  }

  async create(tenantId: string, dto: CreateProductDto): Promise<Product> {
    const repository = await this.repository(tenantId);
    const product = repository.create({
      name: dto.name.trim(),
      description: dto.description ?? null,
      price: dto.price,
      stock: dto.stock ?? 0,
    });
    return repository.save(product);
  }

  async findAll(tenantId: string): Promise<Product[]> {
    const repository = await this.repository(tenantId);
    return repository.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(tenantId: string, id: string): Promise<Product> {
    const repository = await this.repository(tenantId);
    const product = await repository.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  async update(tenantId: string, id: string, dto: UpdateProductDto): Promise<Product> {
    const repository = await this.repository(tenantId);
    const product = await this.findOne(tenantId, id);
    if (dto.name !== undefined) product.name = dto.name.trim();
    if (dto.description !== undefined) product.description = dto.description;
    if (dto.price !== undefined) product.price = dto.price;
    if (dto.stock !== undefined) product.stock = dto.stock;
    return repository.save(product);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    const repository = await this.repository(tenantId);
    const result = await repository.delete(id);
    if (!result.affected) {
      throw new NotFoundException('Product not found');
    }
  }
}
