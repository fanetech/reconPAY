import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterOrganizationDto } from './dto/register.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AllowPendingPasswordChange } from '../../common/decorators/allow-pending-password-change.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import { Public } from '../../common/decorators/public.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

const COOKIE_NAME = 'access_token';
const COOKIE_MAX_AGE = 8 * 60 * 60 * 1000; // 8 h

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, user } = await this.authService.login(
      dto.email,
      dto.password,
    );
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('NODE_ENV') === 'production',
      maxAge: COOKIE_MAX_AGE,
      path: '/',
    });
    return { user };
  }

  /**
   * Inscription d'une structure : crée l'organisation + son ADMIN (le
   * créateur) et le connecte. L'ADMIN crée ensuite superviseur et analyste.
   */
  @Public()
  @Post('register')
  async register(
    @Body() dto: RegisterOrganizationDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, user } = await this.authService.registerOrganization(dto);
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('NODE_ENV') === 'production',
      maxAge: COOKIE_MAX_AGE,
      path: '/',
    });
    return { user };
  }

  @AllowPendingPasswordChange()
  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    return { ok: true };
  }

  /** Profil de l'utilisateur courant (sert au front pour l'affichage par rôle). */
  @AllowPendingPasswordChange()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** Changement du mot de passe (obligatoire à la première connexion). */
  @AllowPendingPasswordChange()
  @Audit('AUTH_CHANGE_PASSWORD', 'User')
  @Post('change-password')
  @HttpCode(200)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.authService.changePassword(
      user.userId,
      dto.currentPassword,
      dto.newPassword,
    );
    return { ok: true };
  }
}
