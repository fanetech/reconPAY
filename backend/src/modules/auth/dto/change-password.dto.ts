import { IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString()
  currentPassword!: string;

  @IsString()
  @MinLength(8, { message: 'nouveau mot de passe : 8 caractères minimum' })
  @MaxLength(128)
  newPassword!: string;
}
