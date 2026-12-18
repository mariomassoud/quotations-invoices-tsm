import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { GmailQuotesService } from './gmail-quotes.service';

/** Quotations made from Gmail: how it stands, and a check on demand. */
@Controller('gmail')
export class GmailQuotesController {
  constructor(private readonly gmail: GmailQuotesService) {}

  @Get()
  async status() {
    return { enabled: this.gmail.enabled(), account: this.gmail.account(), last: this.gmail.last, recent: await this.gmail.recent() };
  }

  @Post('check')
  @HttpCode(200)
  check() {
    return this.gmail.check(true);
  }
}
