# Architecture Overview

[[_TOC_]]

People and agents enter through different front doors, but every write passes
through the same shared rules and one storage layer.

::: mermaid
graph TB
  W[Web app] --> C[core]
  C --> S[storage]
  S --> G[GitHub]
  L[CLI] --> C
:::

![Repo layout](/.attachments/diagram-1.png)
