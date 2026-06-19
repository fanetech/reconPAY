import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'email invalide' })
  email!: string;

  @IsString()
  @MinLength(1, { message: 'mot de passe requis' })
  password!: string;
}
