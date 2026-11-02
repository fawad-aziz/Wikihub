---
title: Orders API
apis: /v1/orders
---
# Orders API

The `GET /v1/orders/{id}` endpoint returns a single order.
Use `POST /v1/orders` to create. Prose decoy: GET /v1/orders

## Errors

`ERR_SESSION_EXPIRED` is returned when the session lapses.
Prose decoy: ERR_TIMEOUT must not count.

## Configuration

Set `orders.batch.size` and `ORDERS_MAX_BATCH`.
Prose decoy: orders.batch.size alone does not count.