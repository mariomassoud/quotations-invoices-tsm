import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function start() {
  if (existsSync('.env')) process.loadEnvFile('.env');

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');
  app.useBodyParser('json', { limit: '7mb' }); // room for a logo
  app.enableShutdownHooks();

  // 127.0.0.1 means only this computer can reach it. Keep it that way until
  // the login step is done. The front end passes requests through to here, so
  // cross-origin requests stay switched off on purpose.
  const port = Number(process.env.PORT) || 4100;
  await app.listen(port, '127.0.0.1');
  new Logger('Quotations').log(`Back end ready on http://127.0.0.1:${port}/api`);
}

void start();
