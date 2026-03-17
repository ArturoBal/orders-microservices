import { IsNumber, IsPositive } from 'class-validator';

export class PaidOrderDto {
  @IsNumber()
  @IsPositive()
  id: number;
}
