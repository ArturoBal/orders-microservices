
# Gateway Client (API Gateway)

Este servicio es el punto de entrada HTTP del sistema. Expone los endpoints REST y reenvía las solicitudes al microservicio de órdenes usando NATS.

- Valida las peticiones con `class-validator`.
- No accede directamente a la base de datos.
- Convierte errores de negocio en respuestas HTTP usando `RpcCustomExceptionFilter`.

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

La configuración de NATS y puertos se define en `.env`. Consulta el README principal para detalles completos y endpoints disponibles.
