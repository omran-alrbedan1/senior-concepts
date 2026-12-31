import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateUserDto, LoginDto, RegisterDto, UpdateUserDto } from '@app/common';
import { ApiGatewayService } from './api-gateway.service';

@Controller()
export class ApiGatewayController {
  constructor(private readonly apiGatewayService: ApiGatewayService) {}

  @Get()
  getHello(): string {
    return this.apiGatewayService.getHello();
  }

  @Get('health')
  getHealth() {
    return this.apiGatewayService.getHealth();
  }

  @Post('auth/register')
  register(@Body() dto: RegisterDto) {
    return this.apiGatewayService.register(dto);
  }

  @Post('auth/login')
  login(@Body() dto: LoginDto) {
    return this.apiGatewayService.login(dto);
  }

  @Get('auth/validate')
  validate(@Query('token') token: string) {
    return this.apiGatewayService.validate(token);
  }

  @Get('users')
  findAllUsers() {
    return this.apiGatewayService.findAllUsers();
  }

  @Get('users/:id')
  findUser(@Param('id') id: string) {
    return this.apiGatewayService.findUser(id);
  }

  @Post('users')
  createUser(@Body() dto: CreateUserDto) {
    return this.apiGatewayService.createUser(dto);
  }

  @Patch('users/:id')
  updateUser(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.apiGatewayService.updateUser(id, dto);
  }

  @Delete('users/:id')
  removeUser(@Param('id') id: string) {
    return this.apiGatewayService.removeUser(id);
  }
}
