import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { RefreshJwtPayload } from '../../common/interfaces/authenticated-user.interface.js';

export interface RefreshTokenValidationResult extends RefreshJwtPayload {
  refreshToken: string;
}

@Injectable()
export class JwtRefreshStrategy extends PassportStrategy(Strategy, 'jwt-refresh') {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromBodyField('refreshToken'),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('auth.jwtRefreshSecret'),
      passReqToCallback: true,
    });
  }

  validate(req: { body?: { refreshToken?: string } }, payload: RefreshJwtPayload): RefreshTokenValidationResult {
    const refreshToken = req.body?.refreshToken;
    if (!refreshToken || !payload.sid || !payload.familyId || !payload.sub) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    return { ...payload, refreshToken };
  }
}
