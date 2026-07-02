import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterOrganizationDto {
  @IsString()
  @MinLength(2, { message: 'nom de la structure trop court' })
  @MaxLength(120)
  organizationName!: string;

  @IsString()
  @MinLength(2, { message: 'nom complet trop court' })
  @MaxLength(120)
  fullName!: string;

  @IsEmail({}, { message: 'email invalide' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'mot de passe : 8 caractères minimum' })
  password!: string;
}
