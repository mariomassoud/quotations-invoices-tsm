import { Module } from '@nestjs/common';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';
import { DatabaseService } from './database.service';
import { QuotesController } from './quotes.controller';
import { QuotesService } from './quotes.service';
import { StoresController } from './stores.controller';
import { StoresService } from './stores.service';
import { SyncService } from './sync.service';

@Module({
  controllers: [CompanyController, ClientsController, StoresController, QuotesController],
  providers: [DatabaseService, CompanyService, ClientsService, StoresService, SyncService, QuotesService],
})
export class AppModule {}
