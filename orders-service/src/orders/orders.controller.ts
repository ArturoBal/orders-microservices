import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dtos/create-order.dto';
import { PaidOrderDto } from './dtos/paid-order.dto';
import { UpdateOrderStatusDto } from './dtos/update-order-status.dto';

@Controller()
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) { }

  @MessagePattern('create_order')
  createOrder(@Payload() createOrderDto: CreateOrderDto) {
    return this.ordersService.createOrder(createOrderDto);
  }

  @MessagePattern('update_order')
  updateOrderStatus(@Payload() updateOrderStatusDto: UpdateOrderStatusDto) {
    return this.ordersService.updateOrderStatus(updateOrderStatusDto);
  }

  @MessagePattern('paid_order')
  markAsPaid(@Payload() paidOrderDto: PaidOrderDto) {
    return this.ordersService.markOrderAsPaid(paidOrderDto.id);
  }
}
