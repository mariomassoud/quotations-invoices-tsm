import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseIntPipe, Post, Put, Query, StreamableFile,
} from '@nestjs/common';
import { QuotesService } from './quotes.service';

@Controller('quotes')
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  @Get()
  list() {
    return this.quotes.list();
  }

  @Post('calculate')
  @HttpCode(200)
  totals(@Body() body: unknown) {
    return this.quotes.totals(body);
  }

  /** Deletes the ticked quotations in one go. */
  @Post('delete')
  @HttpCode(204)
  async removeMany(@Body() body: unknown) {
    await this.quotes.removeMany(body);
  }

  @Post()
  create(@Body() body: unknown) {
    return this.quotes.save(null, body);
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.quotes.get(id);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.quotes.save(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.quotes.remove(id);
  }

  @Get(':id/pdf')
  @Header('Cache-Control', 'no-store')
  async pdf(@Param('id', ParseIntPipe) id: number, @Query('download') download?: string) {
    const { file, name } = await this.quotes.pdf(id);
    return new StreamableFile(file, {
      type: 'application/pdf',
      disposition: `${download === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
    });
  }
}
