import { Body, Controller, Get, Post } from '@nestjs/common';
import { TenantsService } from './tenants.service.js';
import { CreateCompanyDto } from './dto/create-company.dto.js';
import { Tenant } from './entities/tenant.entity.js';

@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Post('create-company')
  createCompany(@Body() dto: CreateCompanyDto): Promise<Tenant> {
    return this.tenantsService.createCompany(dto);
  }

  @Get()
  findAll(): Promise<Tenant[]> {
    return this.tenantsService.findAll();
  }
}
