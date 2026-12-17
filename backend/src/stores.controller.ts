import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { asRow } from './quote';
import { StoresService } from './stores.service';
import { SyncService } from './sync.service';

@Controller('stores')
export class StoresController {
  constructor(private readonly stores: StoresService, private readonly sync: SyncService) {}

  @Get()
  list() {
    return this.stores.list();
  }

  /** Deletes stores that were added by hand and are already in the list. */
  @Post('delete')
  @HttpCode(204)
  async removeMany(@Body() body: unknown) {
    await this.stores.removeMany(body);
  }

  @Post('import')
  @HttpCode(200)
  import(@Body() body: unknown) {
    return this.stores.importFromTsm(asRow(body).rows);
  }

  @Get('sync')
  syncStatus() {
    return this.sync.status();
  }

  @Post('sync')
  @HttpCode(200)
  syncNow() {
    return this.sync.run();
  }

  @Post()
  create(@Body() body: unknown) {
    return this.stores.save(null, body);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.stores.save(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.stores.remove(id);
  }
}
