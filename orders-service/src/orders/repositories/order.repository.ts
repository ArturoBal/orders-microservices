import { DataSource, Repository } from "typeorm";
import { Injectable } from "@nestjs/common";
import { Order } from "../entities/order.entity";
import { CreateOrder } from "../interfaces/create-order.interface";
import { OrderStatus } from "../enums/order-status.enum";

@Injectable()
export class OrdersRepository extends Repository<Order> {
  constructor(
    private dataSource: DataSource
  ) {
    super(Order, dataSource.createEntityManager());
  }

  async createOrder(order: CreateOrder): Promise<Order> {
    return this.dataSource.transaction(async (manager) => {
      const buildOrder = manager.create(Order, order);
      return manager.save(Order, buildOrder);
    });
  }

  getOrderById(id: number): Promise<Order | null> {
    return this.findOne({ where: { id } });
  }

  async updateOrderStatus(id: number, status: OrderStatus): Promise<Order> {
    return this.dataSource.transaction(async (manager) => {
      await manager.update(Order, id, { status });
      return manager.findOneOrFail(Order, { where: { id } });
    });
  }

  async markAsPaid(id: number): Promise<Order> {
    return this.dataSource.transaction(async (manager) => {
      await manager.update(Order, id, {
        status: OrderStatus.PAID,
        paidAt: new Date(),
      });
      return manager.findOneOrFail(Order, { where: { id } });
    });
  }
}
