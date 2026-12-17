import {
  Body, Controller, Delete, Get, Header, HttpCode, NotFoundException, Put, StreamableFile,
} from '@nestjs/common';
import { CompanyService } from './company.service';

@Controller('company')
export class CompanyController {
  constructor(private readonly company: CompanyService) {}

  @Get()
  get() {
    return this.company.get();
  }

  @Put()
  save(@Body() body: unknown) {
    return this.company.save(body);
  }

  @Get('logo')
  @Header('Cache-Control', 'no-store')
  async logo() {
    const image = await this.company.logo();
    if (!image) throw new NotFoundException('No logo yet.');
    return new StreamableFile(image, { type: 'image/png' });
  }

  @Put('logo')
  @HttpCode(204)
  async saveLogo(@Body() body: unknown) {
    await this.company.saveLogo(body);
  }

  @Delete('logo')
  @HttpCode(204)
  async removeLogo() {
    await this.company.removeLogo();
  }
}
