import { IsNumber, IsOptional, IsPositive, IsString } from "class-validator";

export class OrderItemDto {
    @IsNumber()
    @IsPositive()
    productId: number;

    @IsNumber()
    @IsPositive()
    quantity: number;

    @IsNumber()
    @IsPositive()
    price: number;

    @IsString()
    @IsOptional()
    name?: string;
}