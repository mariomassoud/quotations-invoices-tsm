import 'reflect-metadata';
import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AuthService } from './auth.service';

async function start() {
  if (existsSync('.env')) process.loadEnvFile('.env');

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');
  const auth = app.get(AuthService);
  app.use((request: IncomingMessage, response: ServerResponse, next: (error?: unknown) => void) =>
    void auth.protect(request, response, next));
  app.useBodyParser('json', { limit: '7mb' }); // room for a logo
  app.enableShutdownHooks();

  // 127.0.0.1 means only this computer can reach it. Online, docker-compose.live.yml sets HOST,
  // and only the web server in front of it can connect. The front end passes requests through
  // to here, so cross-origin requests stay switched off on purpose.
  const port = Number(process.env.PORT) || 4100;
  await app.listen(port, process.env.HOST || '127.0.0.1');
  new Logger('Quotations').log(`Back end ready on http://127.0.0.1:${port}/api`);
}

void start();
