import {
  Global,
  Inject,
  Module,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import pg from 'pg';
import type { Pool } from 'pg';

export const PG_POOL = Symbol('PG_POOL');

// DATE columns stay 'YYYY-MM-DD' strings. pg's default turns them into a JS
// Date at local midnight, which shifts the day once serialised to UTC JSON.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
// NUMERIC arrives as a string (pg avoids precision loss by default). Amounts
// are NUMERIC(12,2), well inside a double's exact range, so a number is safe.
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () =>
        new pg.Pool({
          connectionString:
            process.env.DATABASE_URL ??
            'postgres://orders:orders@localhost:5434/orders',
          max: 10,
        }),
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule implements OnModuleInit, OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Fail at startup, not on the first request, if the database is unreachable.
  async onModuleInit() {
    await this.pool.query('SELECT 1');
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
