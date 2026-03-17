# Orders Management System

## Dev

Ver [2 – Implementación Técnica](#2--implementación-técnica) para los pasos completos de instalación y ejecución.

---

## 1 – Diseño Arquitectónico

### 1. Arquitectura de microservicios

El sistema se divide en cuatro servicios que corren con Docker Compose:

```
┌──────────────────────────────────────────────────────────┐
│                        Cliente HTTP                       │
└───────────────────────────┬──────────────────────────────┘
                            │ REST (port 3000)
                            ▼
┌──────────────────────────────────────────────────────────┐
│                     gateway-client                        │
│           NestJS HTTP (API Gateway)                       │
│   POST /api/orders                                        │
│   PATCH /api/orders/:id                                   │
│   POST /api/orders/:id/paid                               │
└───────────────────────────┬──────────────────────────────┘
                            │ NATS (request-reply + events)
                            ▼
┌──────────────────────────────────────────────────────────┐
│                      nats-server                          │
│            Message broker (port 4222)                     │
└───────────────────────────┬──────────────────────────────┘
                            │ NATS
                            ▼
┌──────────────────────────────────────────────────────────┐
│                    orders-service                         │
│           NestJS Microservice (NATS listener)             │
│   Patrones: create_order, update_order, paid_order        │
│   Eventos:  order_created, order_paid                     │
└───────────────────────────┬──────────────────────────────┘
                            │ TypeORM / TCP
                            ▼
┌──────────────────────────────────────────────────────────┐
│                       orders-db                           │
│              PostgreSQL 14.3 (port 5432)                  │
└──────────────────────────────────────────────────────────┘
```

- **`gateway-client`**: el API Gateway HTTP, único punto expuesto al exterior. Valida requests con `class-validator` y las envía al microservicio por NATS. No tiene acceso directo a la base de datos.
- **`orders-service`**: el microservicio como tal. Escucha mensajes NATS, contiene toda la lógica de negocio, se conecta a PostgreSQL con TypeORM y emite eventos cuando cambia el estado de una orden.
- **`nats-server`**: broker de mensajería sin estado, actúa como intermediario entre gateway y microservicio.
- **`orders-db`**: PostgreSQL dedicada exclusivamente al orders-service (cada servicio tiene su propia BD). El schema se inicializa con `init.sql`.

### 2. Comunicación entre servicios

Hay dos patrones de comunicación sobre NATS:

**Request-Reply (`natsClient.send`)** — el gateway manda un mensaje y espera la respuesta del microservicio. Se usa para las operaciones que necesitan devolver datos al cliente HTTP:

```
gateway → NATS → orders-service → (respuesta) → gateway → HTTP response
```

| Patrón NATS     | Endpoint HTTP           | Descripción                      |
|-----------------|-------------------------|----------------------------------|
| `create_order`  | `POST /api/orders`      | Crear nueva orden                |
| `update_order`  | `PATCH /api/orders/:id` | Cambiar estado de la orden       |
| `paid_order`    | `POST /api/orders/:id/paid` | Marcar orden como pagada     |

**Publish-Subscribe (`natsClient.emit`)** — el orders-service publica eventos al bus sin esperar respuesta. La idea es que a futuro otros servicios (notificaciones, auditoría, etc.) puedan reaccionar sin acoplar nada:

| Evento NATS     | Cuándo se emite                     |
|-----------------|-------------------------------------|
| `order_created` | Después de persistir una nueva orden |
| `order_paid`    | Después de marcar una orden como pagada |

Los errores de negocio se propagan con `RpcException`, y el gateway los convierte en respuestas HTTP con el código correcto mediante el `RpcCustomExceptionFilter`.

### 3. NATS

NATS es la **única vía de comunicación interna** entre gateway y microservicios. No hay llamadas HTTP directas entre ellos, lo cual trae varias ventajas:

- **Desacoplamiento**: el gateway no sabe ni la IP ni el puerto del orders-service—solo conoce los nombres de los patrones NATS.
- **Escalabilidad horizontal**: si se levantan varias instancias del orders-service, NATS distribuye los mensajes entre ellas automáticamente (queue groups).
- **Extensibilidad**: los eventos `order_created` y `order_paid` están disponibles para que cualquier servicio nuevo pueda suscribirse sin modificar el orders-service.

La configuración es con `ClientsModule.register` + `Transport.NATS`, y los servers vienen de variables de entorno, lo que permite apuntar a varios nodos NATS en producción sin cambios de código.

### 4. Consistencia de datos

Todas las escrituras (`createOrder`, `updateOrderStatus`, `markAsPaid`) van dentro de `dataSource.transaction()` de TypeORM. Si algo falla a mitad de camino, se hace rollback.

Los `order_items` y `shipping_address` se guardan como JSONB dentro de la tabla `orders` en vez de tener tablas separadas. La razón es que una orden debe ser un snapshot inmutable de lo que se pidió—si mañana cambia el precio de un producto en el catálogo, la orden original no se ve afectada. Además, esto evita joins innecesarios y transacciones distribuidas.

También hay **soft deletes** con `deleted_at` (importante para auditorías y reportes) y un **trigger** en PostgreSQL que actualiza `updated_at` automáticamente en cada UPDATE, sin depender del código de la aplicación.

Respecto a los eventos: `order_created` y `order_paid` se emiten con `natsClient.emit()` después del commit. Existe un edge case—si el proceso cae justo después del commit pero antes del emit, el evento se pierde (at-most-once). Para un entorno de producción real sería recomendable implementar un **Transactional Outbox**.

### 5. Manejo de fallos y reintentos

El `orders-service` no arranca hasta que la BD esté lista—`depends_on` con `condition: service_healthy` y `pg_isready` como healthcheck. Esto evita el clásico problema donde la app intenta conectarse antes de que Postgres esté operativo.

Cuando algo falla en el microservicio, se lanza `RpcException` con status y message tipados. Del lado del gateway, el `RpcCustomExceptionFilter` traduce eso a HTTP (404, 400, 500) sin exponer detalles internos al cliente.

La validación corre en las dos capas: tanto gateway como orders-service usan `ValidationPipe` con `whitelist` y `forbidNonWhitelisted`, así que los datos malformados se rechazan antes de llegar a la lógica de negocio.

Otro punto: `markOrderAsPaid` verifica que la orden no esté ya pagada antes de proceder, evitando procesamiento duplicado ante reintentos del cliente.

**Mejoras pendientes para producción:**
- Retry con backoff exponencial en el `ClientProxy` del gateway.
- Circuit breaker para dejar de enviar mensajes cuando el orders-service no responde.
- Migración a NATS JetStream con `durable consumers` para tener entrega at-least-once en los eventos.

### 6. Decisiones técnicas y por qué

- **Gateway como única entrada pública** — Todo pasa por el gateway: validación, transformación de errores, control de acceso. Los microservicios quedan aislados de internet, solo accesibles por NATS. Esto reduce la superficie de ataque.

- **`send()` para operaciones síncronas, `emit()` para eventos** — Las operaciones que necesitan devolver datos al cliente HTTP (crear, actualizar, pagar) usan `send()`. Los cambios de estado que generan efectos secundarios (`order_created`, `order_paid`) usan `emit()` porque no requieren respuesta y a futuro otros servicios pueden suscribirse sin modificar nada.

- **BD exclusiva por servicio** — Ningún otro servicio accede a la BD de órdenes. Esto permite evolucionar el schema de forma independiente sin romper otros servicios.

- **JSONB para items y dirección** — Se optó por denormalizar items y dirección dentro de la orden en lugar de tablas separadas. La orden debe funcionar como snapshot de lo que se pidió en ese momento, aunque después cambien los productos del catálogo.

- **Repository pattern + transacciones** — Toda escritura va en una transacción TypeORM. Si falla algo a medio camino, se hace rollback. La lógica de persistencia queda separada de la del servicio.

- **Healthcheck en Docker Compose** — `depends_on` + `pg_isready` para que el orders-service no intente conectarse a Postgres antes de que esté listo (el race condition clásico de containers).

- **Validación en dos capas** — El gateway valida para dar feedback rápido al cliente. El microservicio valida de forma independiente porque es el dueño del dominio y a futuro podría recibir mensajes de otras fuentes internas, no solo del gateway.

- **Eventos después del commit** — Los eventos se emiten solo después de que la transacción se guardó en BD. Nunca se notifica un estado que no se persistió. El trade-off es que si el proceso muere entre el commit y el emit, se pierde el evento (Transactional Outbox lo resolvería).

---

## 2 – Implementación Técnica

### Requisitos previos

- **Node.js** v21+ y **npm** (viene en la imagen Docker, no es necesario instalarlo localmente si se usa Docker)
- **Docker** y **Docker Compose**
- **Git**

### Estructura del proyecto

```
orders-microservices/
├── docker-compose.yml          # Orquestación de todos los servicios
├── .env.template               # Variables de entorno (plantilla)
├── gateway-client/             # API Gateway (NestJS HTTP)
│   ├── dockerfile
│   ├── src/
│   │   ├── main.ts             # Bootstrap HTTP + ValidationPipe + RpcExceptionFilter
│   │   ├── app.module.ts
│   │   ├── common/
│   │   │   ├── envs.ts         # Validación de env vars con Joi
│   │   │   └── exceptions/
│   │   │       └── rcp-custom-exception.filter.ts
│   │   ├── config/
│   │   │   └── services.ts     # Constante NATS_SERVICE
│   │   ├── orders/
│   │   │   ├── orders.controller.ts   # REST endpoints → NATS send
│   │   │   ├── orders.module.ts
│   │   │   ├── dtos/                  # Validación de entrada
│   │   │   └── enums/
│   │   └── transports/
│   │       └── nats.module.ts         # ClientsModule NATS
│   └── package.json
├── orders-service/             # Microservicio de órdenes (NestJS NATS)
│   ├── dockerfile
│   ├── sql/
│   │   └── init.sql            # Schema, índices, constraints y trigger
│   ├── src/
│   │   ├── main.ts             # Bootstrap microservicio NATS + ValidationPipe
│   │   ├── app.module.ts       # TypeOrmModule.forRoot (PostgreSQL)
│   │   ├── common/
│   │   │   └── envs.ts         # Validación de env vars con Joi
│   │   ├── config/
│   │   │   └── services.ts
│   │   ├── orders/
│   │   │   ├── orders.controller.ts   # @MessagePattern handlers
│   │   │   ├── orders.service.ts      # Lógica de negocio + emit eventos
│   │   │   ├── orders.module.ts
│   │   │   ├── dtos/                  # DTOs con class-validator
│   │   │   ├── entities/              # TypeORM entity (Order)
│   │   │   ├── enums/                 # OrderStatus enum
│   │   │   ├── interfaces/            # Tipado estricto
│   │   │   ├── repositories/          # Repository pattern con transacciones
│   │   └── transports/
│   │       └── nats.module.ts
│   └── package.json
```

### Pasos para levantar la aplicación

#### 1. Clonar el repositorio

```bash
git clone https://github.com/ArturoBal/orders-microservices
cd orders-microservices
```

#### 2. Crear los archivos de variables de entorno

Se necesitan **tres** archivos `.env` (raíz, gateway y orders-service). Copiar los templates:

```bash
# Raíz del proyecto (usado por docker-compose)
cp .env.template .env

# Gateway
cp gateway-client/.env.template gateway-client/.env

# Orders service
cp orders-service/.env.template orders-service/.env
```

Contenido del `.env` raíz (`.env.template`):

```env
# Orders Database
ORDERS_DB_HOST=orders-database
ORDERS_DB_PORT=5432
ORDERS_DB_USER=postgres
ORDERS_DB_PASSWORD=s3cr3tPassw0rd
ORDERS_DB_NAME=orders_db

# Gateway
GATEWAY_PORT=3000
NATS_SERVERS=nats://nats-server:4222

# Orders Service
ORDERS_SERVICE_PORT=3001
```

#### 3. Construir e iniciar todos los servicios

```bash
docker compose up --build
```

Esto levanta los cuatro contenedores:

| Servicio | Puerto expuesto | Descripción |
|----------|----------------|-------------|
| `nats-server` | 4222, 8222 | Broker NATS |
| `gateway-client` | 3000 | API Gateway HTTP |
| `orders-service` | — (solo NATS) | Microservicio de órdenes |
| `orders-db` | 5432 | PostgreSQL 14.3 |

El `orders-service` no arranca hasta que Postgres esté listo (`pg_isready` + `depends_on` con `condition: service_healthy`).

#### 4. Verificar que todo está corriendo

```bash
docker compose ps
```

La API queda disponible en `http://localhost:3000/api`.

### Microservicio orders-service

#### TypeScript estricto

El `tsconfig.json` tiene `strictNullChecks`, `noImplicitAny` y `forceConsistentCasingInFileNames` activados. Las interfaces y tipos están en `interfaces/` y `types/`.

#### Validación con class-validator

Los dos servicios llevan `ValidationPipe` global con `whitelist: true` y `forbidNonWhitelisted: true`. Los DTOs:

- `CreateOrderDto` — valida `customerId` (positivo), `items` (array de `OrderItemDto` con `@ValidateNested`), `shippingAddress` (`ShippingAddressDto`, `@MinLength` en cada campo).
- `UpdateOrderStatusDto` — valida `id` (positivo) + `status` (`@IsEnum(OrderStatus)`).
- `PaidOrderDto` — valida `id` (positivo).

#### Arquitectura modular

Cada dominio va en su propio módulo NestJS. `OrdersModule` importa `TypeOrmModule.forFeature([Order])` y `NatsModule`. El `NatsModule` encapsula la config de `ClientsModule` con transporte NATS y se exporta. `AppModule` conecta todo: `TypeOrmModule.forRoot()` para PostgreSQL y `OrdersModule`.

#### Repository pattern

`OrdersRepository` extiende `Repository<Order>` de TypeORM e inyecta `DataSource` para manejar transacciones explícitas:

- **`createOrder()`** — crea y persiste la orden dentro de una transacción.
- **`updateOrderStatus()`** — actualiza el estado y retorna la orden actualizada, dentro de transacción.
- **`markAsPaid()`** — actualiza estado a `PAID` y asigna `paidAt`, dentro de transacción.
- **`getOrderById()`** — consulta simple por ID.

#### Manejo de errores

El orders-service lanza `RpcException` con `{ message, status }` tipados. Del otro lado, el gateway tiene `RpcCustomExceptionFilter` que convierte esos errores RPC en respuestas HTTP con el código adecuado (404, 400, 500). Por ejemplo, si se intenta pagar una orden que ya está pagada, se devuelve `400 Bad Request` con `"Order is already paid"`.

#### Eventos NATS

El servicio emite dos eventos de dominio **después de persistir** la transacción en base de datos:

| Evento | Cuándo se emite | Datos |
|--------|----------------|-------|
| `order_created` | Después de `createOrder()` | Orden completa guardada |
| `order_paid` | Después de `markOrderAsPaid()` | Orden con `paidAt` y status `PAID` |

Son fire-and-forget con `natsClient.emit()` para no bloquear la respuesta al gateway.

#### Dockerfile

Los dos servicios comparten un Dockerfile similar, basado en `node:21-alpine3.19`:

```dockerfile
FROM node:21-alpine3.19
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build
EXPOSE 3001
CMD ["node", "dist/main"]
```

En desarrollo, el compose sobreescribe el CMD con `yarn start:dev` y monta `src/` como volumen para tener hot-reload.

#### docker-compose

El `docker-compose.yml` levanta todo:

- **`nats-server`** — `nats:latest`, puertos 4222 y 8222.
- **`gateway-client`** — build desde `./gateway-client`, puerto 3000, depende de `nats-server`.
- **`orders-service`** — build desde `./orders-service`, no expone puertos (solo escucha NATS), depende de `nats-server` y `orders-db`.
- **`orders-db`** — `postgres:14.3`, puerto 5432, healthcheck con `pg_isready`, volumen para `db_data` e `init.sql`.

### Base de datos

#### Script SQL (`init.sql`)

PostgreSQL ejecuta este script automáticamente al arrancar por primera vez (va montado en `/docker-entrypoint-initdb.d/`):

```sql
-- Tipo ENUM para estados de orden
DO $$ BEGIN
    CREATE TYPE order_status AS ENUM (
        'PENDING', 'CONFIRMED', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Tabla principal
CREATE TABLE IF NOT EXISTS orders (
    order_id         SERIAL          NOT NULL,
    customer_id      INT             NOT NULL,
    order_items      JSONB           NOT NULL DEFAULT '[]',
    order_status     order_status    NOT NULL DEFAULT 'PENDING',
    total_amount     NUMERIC(12, 2)  NOT NULL DEFAULT 0
                     CONSTRAINT chk_total_amount_positive CHECK (total_amount >= 0),
    shipping_address JSONB           NOT NULL,
    paid_at          TIMESTAMP       NULL,
    created_at       TIMESTAMP       NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMP       NOT NULL DEFAULT NOW(),
    deleted_at       TIMESTAMP       NULL,

    CONSTRAINT pk_orders PRIMARY KEY (order_id),
    CONSTRAINT chk_customer_id_positive CHECK (customer_id > 0)
);
```

#### Índices

```sql
-- Búsqueda por cliente
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders (customer_id);

-- Filtro por estado
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (order_status);

-- Índice parcial: solo órdenes no eliminadas (soft delete)
CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON orders (deleted_at) WHERE deleted_at IS NULL;

-- GIN para búsquedas dentro del JSONB de items
CREATE INDEX IF NOT EXISTS idx_orders_items_gin ON orders USING GIN (order_items);
```

#### Constraints

| Constraint | Tipo | Descripción |
|-----------|------|-------------|
| `pk_orders` | Primary Key | `order_id` auto-incremental |
| `chk_total_amount_positive` | Check | `total_amount >= 0` |
| `chk_customer_id_positive` | Check | `customer_id > 0` |
| `order_status` ENUM | Type constraint | Solo valores válidos del enum |
| `NOT NULL` | Not Null | Campos obligatorios: `customer_id`, `order_items`, `order_status`, `total_amount`, `shipping_address`, `created_at`, `updated_at` |

#### Trigger para `updated_at`

```sql
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON orders
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();
```

El `updated_at` se actualiza solo en cada UPDATE sin que la aplicación tenga que encargarse de eso.

#### Transacciones

Todo lo que escribe en BD pasa por `dataSource.transaction()` de TypeORM:

- `createOrder()` — crea y guarda la orden en una sola transacción.
- `updateOrderStatus()` — cambia el estado y devuelve la orden actualizada.
- `markAsPaid()` — pone el estado en `PAID`, asigna `paidAt` y devuelve el resultado. Todo atómico.

### Endpoints disponibles

| Método | Endpoint | Descripción | Body de ejemplo |
|--------|---------|-------------|-----------------|
| `POST` | `/api/orders` | Crear nueva orden | Ver abajo |
| `PATCH` | `/api/orders/:id` | Cambiar estado de la orden | `{ "status": "CONFIRMED" }` |
| `POST` | `/api/orders/:id/paid` | Marcar orden como pagada | — |

**Ejemplo de creación de orden:**

```json
{
  "customerId": 1,
  "items": [
    {
      "productId": 101,
      "quantity": 2,
      "price": 29.99,
      "name": "Widget A"
    },
    {
      "productId": 205,
      "quantity": 1,
      "price": 49.99
    }
  ],
  "shippingAddress": {
    "street": "Av. Insurgentes Sur 1602",
    "city": "Ciudad de México",
    "state": "CDMX",
    "zipCode": "03940",
    "country": "México"
  }
}
```

**Estados válidos del enum `OrderStatus`:**

`PENDING` | `CONFIRMED` | `PAID` | `SHIPPED` | `DELIVERED` | `CANCELLED`

---

## 3 – SQL Avanzado

### 1. Total de órdenes por día

```sql
SELECT DATE(created_at) AS day, COUNT(*) AS total_orders
FROM orders
WHERE deleted_at IS NULL
GROUP BY DATE(created_at)
ORDER BY day DESC;
```

### 2. Total facturado por día

```sql
SELECT DATE(created_at) AS day, SUM(total_amount) AS total_billed, COUNT(*) AS total_orders
FROM orders
WHERE deleted_at IS NULL
GROUP BY DATE(created_at)
ORDER BY day DESC;
```

### 3. Query optimizada para órdenes pagadas en un rango de fechas

Esta query obtiene las órdenes pagadas en Q1 2026:

```sql
SELECT order_id, customer_id, total_amount, paid_at
FROM orders
WHERE order_status = 'PAID'
AND paid_at BETWEEN '2026-01-01' AND '2026-03-31'
AND deleted_at IS NULL
ORDER BY paid_at DESC;
```

Para mejorar el rendimiento, se acompaña con un índice parcial:

```sql
CREATE INDEX IF NOT EXISTS idx_orders_paid_at
ON orders (paid_at)
WHERE order_status = 'PAID' AND deleted_at IS NULL;
```

### 4. Índices y por qué

| Índice | Columna(s) | Justificación |
|--------|-----------|---------------|
| `idx_orders_customer_id` | `customer_id` | Para buscar todas las órdenes de un cliente sin full scan |
| `idx_orders_status` | `order_status` | Filtro rápido por estado |
| `idx_orders_deleted_at` | `deleted_at WHERE NULL` | Índice parcial, solo indexa las órdenes que no están borradas |
| `idx_orders_items_gin` | `order_items` (JSONB) | GIN para buscar dentro del JSONB (ej: por `productId`) |
| `idx_orders_paid_at` | `paid_at WHERE PAID` | Índice parcial para reportes de cobros por rango de fechas |

### 5. PostgreSQL vs SQL Server

Las diferencias más relevantes para este proyecto:

| Aspecto | PostgreSQL | SQL Server |
|---------|-----------|------------|
| Tipos avanzados | JSONB, arrays, tipos personalizados (`ENUM`, `DOMAIN`) | JSON limitado (no binario), sin arrays nativos |
| Extensibilidad | Extensions (PostGIS, pg_trgm, etc.) | Limitado a lo que provee Microsoft |
| Full-text search | `tsvector` / `tsquery` integrado | `FULLTEXT` integrado pero con diferente sintaxis |
| Transacciones DDL | DDL es transaccional (rollback de `CREATE TABLE`) | DDL mayormente no transaccional |
| Índices parciales | Soportado nativamente (`WHERE` en `CREATE INDEX`) | No soportado |
| `UPSERT` | `INSERT ... ON CONFLICT DO UPDATE` | `MERGE` (más verboso) |
| Esquemas | Multi-schema por base de datos | Multi-schema por base de datos (similar) |
| Hosting cloud | AWS RDS/Aurora, GCP Cloud SQL, Supabase, Neon | Azure SQL, AWS RDS para SQL Server |

---

## 4 – Debugging y Linux

### 1. Diagnóstico en producción

Comandos básicos cuando algo falla:

```bash
# CPU y procesos más pesados
top -c
htop
ps aux --sort=-%cpu | head -20

# Uso de red y conexiones
ss -tulnp
netstat -an | grep :5432 | wc -l   # conexiones activas a Postgres

# Logs del sistema
journalctl -u orders-service --since "10 minutes ago"
dmesg | tail -50

# I/O de disco
iostat -xz 1
iotop
```

### 2. Ver consumo de memoria

```bash
# Resumen general
free -h

# Por proceso
ps aux --sort=-%mem | head -20

# Detalle de un proceso Node específico (reemplazar PID)
cat /proc/<PID>/status | grep -i vm

# Dentro de Docker
docker stats --no-stream
docker stats orders-service
```

### 3. Encontrar memory leaks en Node.js

Lo más directo es levantar la app con `--inspect` y usar Chrome DevTools para comparar heap snapshots:

```bash
# Generar heap snapshot desde la app (requiere --inspect)
node --inspect dist/main.js
# Conectar Chrome DevTools en chrome://inspect y tomar heap snapshots comparativos

# Desde código: ver métricas de heap
node -e "console.log(process.memoryUsage())"

# Con clínica.js (buena herramienta para esto)
npx clinic doctor -- node dist/main.js
npx clinic heapprofiler -- node dist/main.js
```

### 4. Debug de Docker

Comandos útiles cuando algo no funciona en los contenedores:

```bash
# Ver logs en tiempo real
docker compose logs -f orders-service
docker compose logs -f orders-db

# Inspeccionar un contenedor
docker inspect orders-database

# Entrar al contenedor para debug
docker exec -it orders-database psql -U postgres -d orders_db

# Ver uso de recursos
docker stats

# Verificar healthcheck
docker inspect --format='{{json .State.Health}}' orders-database | jq

# Reconstruir desde cero
docker compose down -v
docker compose up --build
```

### 5. Mensajes duplicados en NATS

Con NATS JetStream la entrega es **at-least-once**, lo que significa que un mensaje puede llegar más de una vez. Para evitar procesamiento duplicado:

1. **Dedup en JetStream**: configurar `Nats-Msg-Id` único por mensaje; JetStream deduplica dentro de una ventana de tiempo configurable.
2. **Consumers idempotentes**: guardar en BD el `messageId` ya procesado (tabla `processed_events`). Antes de procesar, verificar si ya pasó.
3. **Durable consumers**: con `durable name` el consumer recuerda hasta dónde llegó y no reprocesa tras un reinicio.
4. **Transacción atómica**: procesar el mensaje y marcarlo como procesado en la misma transacción de BD.

```typescript
// Ejemplo conceptual de idempotencia
async handleOrderCreated(msg: NatsMsg) {
  const msgId = msg.headers?.get('Nats-Msg-Id');
  const alreadyProcessed = await this.eventsRepo.exists(msgId);
  if (alreadyProcessed) return msg.ack();

  await this.dataSource.transaction(async (manager) => {
    await this.processEvent(manager, msg.data);
    await manager.save(ProcessedEvent, { id: msgId });
  });
  msg.ack();
}
```

---

## PARTE 5 – TypeScript Avanzado

### 1. `interface` vs `type`

`interface` soporta declaration merging (si se declaran dos veces con el mismo nombre, se fusionan) y es ideal para definir contratos de objetos. `type` es más flexible: puede representar uniones (`string | number`), tuplas y tipos utilitarios, pero no se extiende por merging.

En la práctica, `interface` para shapes de objetos y `type` cuando se necesitan uniones o algo más complejo.

### 2. `unknown` vs `any`

`any` le dice a TypeScript "no revises nada". Es útil como escape hatch pero se pierde toda la seguridad de tipos.

`unknown` es la alternativa segura: también acepta cualquier valor, pero no permite operar sobre él hasta hacer un type guard. Si no se sabe qué tipo viene, es preferible `unknown` y hacer narrowing después.

### 3. `never`

Es el tipo de algo que nunca va a pasar. Se ve en dos contextos principales:

- Funciones que nunca retornan (lanzan excepción o loop infinito): `function fail(): never { throw new Error(); }`
- **Exhaustive checks**: fuerza en compilación que se manejen todos los casos de un union type. Si falta un caso, TypeScript da error.

### 4. Tipo genérico para propiedades opcionales

Es básicamente reimplementar `Partial<T>`:

```typescript
// Equivalente al utility type nativo Partial<T>, implementado manualmente:
type MyPartial<T> = {
  [K in keyof T]?: T[K];
};

// Deep partial (recursivo):
type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

// Uso:
type PartialOrder = MyPartial<CreateOrderDto>;
// Todas las propiedades de CreateOrderDto son ahora opcionales
```

### 5. Tipado estructural

TypeScript usa **structural typing** (o duck typing): si dos tipos tienen la misma forma, son compatibles. No importa cómo se llamen ni dónde se declararon.

```typescript
interface Point2D { x: number; y: number; }
interface Coordinate { x: number; y: number; }

const p: Point2D = { x: 1, y: 2 };
const c: Coordinate = p;
```

### 6. Prevenir mutaciones accidentales

Varias estrategias:

```typescript
// readonly en propiedades
interface Order {
  readonly id: number;
  readonly createdAt: Date;
}

// Readonly<T> utility type
const order: Readonly<CreateOrderDto> = { ... };

// Arrays inmutables
const statuses: readonly OrderStatus[] = [OrderStatus.PENDING, OrderStatus.PAID];
// equivalente: ReadonlyArray<OrderStatus>

// as const para literales
const VALID_STATUSES = ['PENDING', 'PAID'] as const;
// tipo inferido: readonly ["PENDING", "PAID"]

// Object.freeze en runtime (complementa readonly en compilación)
const config = Object.freeze({ retries: 3, timeout: 5000 });
```

---

## Preguntas de Seniority

### 1. Observabilidad en microservicios

Se divide en tres ejes: **logs, métricas y trazas**.

Los logs van estructurados en JSON y centralizados (ELK, Loki + Grafana, etc). Lo clave es que cada log incluya un `traceId` para poder seguir el flujo de una request entre servicios. Las métricas se exponen con `prom-client` en `/metrics`. Y para las trazas se usa OpenTelemetry, propagando el `traceId` en headers de NATS y HTTP.

### 2. Métricas que vale la pena monitorear

- **Latencia p95/p99** por endpoint — la mediana esconde problemas, los percentiles altos no.
- **Error rate** (4xx/5xx) por servicio — alerta temprana cuando algo empieza a fallar.
- **Throughput** (req/s, mensajes/s) — para dimensionamiento y detección de picos.
- **CPU y memoria** por contenedor — para anticipar OOM kills y throttling.
- **Lag de consumers NATS** / tamaño de colas — si un consumer se atrasa mucho, hay backpressure.
- **Pool de conexiones DB** (activas/idle/waiting) — si se agotan, todo se frena.
- **Duración de transacciones DB** — queries lentas o locks.

### 3. Logging distribuido

La idea es sencilla: cuando llega un request al gateway, se genera un `traceId` (UUID v4) y se propaga en cada mensaje NATS y header HTTP. Cada servicio incluye ese `traceId` en todos sus logs. Después, en Loki o ELK, se filtra por `traceId` para ver todo el recorrido de esa request a través de los servicios.

### 4. Retry con backoff exponencial

El backoff exponencial evita martillar un servicio que ya está caído: los reintentos se espacian cada vez más (1s, 2s, 4s, 8s...) y se agrega jitter aleatorio para que no todos los clientes reintenten al mismo tiempo (thundering herd).

En NATS JetStream se configura directo en la `ConsumerConfig` con `max_deliver` y `ack_wait`.

### 5. Dead Letter Queues (DLQ) en NATS

Una DLQ es donde van a parar los mensajes que fallaron todos sus reintentos, para análisis posterior sin perder datos.

Con **NATS JetStream** funciona así:
1. Se configura el stream principal (`ORDERS`) con `max_deliver: 5`.
2. Cuando un mensaje supera los 5 intentos, JetStream lanza un advisory a `$JS.EVENT.ADVISORY.CONSUMER.MAX_DELIVERIES.*`.
3. Un segundo stream (`ORDERS_DLQ`) captura esos advisories, o alternativamente se republica el mensaje al DLQ desde el consumer antes de hacer `term()`.