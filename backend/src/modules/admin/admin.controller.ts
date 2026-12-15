import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { AdminService } from './admin.service';
import {
  CreateUserDto,
  UpdateRuleDto,
  UpdateUserDto,
} from './dto/admin.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

// Tout le module est réservé à l'ADMIN (matrice §7).
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly service: AdminService) {}

  // ---- Utilisateurs (de la structure de l'admin uniquement) ----
  @Get('users')
  listUsers(@CurrentUser() user: AuthUser) {
    return this.service.listUsers(user.organizationId);
  }

  @Audit('ADMIN_CREATE_USER', 'User')
  @Post('users')
  createUser(@Body() dto: CreateUserDto, @CurrentUser() user: AuthUser) {
    return this.service.createUser(dto, user.organizationId);
  }

  @Audit('ADMIN_UPDATE_USER', 'User')
  @Patch('users/:id')
  updateUser(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.updateUser(id, dto, user.organizationId);
  }

  @Audit('ADMIN_RESET_USER_ACCESS', 'User')
  @Post('users/:id/reset-access')
  resetAccess(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.resetAccess(id, user.organizationId, user.userId);
  }

  @Audit('ADMIN_DEACTIVATE_USER', 'User')
  @Post('users/:id/deactivate')
  deactivate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.deactivateUser(id, user.organizationId);
  }

  // ---- Règles / seuils (de la structure) ----
  @Get('rules')
  listRules(@CurrentUser() user: AuthUser) {
    return this.service.listRules(user.organizationId);
  }

  @Audit('ADMIN_UPDATE_RULE', 'RuleConfig')
  @Patch('rules/:key')
  updateRule(
    @Param('key') key: string,
    @Body() dto: UpdateRuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.updateRule(
      key,
      user.organizationId,
      dto.value,
      dto.description,
      user.userId,
    );
  }
}
