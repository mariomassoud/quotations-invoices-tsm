import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseIntPipe, Post, Put, Query, StreamableFile,
} from '@nestjs/common';
import { InvoicesService } from './invoices.service';

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  list() {
    return this.invoices.list();
  }

  /** The number to suggest for a client's next invoice. */
  @Get('next')
  async next(@Query('client', ParseIntPipe) client: number) {
    return { number: await this.invoices.next(client) };
  }

  /** Deletes the ticked invoices in one go. */
  @Post('delete')
  @HttpCode(204)
  async removeMany(@Body() body: unknown) {
    await this.invoices.removeMany(body);
  }

  @Post()
  create(@Body() body: unknown) {
    return this.invoices.save(null, body);
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.invoices.get(id);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.invoices.save(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.invoices.remove(id);
  }

  @Get(':id/pdf')
  @Header('Cache-Control', 'no-store')
  async pdf(@Param('id', ParseIntPipe) id: number, @Query('download') download?: string) {
    const { file, name } = await this.invoices.file(id, 'pdf');
    return new StreamableFile(file, {
      type: 'application/pdf',
      disposition: `${download === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
    });
  }

  @Get(':id/xlsx')
  @Header('Cache-Control', 'no-store')
  async xlsx(@Param('id', ParseIntPipe) id: number) {
    const { file, name } = await this.invoices.file(id, 'xlsx');
    return new StreamableFile(file, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${name}"`,
    });
  }
}
