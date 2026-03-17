# ORDERS SERVICE - NestJS Microservice

## Descripción

Este es un microservicio de órdenes que forma parte de una arquitectura de microservicios.
- **Gestiona**: Creación y cambio de estatus de órdenes
- **Comunica con**: NATS (Message Broker)
- **Base de datos**: PostgreSQL

---

## Diagrama Simplificado

```
┌──────────────┐
│    CLIENT    │
└──────┬───────┘
       │ REST API
       │
┌──────▼──────────────────┐
│   ORDERS SERVICE        │
│  - GET /orders          │
│  - POST /orders         │
│  - PATCH /orders/:id    │
└──────┬──────────────────┘
       │
       ├─► PostgreSQL (BD)
       │
       └─► NATS (Pub/Sub)
           ├─ Publica: orders.created
           ├─ Publica: orders.status-changed
           └─ Escucha: payments.confirmed
```

---

## ¿Qué implementar?

### 1. **Endpoints REST**
- `GET /orders` - Listar todas las órdenes
- `GET /orders/:id` - Obtener una orden específica
- `POST /orders` - Crear una nueva orden
- `PATCH /orders/:id/status` - Actualizar estatus de la orden

### 2. **Entidad Order**
```
Order {
  id: UUID
  clientId: UUID
  amount: number
  status: enum (PENDING, PAID, CANCELLED)
  createdAt: timestamp
  updatedAt: timestamp
}
```

### 3. **Eventos NATS que PUBLICAR**
- `orders.created` - Al crear una orden
- `orders.status-changed` - Al cambiar el estatus
- `orders.paid` - Al marcar como pagada

### 4. **Eventos NATS que ESCUCHAR**
- `payments.confirmed` - Para actualizar orden a PAID (opcional but nice to have)

---

## Estructura del Proyecto

```
orders-service/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── config/
│   │   ├── database.config.ts
│   │   ├── env.config.ts
│   │   └── nats.config.ts
│   └── modules/
│       └── orders/
│           ├── controllers/
│           │   └── orders.controller.ts
│           ├── services/
│           │   └── orders.service.ts
│           ├── entities/
│           │   └── order.entity.ts
│           ├── dto/
│           │   ├── create-order.dto.ts
│           │   └── update-order-status.dto.ts
│           └── orders.module.ts
├── docker-compose.yml
├── Dockerfile
├── package.json
└── tsconfig.json
```

---

## Configuración inicial

### Docker Compose (para desarrollo)
```yaml
version: '3.8'
services:
  nats:
    image: nats:latest
    ports:
      - "4222:4222"
      - "6222:6222"
      - "8222:8222"

  postgres:
    image: postgres:15
    environment:
      POSTGRES_DB: orders_db
      POSTGRES_USER: orders_user
      POSTGRES_PASSWORD: orders_password
    ports:
      - "5432:5432"
```

### Variables de entorno (.env)
```
DATABASE_URL=postgres://orders_user:orders_password@localhost:5432/orders_db
NATS_URL=nats://localhost:4222
PORT=3001
```

---

## Requisitos Técnicos

✅ NestJS con TypeORM
✅ PostgreSQL para persistencia
✅ NATS para publicar/suscribirse a eventos
✅ DTOs para validación de entrada
✅ Manejo de errores
✅ Logging

---

## Próximo paso

Comenzar implementación del `orders-service` con los endpoints y eventos NATS especificados arriba.


# NATS Server

docker run -d --name nats-main -p 4222:4222 -p 6222:6222 -p 8222:8222 nats
