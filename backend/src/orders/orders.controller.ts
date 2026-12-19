import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { DeliverOrderBody } from './dto/deliver-order.body.js';
import { ListOrdersQuery } from './dto/list-orders.query.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@Query() query: ListOrdersQuery) {
    return this.orders.list(query);
  }

  // 200, not 201: this changes an existing order, it creates nothing.
  @Post(':id/deliver')
  @HttpCode(200)
  deliver(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: DeliverOrderBody,
  ) {
    return this.orders.deliver(id, body.delivered_date);
  }
}
