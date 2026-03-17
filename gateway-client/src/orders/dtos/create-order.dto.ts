import { IsArray, IsBoolean, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { OrderItemDto } from "./order-item.dto";
import { ShippingAddressDto } from "./order-shipping-address.dto";

export class CreateOrderDto {
    @IsNumber()
    @IsPositive()
    customerId: number;

    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => OrderItemDto)
    @IsNotEmpty()
    items: OrderItemDto[];

    @ValidateNested()
    @Type(() => ShippingAddressDto)
    @IsNotEmpty()
    shippingAddress: ShippingAddressDto;

    @IsString()
    @IsOptional()
    externalId?: string;
}
