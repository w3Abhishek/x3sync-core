<div align="center">

<img src="https://img.shields.io/badge/X3Sync-Federated%20Storage-6366f1?style=for-the-badge&logo=cloudflarepages&logoColor=white" alt="X3Sync" />

<br />
<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)](LICENSE)
[![Built on Cloudflare Workers](https://img.shields.io/badge/Runtime-Cloudflare%20Workers-f97316?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Database: Neon](https://img.shields.io/badge/DB-Neon%20Postgres-3b82f6?style=flat-square&logo=postgresql&logoColor=white)](https://neon.tech/)
[![Auth: Clerk](https://img.shields.io/badge/Auth-Clerk-6366f1?style=flat-square)](https://clerk.dev/)
[![Encryption: AES-256-GCM](https://img.shields.io/badge/Encryption-AES--256--GCM-ef4444?style=flat-square&logo=gnuprivacyguard&logoColor=white)](#)
[![Status: Research PoC](https://img.shields.io/badge/Status-Research%20PoC-f59e0b?style=flat-square)](#)

<br />

**Federated free-tier cloud storage aggregation with zero-knowledge encryption.**

*Chunk. Encrypt. Distribute. Own your data.*

</div>

---

## Overview

X3Sync aggregates multiple free cloud storage providers — Google Drive, Dropbox, and Koofr — into a single unified virtual filesystem. Files are chunked, compressed with `zstd`, and encrypted client-side with AES-256-GCM before distribution across providers. No provider ever sees plaintext.

This is a research proof-of-concept exploring the viability of federated, zero-knowledge storage at the edge.

---

## Architecture

```
Client
  │
  │  chunk → compress (zstd) → encrypt (AES-256-GCM)
  │
  ▼
Cloudflare Worker  ──────────────────────────────────────────┐
  │                                                          │
  ├── Neon Postgres (metadata, chunk manifests, host_meta)   │
  │                                                          │
  └── Provider Router                                        │
        ├── Google Drive                                     │
        ├── Dropbox                                          │
        └── Koofr                                            │
```

### Download Modes

X3Sync supports two download modes designed for distinct threat models:

| Mode | Decryption Location | Use Case |
|---|---|---|
| **Sovereign** | Client-side | Maximum trust boundary. Ciphertext streams from providers → edge → client. Client decrypts locally. |
| **Edge** | Worker (ephemeral X25519 key exchange) | Convenience mode. Worker decrypts and streams plaintext. Suitable when trusting the edge. |

---

## Stack

| Layer | Technology |
|---|---|
| Runtime | Cloudflare Workers |
| Database | Neon (serverless Postgres) |
| Auth | Clerk |
| Encryption | AES-256-GCM (client-side) |
| Key Exchange | X25519 (Edge mode) |
| Compression | zstd |
| Providers | Google Drive, Dropbox, Koofr |

---

## Getting Started

### Prerequisites

- Node.js & npm
- Cloudflare [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/)
- [Neon](https://neon.tech/) database
- [Clerk](https://clerk.dev/) account
- OAuth apps configured for Google Drive, Dropbox, and Koofr

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Secrets

Set the following secrets via Wrangler:

```bash
wrangler secret put CLERK_SECRET_KEY
wrangler secret put NEON_DATABASE_URL
wrangler secret put TOKEN_ENCRYPTION_KEY

# Google Drive
wrangler secret put GDRIVE_CLIENT_ID
wrangler secret put GDRIVE_CLIENT_SECRET

# Dropbox
wrangler secret put DROPBOX_CLIENT_ID
wrangler secret put DROPBOX_CLIENT_SECRET

# Koofr
wrangler secret put KOOFR_CLIENT_ID
wrangler secret put KOOFR_CLIENT_SECRET
```

> The Clerk publishable key is set in `wrangler.toml` under `[vars]`.

### 3. Initialize Database

Run the schema against your Neon database:

```bash
psql $NEON_DATABASE_URL -f schema.sql
```

### 4. Run Locally

```bash
npm run dev
```

### 5. Deploy

```bash
npm run deploy
```

---

## Adding a Provider

The provider system is modular. To add a new provider:

1. **Implement the interface** — create a new directory under `src/providers/` (e.g., `src/providers/onedrive/`) and implement the `ProviderModule` interface defined in `src/providers/types.ts`.

2. **Register it** — add your module to `src/providers/registry.ts`.

3. **Add metadata** — insert an entry into the `host_meta` table in the database.

```
src/providers/
├── types.ts          ← ProviderModule interface
├── registry.ts       ← provider registration
├── gdrive/
├── dropbox/
└── koofr/
```

---

## Security Model

- All encryption and decryption in **Sovereign Mode** happens exclusively on the client. The worker is a dumb relay.
- In **Edge Mode**, decryption uses an ephemeral X25519 key exchange. No long-lived keys are stored on the worker.
- OAuth tokens are encrypted at rest using `TOKEN_ENCRYPTION_KEY` before storage in Neon.
- Chunk manifests are stored in Postgres; providers only ever hold opaque encrypted blobs.

---

## Research Context

This project is a proof-of-concept exploring:

- Commutative storage models across heterogeneous providers
- Zero-knowledge architectures on stateless edge runtimes
- Content-adaptive chunking strategies for free-tier API limits
- Dual-mode decryption under different trust assumptions

---

<div align="center">

Built by [@w3Abhishek](https://github.com/vaultdmn) · [vrma.dev](https://vrma.dev)

</div>
