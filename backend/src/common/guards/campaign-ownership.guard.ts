import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../decorators/current-user.decorator';

/**
 * Cloisonnement multi-structures : toute route portant un paramètre
 * `:campaignId` n'est accessible que si la campagne appartient à la structure
 * de l'utilisateur. Une campagne d'une autre structure est indistinguable
 * d'une campagne inexistante (404, pas de fuite d'information).
 */
@Injectable()
export class CampaignOwnershipGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const campaignId: string | undefined = req.params?.campaignId;
    if (!campaignId) return true; // route sans campagne ciblée

    const user = req.user as AuthUser | undefined;
    if (!user?.organizationId) return false;

    const campaign = await this.prisma.campaign.findFirst({
      where: { id: campaignId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!campaign) throw new NotFoundException('Campagne introuvable.');
    return true;
  }
}
