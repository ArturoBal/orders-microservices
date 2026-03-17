import { OrderItem } from './order-items.interface';
import { OrderShipping } from './order-shipping.interface';

export interface CreateOrder {
    totalAmount: number;
    customerId: number;
    items: OrderItem[];
    shippingAddress: OrderShipping;
}