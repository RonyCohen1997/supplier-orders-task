import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { ListOrdersQuery } from './dto/list-orders.query.js';
import {
  ORDER_COLUMNS,
  Order,
  OrderRow,
  OrderStatus,
  toOrder,
} from './order.js';

const MAX_INT = 2_147_483_647; // orders.id is a Postgres INTEGER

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

  async deliver(id: number, deliveredDate: string): Promise<Order> {
    if (id < 1 || id > MAX_INT)
      throw new NotFoundException(`Order ${id} not found`);

    // One atomic statement. The WHERE re-checks the rules at write time, so two
    // requests racing on the same order cannot both deliver it (no gap between
    // "read it, check it's open" and "write it"). The CTE returns the updated
    // row already joined with its supplier.
    const updated = await this.pool.query<OrderRow>(
      `WITH o AS (
         UPDATE orders
         SET status = 'delivered', delivered_date = $2
         WHERE id = $1 AND status = 'open' AND order_date <= $2
         RETURNING *
       )
       SELECT ${ORDER_COLUMNS} FROM o JOIN suppliers s ON s.id = o.supplier_id`,
      [id, deliveredDate],
    );
    if (updated.rows[0]) return toOrder(updated.rows[0]);

    // Nothing was updated: look up why, to return the right status code.
    const { rows } = await this.pool.query<{
      status: OrderStatus;
      order_date: string;
    }>('SELECT status, order_date FROM orders WHERE id = $1', [id]);
    const order = rows[0];
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    if (order.status !== 'open') {
      const state =
        order.status === 'delivered' ? 'already delivered' : 'cancelled';
      throw new ConflictException(
        `Order ${id} is ${state}; only open orders can be delivered`,
      );
    }
    throw new BadRequestException(
      `delivered_date ${deliveredDate} is before the order date ${order.order_date}`,
    );
  }
}
