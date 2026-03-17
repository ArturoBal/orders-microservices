import { IsNotEmpty, IsString, Min, MinLength } from "class-validator";

export class ShippingAddressDto {
    @IsString()
    @IsNotEmpty()
    @MinLength(5)
    street: string;

    @IsString()
    @IsNotEmpty()
    @MinLength(2)
    city: string;

    @IsString()
    @IsNotEmpty()
    @MinLength(2)
    state: string;

    @IsString()
    @IsNotEmpty()
    @MinLength(3)
    zipCode: string;

    @IsString()
    @IsNotEmpty()
    @MinLength(2)
    country: string;
}