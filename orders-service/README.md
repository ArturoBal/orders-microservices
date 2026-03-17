# Orders Service (Microservicio de Órdenes)

Este servicio implementa la lógica de negocio y persistencia de órdenes. Se comunica exclusivamente por NATS y utiliza PostgreSQL como base de datos.

- Escucha mensajes NATS para crear, actualizar y marcar órdenes como pagadas.
- Emite eventos de dominio (`order_created`, `order_paid`) tras cada cambio relevante.
- Usa transacciones y validación estricta con TypeORM y `class-validator`.

## Comandos útiles

```bash
# Instalar dependencias
yarn install

# Levantar en desarrollo (hot reload)
yarn start:dev

# Compilar y ejecutar en producción
yarn build
yarn start:prod
```

La configuración de NATS, base de datos y puertos se define en `.env`. Consulta el README principal para detalles completos, estructura de la base de datos y ejemplos de endpoints.