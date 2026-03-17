import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { OrdersRepository } from './repositories/order.repository';
import { CreateOrderDto } from './dtos/create-order.dto';
import { UpdateOrderStatusDto } from './dtos/update-order-status.dto';
import { OrderItem } from './interfaces/order-items.interface';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { NATS_SERVICE } from '../config/services';
import { OrderStatus } from './enums/order-status.enum';

@Injectable()
export class OrdersService {
  constructor(
    private readonly orderRepository: OrdersRepository,
    @Inject(NATS_SERVICE) private readonly natsClient: ClientProxy,
  ) { }

  async createOrder(createOrderDto: CreateOrderDto) {
    try {
      const { ...orderData } = createOrderDto;

      const totalAmount = this.calculateTotalAmount(orderData.items);

      const savedOrder = await this.orderRepository.createOrder({ ...orderData, totalAmount });

      this.natsClient.emit('order_created', savedOrder);

      return savedOrder;
    } catch (error) {
      if (error instanceof RpcException) throw error;
      throw new RpcException({ message: 'Failed to create order', status: HttpStatus.INTERNAL_SERVER_ERROR });
    }
  }

  async updateOrderStatus(updateOrderStatusDto: UpdateOrderStatusDto) {
    const { id, status } = updateOrderStatusDto;

    const order = await this.orderRepository.getOrderById(id);

    if (!order) {
      throw new RpcException({ message: `Order with id ${id} not found`, status: HttpStatus.NOT_FOUND });
    }

    return await this.orderRepository.updateOrderStatus(id, status);
  }

  async markOrderAsPaid(id: number) {
    const order = await this.orderRepository.getOrderById(id);

    if (!order) {
      throw new RpcException({ message: `Order with id ${id} not found`, status: HttpStatus.NOT_FOUND });
    }

    if (order.status === OrderStatus.PAID) {
      throw new RpcException({ message: `Order is already paid`, status: HttpStatus.BAD_REQUEST });
    }

    const paidOrder = await this.orderRepository.markAsPaid(id);

    this.natsClient.emit('order_paid', paidOrder);

    return paidOrder;
  }

  private calculateTotalAmount(items: OrderItem[]): number {
    return items.reduce((total, item) => {
      return total + item.price * item.quantity;
    }, 0);
  }
}
