import { Body, Controller, Get, HttpCode, HttpException, Post, Req, Res } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Who is signed in. open means no users were added yet, so nobody has to sign in. */
  @Get('me')
  async me(@Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    const user = await this.auth.user(request, response);
    if (user) return { open: false, name: user.name, email: user.email };
    if (await this.auth.isOpen()) return { open: true, name: '', email: '' };
    throw new HttpException('Sign in to continue.', 401);
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    const { name, email } = await this.auth.login(body, request, response);
    return { name, email };
  }

  @Post('password')
  @HttpCode(204)
  async password(@Body() body: unknown, @Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    await this.auth.changePassword(body, request, response);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    await this.auth.logout(request, response);
  }
}
