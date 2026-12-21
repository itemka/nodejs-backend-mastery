import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { beforeAll, describe, it } from 'vitest';

import { AppModule } from '../src/app.module.js';

describe('HTTP bootstrap', () => {
  let app: INestApplication<Server>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<INestApplication<Server>>();
    await app.init();

    // Vitest runs this as teardown only when setup succeeds, so a setup error is not masked.
    return () => app.close();
  });

  it('resolves the injected provider and serves health without a database', async () => {
    await request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('returns 404 for an unknown route', async () => {
    await request(app.getHttpServer()).get('/missing').expect(404);
  });
});
