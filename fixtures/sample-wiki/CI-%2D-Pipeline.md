# CI - Pipeline

The pipeline runs verify on every pull request.

```mermaid
graph LR
  A[PR] --> B[pnpm verify]
  B --> C[Build image]
  C --> D[Deploy dev]
```

- [x] Verify job
- [ ] Load test job
