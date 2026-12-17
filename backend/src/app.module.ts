import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';
import { DatabaseService } from './database.service';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { QuotesController } from './quotes.controller';
import { QuotesService } from './quotes.service';
import { StoresController } from './stores.controller';
import { StoresService } from './stores.service';
import { SyncService } from './sync.service';

@Module({
  controllers: [AuthController, CompanyController, ClientsController, StoresController, QuotesController,
    InvoicesController],
  providers: [DatabaseService, AuthService, CompanyService, ClientsService, StoresService, SyncService, QuotesService,
    InvoicesService],
})
export class AppModule {}
