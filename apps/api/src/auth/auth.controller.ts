import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { AuthGuard, AuthenticatedRequest } from './guards/auth.guard';
import {
  RegisterRateLimitGuard,
  LoginRateLimitGuard,
} from './guards/auth-rate-limit.guard';
import {
  registerSchema,
  loginSchema,
  RegisterInput,
  LoginInput,
  AuthResponse,
  MeResponse,
} from '@crm/shared';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessionService: SessionService,
  ) {}

  @Post('register')
  @UseGuards(RegisterRateLimitGuard)
  async register(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const parse = registerSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    const metadata = {
      userAgent: req.headers['user-agent'],
      ip: req.ip || req.socket.remoteAddress,
    };

    const { token, ...response } = await this.authService.register(
      parse.data as RegisterInput,
      metadata,
    );

    this.sessionService.setSessionCookie(res, token);
    return response;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(LoginRateLimitGuard)
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const parse = loginSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    const metadata = {
      userAgent: req.headers['user-agent'],
      ip: req.ip || req.socket.remoteAddress,
    };

    const { token, ...response } = await this.authService.login(
      parse.data as LoginInput,
      metadata,
    );

    this.sessionService.setSessionCookie(res, token);
    return response;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ success: boolean }> {
    await this.authService.logout(req.sessionToken, req.user.id);
    this.sessionService.clearSessionCookie(res);
    return { success: true };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@Req() req: AuthenticatedRequest): Promise<MeResponse> {
    return this.authService.getMe(req.user.id) as Promise<MeResponse>;
  }
}
