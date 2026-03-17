import { Controller, Post, Body, Patch, Param, Inject, ParseIntPipe } from '@nestjs/common';
import { CreateOrderDto } from './dtos/create-order.dto';
import { NATS_SERVICE } from 'src/config/services';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { UpdateOrderStatusDto } from './dtos/update-order-status.dto';

@Controller('orders')
export class OrdersController {
  constructor(
    @Inject(NATS_SERVICE) private readonly natsClient: ClientProxy
  ) { }

  @Post()
  async createOrder(@Body() createOrderDto: CreateOrderDto) {
    try {
      return await firstValueFrom(
        this.natsClient.send('create_order', createOrderDto)
      );
    } catch (error) {
      throw new RpcException(error);
    }
  }

  @Patch(':id')
  async updateOrderStatus(@Param('id', ParseIntPipe) id: number, @Body() updateOrderStatusDto: UpdateOrderStatusDto) {
    try {
      return await firstValueFrom(
        this.natsClient.send('update_order', { id, ...updateOrderStatusDto })
      );
    } catch (error) {
      throw new RpcException(error);
    }
  }

  @Post(':id/paid')
  async markOrderAsPaid(@Param('id', ParseIntPipe) id: number) {
    try {
      return await firstValueFrom(
        this.natsClient.send('paid_order', { id })
      );
    } catch (error) {
      throw new RpcException(error);
    }
  }
}
