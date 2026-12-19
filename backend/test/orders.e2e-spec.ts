import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import type { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PG_POOL } from '../src/database/database.module.js';

// End-to-end: real HTTP requests, through the real app, against real Postgres
// (docker compose up -d --wait). Tests use their own database, orders_test,
// reloaded from task_data.json before every test.
const SERVER =
  process.env.TEST_PG_SERVER ?? 'postgres://orders:orders@localhost:5434';
const repoFile = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

let app: INestApplication;
let db: Pool;
const api = () => request(app.getHttpServer());
const deliver = (id: number | string, body: object) =>
  api().post(`/api/orders/${id}/deliver`).send(body);

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: `${SERVER}/postgres` });
  await admin.connect();
  await admin.query('CREATE DATABASE orders_test').catch((error) => {
    if (error.code !== '42P04') throw error; // 42P04: already exists
  });
  await admin.end();

  process.env.DATABASE_URL = `${SERVER}/orders_test`;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query(repoFile('sql/schema.sql'));

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = configureApp(moduleRef.createNestApplication());
  await app.init();
});

beforeEach(async () => {
  // Same load as sql/seed.sql, through the driver instead of psql.
  const data = repoFile('data/task_data.json');
  await db.query('TRUNCATE orders, suppliers');
  await db.query(
    `INSERT INTO suppliers (id, name)
     SELECT id, name FROM jsonb_populate_recordset(NULL::suppliers, $1::jsonb -> 'suppliers')`,
    [data],
  );
  await db.query(
    `INSERT INTO orders (id, supplier_id, amount, status, order_date, due_date, delivered_date)
     SELECT id, supplier_id, amount, status, order_date, due_date, delivered_date
     FROM jsonb_populate_recordset(NULL::orders, $1::jsonb -> 'orders')`,
    [data],
  );
});

afterAll(async () => {
  await app?.close();
  await db?.end();
});

describe('GET /api/orders', () => {
  it('returns the first page with suppliers joined and plain dates', async () => {
    const res = await api().get('/api/orders').expect(200);

    expect(res.body.pagination).toEqual({
      page: 1,
      page_size: 20,
      total: 12,
      total_pages: 1,
    });
    expect(res.body.data).toHaveLength(12);
    expect(res.body.data[0]).toEqual({
      id: 101,
      supplier: { id: 1, name: 'Alpha Components' },
      amount: 12000,
      status: 'delivered',
      order_date: '2026-08-03', // not shifted by a timezone
      due_date: '2026-08-20',
      delivered_date: '2026-08-18',
    });
  });

  it('filters by status', async () => {
    const res = await api().get('/api/orders?status=open').expect(200);
    expect(res.body.data.map((o: { id: number }) => o.id)).toEqual([
      103, 109, 110, 112,
    ]);
    expect(res.body.pagination.total).toBe(4);
  });

  it('filters by supplier and status together', async () => {
    const res = await api()
      .get('/api/orders?supplier_id=1&status=delivered')
      .expect(200);
    expect(res.body.data.map((o: { id: number }) => o.id)).toEqual([101, 102]);
  });

  it('paginates in id order', async () => {
    const res = await api().get('/api/orders?page=2&page_size=5').expect(200);
    expect(res.body.data.map((o: { id: number }) => o.id)).toEqual([
      106, 107, 108, 109, 110,
    ]);
    expect(res.body.pagination).toEqual({
      page: 2,
      page_size: 5,
      total: 12,
      total_pages: 3,
    });
  });

  it('returns an empty page past the end, not an error', async () => {
    const res = await api().get('/api/orders?page=9').expect(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination.total).toBe(12);
  });

  // Guards against N+1: the v2.4.0 incident in Part 4b went from 2 to 52 queries.
  it('runs 2 SQL queries whatever the page size', async () => {
    const querySpy = vi.spyOn(app.get<Pool>(PG_POOL), 'query');
    await api().get('/api/orders?page_size=50').expect(200);
    expect(querySpy).toHaveBeenCalledTimes(2);
    querySpy.mockRestore();
  });

  it.each([
    ['status=shipped', 'status must be one of the following values'],
    ['page_size=101', 'page_size must not be greater than 100'],
    ['page=0', 'page must not be less than 1'],
    ['supplier_id=abc', 'supplier_id must be an integer number'],
    ['page=1.5', 'page must be an integer number'],
    ['foo=1', 'property foo should not exist'],
  ])('rejects ?%s with 400', async (query, message) => {
    const res = await api().get(`/api/orders?${query}`).expect(400);
    expect(res.body.message.join(' ')).toContain(message);
  });
});

describe('POST /api/orders/:id/deliver', () => {
  it('delivers an open order', async () => {
    const res = await deliver(103, { delivered_date: '2026-12-01' }).expect(
      200,
    );
    expect(res.body).toMatchObject({
      id: 103,
      status: 'delivered',
      delivered_date: '2026-12-01',
    });

    const list = await api().get('/api/orders?status=open').expect(200);
    expect(list.body.data.map((o: { id: number }) => o.id)).not.toContain(103);
  });

  it('accepts a delivery on the order date itself', async () => {
    await deliver(110, { delivered_date: '2026-11-25' }).expect(200);
  });

  it('rejects a delivery date before the order date, and changes nothing', async () => {
    const res = await deliver(112, { delivered_date: '2026-11-19' }).expect(
      400,
    );
    expect(res.body.message).toBe(
      'delivered_date 2026-11-19 is before the order date 2026-11-20',
    );

    const { rows } = await db.query(
      'SELECT status, delivered_date FROM orders WHERE id = 112',
    );
    expect(rows[0]).toEqual({ status: 'open', delivered_date: null });
  });

  it.each([
    [101, 'Order 101 is already delivered; only open orders can be delivered'],
    [106, 'Order 106 is cancelled; only open orders can be delivered'],
  ])('returns 409 for order %i, which is not open', async (id, message) => {
    const res = await deliver(id, { delivered_date: '2026-12-01' }).expect(409);
    expect(res.body.message).toBe(message);
  });

  it.each([999, 99999999999])(
    'returns 404 for order %i, which does not exist',
    async (id) => {
      await deliver(id, { delivered_date: '2026-12-01' }).expect(404);
    },
  );

  it('returns 400 for a non-numeric id', async () => {
    await deliver('abc', { delivered_date: '2026-12-01' }).expect(400);
  });

  it.each([
    ['an impossible day', { delivered_date: '2026-06-31' }],
    ['Feb 29 in a non-leap year', { delivered_date: '2026-02-29' }],
    ['a DD/MM/YYYY date', { delivered_date: '15/08/2026' }],
    ['a date with a time', { delivered_date: '2026-12-01T10:00:00Z' }],
    ['a missing date', {}],
    ['an unknown field', { delivered_date: '2026-12-01', status: 'open' }],
  ])('returns 400 for %s', async (_case, body) => {
    await deliver(109, body).expect(400);
    const { rows } = await db.query('SELECT status FROM orders WHERE id = 109');
    expect(rows[0].status).toBe('open');
  });

  it('lets exactly one of 10 concurrent requests deliver the same order', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        deliver(103, { delivered_date: '2026-12-01' }),
      ),
    );
    const codes = responses.map((res) => res.status);
    expect(codes.filter((code) => code === 200)).toHaveLength(1);
    expect(codes.filter((code) => code === 409)).toHaveLength(9);
  });
});
