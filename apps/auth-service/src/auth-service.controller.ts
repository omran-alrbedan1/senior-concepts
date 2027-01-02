import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { AUTH_PATTERNS, LoginDto, RegisterDto, ValidateTokenDto } from '@app/common';
import { AuthServiceService } from './auth-service.service';

@Controller()
export class AuthServiceController {
  constructor(private readonly authServiceService: AuthServiceService) {}

  @MessagePattern(AUTH_PATTERNS.HELLO)
  getHello(): string {
    return this.authServiceService.getHello();
  }

  @MessagePattern(AUTH_PATTERNS.REGISTER)
  register(@Payload() dto: RegisterDto) {
    return this.authServiceService.register(dto);
  }

  @MessagePattern(AUTH_PATTERNS.LOGIN)
  login(@Payload() dto: LoginDto) {
    return this.authServiceService.login(dto);
  }

  @MessagePattern(AUTH_PATTERNS.VALIDATE)
  validate(@Payload() payload: ValidateTokenDto) {
    return this.authServiceService.validate(payload.token);
  }

  @MessagePattern(AUTH_PATTERNS.LOGOUT)
  logout(@Payload() payload: ValidateTokenDto) {
    return this.authServiceService.logout(payload.token);
  }
}
