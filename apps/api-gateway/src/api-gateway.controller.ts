import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CreateUserDto,
  LoginDto,
  RegisterDto,
  UpdateUserDto,
  UserIdDto,
} from '@app/common';
import { ApiGatewayService } from './api-gateway.service';
import { AuthGuard } from './auth/auth.guard';
import {
  AuthCookieOptions,
  buildAuthCookieOptions,
  clearAuthCookie,
  CookieRequest,
  CookieResponse,
  extractTokenFromRequest,
  setAuthCookie,
} from './auth/cookie.config';

@Controller()
export class ApiGatewayController {
  constructor(
    private readonly apiGatewayService: ApiGatewayService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  getHello(): string {
    return this.apiGatewayService.getHello();
  }

  @Get('health')
  getHealth() {
    return this.apiGatewayService.getHealth();
  }

  @Post('auth/register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    const result = await this.apiGatewayService.register(dto);
    setAuthCookie(res, result.accessToken, this.cookieOptions());
    return result;
  }

  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    const result = await this.apiGatewayService.login(dto);
    setAuthCookie(res, result.accessToken, this.cookieOptions());
    return result;
  }

  @Post('auth/logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: CookieRequest,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    const token = extractTokenFromRequest(req);
    if (token) {
      try {
        await this.apiGatewayService.logout(token);
      } catch {}
    }
    clearAuthCookie(res, this.cookieOptions());
    return { loggedOut: true };
  }

  @Get('auth/validate')
  @UseGuards(AuthGuard)
  validate(@Req() req: CookieRequest) {
    return req.user;
  }

  @Get('users')
  @UseGuards(AuthGuard)
  findAllUsers() {
    return this.apiGatewayService.findAllUsers();
  }

  @Get('users/:id')
  @UseGuards(AuthGuard)
  findUser(@Param() params: UserIdDto) {
    return this.apiGatewayService.findUser(params.id);
  }

  @Post('users')
  @UseGuards(AuthGuard)
  createUser(@Body() dto: CreateUserDto) {
    return this.apiGatewayService.createUser(dto);
  }

  @Patch('users/:id')
  @UseGuards(AuthGuard)
  updateUser(@Param() params: UserIdDto, @Body() dto: UpdateUserDto) {
    return this.apiGatewayService.updateUser(params.id, dto);
  }

  @Delete('users/:id')
  @UseGuards(AuthGuard)
  removeUser(@Param() params: UserIdDto) {
    return this.apiGatewayService.removeUser(params.id);
  }

  private cookieOptions(): AuthCookieOptions {
    return buildAuthCookieOptions(
      this.config.get<string>('NODE_ENV', 'development'),
      this.config.get<string>('COOKIE_SAMESITE'),
      this.config.get<string | boolean>('COOKIE_SECURE'),
      Number(this.config.get('COOKIE_MAX_AGE_MS', 3600000)),
    );
  }
}
