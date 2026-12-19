export const ORDER_STATUSES = ['open', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface Order {
  id: number;
  supplier: { id: number; name: string };
  amount: number;
  status: OrderStatus;
  order_date: string; // YYYY-MM-DD
  due_date: string;
  delivered_date: string | null;
}

// Columns for one order joined with its supplier. "o" is the orders row:
// the orders table in a SELECT, or the UPDATE's RETURNING set in a CTE.
export const ORDER_COLUMNS = `
  o.id, o.amount, o.status, o.order_date, o.due_date, o.delivered_date,
  s.id AS supplier_id, s.name AS supplier_name`;

export interface OrderRow extends Omit<Order, 'supplier'> {
  supplier_id: number;
  supplier_name: string;
}

export function toOrder({
  supplier_id,
  supplier_name,
  ...order
}: OrderRow): Order {
  return { ...order, supplier: { id: supplier_id, name: supplier_name } };
}
