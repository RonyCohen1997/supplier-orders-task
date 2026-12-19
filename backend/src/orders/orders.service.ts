import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { ListOrdersQuery } from './dto/list-orders.query.js';
import { ORDER_COLUMNS, Order, OrderRow, toOrder } from './order.js';

export interface OrdersPage {
  data: Order[];
  pagination: {
    page: number;
    page_size: number;
    total: number;
    total_pages: number;
  };
}

@Injectable()
export class OrdersService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async list(query: ListOrdersQuery): Promise<OrdersPage> {
    // Values always go in as $n parameters, never into the SQL text.
    const params: unknown[] = [];
    const where: string[] = [];
    if (query.status) {
      params.push(query.status);
      where.push(`o.status = $${params.length}`);
    }
    if (query.supplier_id) {
      params.push(query.supplier_id);
      where.push(`o.supplier_id = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.page_size;

    // Always 2 queries, whatever the page size: the page with its suppliers in
    // one JOIN (no query per order, i.e. no N+1), and the total for paging.
    const [page, count] = await Promise.all([
      this.pool.query<OrderRow>(
        `SELECT ${ORDER_COLUMNS}
         FROM orders o JOIN suppliers s ON s.id = o.supplier_id
         ${whereSql}
         ORDER BY o.id
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, query.page_size, offset],
      ),
      this.pool.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM orders o ${whereSql}`,
        params,
      ),
    ]);

    const total = count.rows[0].total;
    return {
      data: page.rows.map(toOrder),
      pagination: {
        page: query.page,
        page_size: query.page_size,
        total,
        total_pages: Math.ceil(total / query.page_size),
      },
    };
  }
}
