DO $$ BEGIN
    CREATE TYPE order_status AS ENUM (
        'PENDING',
        'CONFIRMED',
        'PAID',
        'SHIPPED',
        'DELIVERED',
        'CANCELLED'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS orders (
    order_id     SERIAL          NOT NULL,
    customer_id  INT             NOT NULL,
    order_items  JSONB           NOT NULL DEFAULT '[]',
    order_status order_status    NOT NULL DEFAULT 'PENDING',
    total_amount NUMERIC(12, 2)  NOT NULL DEFAULT 0
                                 CONSTRAINT chk_total_amount_positive CHECK (total_amount >= 0),
    shipping_address JSONB       NOT NULL,
    paid_at      TIMESTAMP       NULL,
    created_at   TIMESTAMP       NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMP       NOT NULL DEFAULT NOW(),
    deleted_at   TIMESTAMP       NULL,

    CONSTRAINT pk_orders PRIMARY KEY (order_id),
    CONSTRAINT chk_customer_id_positive CHECK (customer_id > 0)
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_id
    ON orders (customer_id);

CREATE INDEX IF NOT EXISTS idx_orders_status
    ON orders (order_status);

CREATE INDEX IF NOT EXISTS idx_orders_deleted_at
    ON orders (deleted_at)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_items_gin
    ON orders USING GIN (order_items);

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
