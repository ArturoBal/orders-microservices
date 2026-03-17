
import { IsEnum, IsNotEmpty, IsNumber, IsPositive } from 'class-validator';
import { OrderStatus } from '../enums/order-status.enum';

export class UpdateOrderStatusDto {
  @IsNumber()
  @IsPositive()
  id: number;

  @IsEnum(OrderStatus)
  @IsNotEmpty()
  status: OrderStatus;
}
