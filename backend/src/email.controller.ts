import {
  Body, Controller, Delete, Get, Header, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Put, Req, Res, StreamableFile,
  UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AuthService } from './auth.service';
import { EmailService, type Upload } from './email.service';

const MB = 1024 * 1024;

/** Emailing an invoice to the client. */
@Controller('invoices')
export class EmailController {
  constructor(private readonly email: EmailService, private readonly auth: AuthService) {}

  /** Takes an address off the list offered for this invoice's client. */
  @Post(':id/email/forget')
  @HttpCode(200)
  forget(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.email.forget(id, body);
  }

  @Get(':id/email')
  draft(@Param('id', ParseIntPipe) id: number) {
    return this.email.draft(id);
  }

  /** A form with the email in its "data" part and any extra files, such as completion pictures. */
  @Post(':id/email')
  @HttpCode(200)
  @UseInterceptors(FilesInterceptor('files', 20, { limits: { fileSize: 25 * MB, files: 20, fieldSize: MB } }))
  async send(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @UploadedFiles() files: Upload[] | undefined,
    @Req() request: IncomingMessage, @Res({ passthrough: true }) response: ServerResponse) {
    const user = await this.auth.user(request, response);
    return this.email.sendInvoice(id, body, files ?? [], user?.name ?? '');
  }
}

/** The logo shown in invoice emails. */
@Controller('email')
export class EmailLogoController {
  constructor(private readonly email: EmailService) {}

  /** The standard sender name and signature, on Company details. */
  @Get('look')
  look() {
    return this.email.lookAndLogo();
  }

  @Put('look')
  saveLook(@Body() body: unknown) {
    return this.email.saveLook(body);
  }

  @Get('logo')
  @Header('Cache-Control', 'no-store')
  async logo() {
    const logo = await this.email.logo();
    if (!logo) throw new NotFoundException('No logo yet.');
    return new StreamableFile(logo.image, { type: 'image/png' });
  }

  @Put('logo')
  @HttpCode(204)
  async saveLogo(@Body() body: unknown) {
    await this.email.saveLogo(body);
  }

  @Delete('logo')
  @HttpCode(204)
  async removeLogo() {
    await this.email.removeLogo();
  }
}
