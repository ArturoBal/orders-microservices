import { Module } from '@nestjs/common';
import { OrdersModule } from './orders/orders.module';
import { envs } from './common/envs';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: envs.database.host,
      port: envs.database.port,
      database: envs.database.name,
      username: envs.database.username,
      password: envs.database.password,
      autoLoadEntities: true,
      synchronize: false,
    }),
    OrdersModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule { }
