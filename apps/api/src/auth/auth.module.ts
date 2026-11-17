import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { AuthGuard } from './guards/auth.guard';
import {
  RegisterRateLimitGuard,
  LoginRateLimitGuard,
} from './guards/auth-rate-limit.guard';
import { RateLimitService } from '../common/services/rate-limit.service';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    AuthGuard,
    RateLimitService,
    RegisterRateLimitGuard,
    LoginRateLimitGuard,
  ],
  exports: [SessionService, AuthGuard, RateLimitService],
})
export class AuthModule {}
