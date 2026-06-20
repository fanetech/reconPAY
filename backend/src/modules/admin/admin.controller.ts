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

  // ---- Utilisateurs ----
  @Get('users')
  listUsers() {
    return this.service.listUsers();
  }

  @Audit('ADMIN_CREATE_USER', 'User')
  @Post('users')
  createUser(@Body() dto: CreateUserDto) {
    return this.service.createUser(dto);
  }

  @Audit('ADMIN_UPDATE_USER', 'User')
  @Patch('users/:id')
  updateUser(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.service.updateUser(id, dto);
  }

  @Audit('ADMIN_DEACTIVATE_USER', 'User')
  @Post('users/:id/deactivate')
  deactivate(@Param('id') id: string) {
    return this.service.deactivateUser(id);
  }

  // ---- Règles / seuils ----
  @Get('rules')
  listRules() {
    return this.service.listRules();
  }

  @Audit('ADMIN_UPDATE_RULE', 'RuleConfig')
  @Patch('rules/:key')
  updateRule(
    @Param('key') key: string,
    @Body() dto: UpdateRuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.updateRule(key, dto.value, dto.description, user.userId);
  }
}
