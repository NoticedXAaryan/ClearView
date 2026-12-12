# When an order does not load

| Order | What happens |
|---|---|
| 24 | Loads normally |
| 25 | Answers after a delay |
| 26 | The service answers 503 |
| 27 | The service answers 403 |
| 28 | The status has the wrong type |

Start with `services/orders/src/handler.js`.
