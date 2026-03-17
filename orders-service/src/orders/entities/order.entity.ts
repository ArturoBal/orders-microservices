import { Column, CreateDateColumn, DeleteDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";
import { OrderStatus } from "../enums/order-status.enum";
import type { OrderShipping } from "../interfaces/order-shipping.interface";
import { OrderItem } from "../interfaces/order-items.interface";

@Entity('orders')
export class Order {
    @PrimaryGeneratedColumn('increment', { type: 'int', name: 'order_id' })
    id: number;

    @Column({
        type: 'int',
        name: 'customer_id'
    })
    @Index()
    customerId: number;

    @Column({
        type: 'jsonb',
        name: 'order_items',
        default: []
    })
    items: OrderItem[];

    @Column({
        type: 'enum',
        name: 'order_status',
        enum: OrderStatus,
        default: OrderStatus.PENDING,
    })
    @Index()
    status: OrderStatus;

    @Column({
        type: 'decimal',
        name: 'total_amount',
        precision: 12,
        scale: 2,
        default: 0,
    })
    totalAmount: number;

    @Column({
        type: 'jsonb',
        name: 'shipping_address',
    })
    shippingAddress: OrderShipping;

    @Column({
        type: 'timestamp',
        name: 'paid_at',
        nullable: true
    })
    paidAt: Date;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;

    @DeleteDateColumn({ name: 'deleted_at' })
    deletedAt: Date;
}
