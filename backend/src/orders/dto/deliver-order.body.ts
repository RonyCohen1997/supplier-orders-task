import { IsISO8601, Matches } from 'class-validator';

// POST /api/orders/:id/deliver  { "delivered_date": "2026-12-01" }
export class DeliverOrderBody {
  // Exactly YYYY-MM-DD (no time part, no 15/08/2026)...
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'delivered_date must be a date in YYYY-MM-DD format',
  })
  // ...and a real calendar day: 2026-06-31 and 2026-02-29 are rejected.
  @IsISO8601(
    { strict: true },
    { message: 'delivered_date must be a real calendar date' },
  )
  delivered_date: string;
}
