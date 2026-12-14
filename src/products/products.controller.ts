import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { Permissions } from '../authorization/decorators/permissions.decorator.js';
import { ProductsService } from './products.service.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { Product } from './entities/product.entity.js';
import { Resources } from '../roles/enum/resources.enum.js';
import { Actions } from '../roles/enum/actions.enum.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Permissions({ resource: Resources.products, actions: [Actions.CREATE] })
  @Post()
  create(@Body() createProductDto: CreateProductDto): Promise<Product> {
    return this.productsService.create(createProductDto);
  }

  @Permissions({ resource: Resources.products, actions: [Actions.READ] })
  @Get()
  findAll(): Promise<Product[]> {
    return this.productsService.findAll();
  }

  @Permissions({ resource: Resources.products, actions: [Actions.READ] })
  @Get(':id')
  findOne(@Param('id') id: string): Promise<Product> {
    return this.productsService.findOne(id);
  }

  @Permissions({ resource: Resources.products, actions: [Actions.UPDATE] })
  @Patch(':id')
  update(@Param('id') id: string, @Body() updateProductDto: UpdateProductDto): Promise<Product> {
    return this.productsService.update(id, updateProductDto);
  }

  @Permissions({ resource: Resources.products, actions: [Actions.DELETE] })
  @Delete(':id')
  remove(@Param('id') id: string): Promise<void> {
    return this.productsService.remove(id);
  }
}
