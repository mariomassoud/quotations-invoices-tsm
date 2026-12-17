import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ClientsService } from './clients.service';

@Controller('clients')
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  list() {
    return this.clients.list();
  }

  @Get('duplicates')
  duplicates() {
    return this.clients.duplicates();
  }

  @Post('distinct')
  @HttpCode(204)
  async markDistinct(@Body() body: unknown) {
    await this.clients.markDistinct(body);
  }

  @Post(':id/merge')
  @HttpCode(200)
  merge(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.clients.merge(id, body);
  }

  @Post()
  create(@Body() body: unknown) {
    return this.clients.create(body);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.clients.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.clients.remove(id);
  }
}
