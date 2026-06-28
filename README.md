# X3Sync

Federated free-tier cloud storage aggregation platform with zero-knowledge encryption.
Research Proof-of-Concept.

## Architecture
X3Sync aggregates multiple free cloud storage providers (Google Drive, Dropbox, Box) into a single unified virtual storage system. Files are chunked, compressed (zstd), and encrypted (AES-GCM) client-side before being distributed across providers.

The system supports two download modes based on distinct threat models:
1. **Sovereign Mode**: Client handles decryption and decompression. Ciphertext is streamed from providers through the edge to the client.
2. **Edge Mode**: Worker node handles decryption (via ephemeral X25519 key exchange) and streams plaintext to the client.

## Setup Instructions

### 1. Prerequisites
- Node.js & npm
- Cloudflare Wrangler CLI (`npm install -g wrangler`)
- Neon Database account
- Clerk account
- OAuth apps configured for Google Drive, Dropbox, and Box.

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Variables
You need to set up the following secrets in Cloudflare Workers using Wrangler:

```bash
wrangler secret put CLERK_SECRET_KEY
wrangler secret put NEON_DATABASE_URL
wrangler secret put TOKEN_ENCRYPTION_KEY
wrangler secret put GDRIVE_CLIENT_ID
wrangler secret put GDRIVE_CLIENT_SECRET
wrangler secret put DROPBOX_CLIENT_ID
wrangler secret put DROPBOX_CLIENT_SECRET
wrangler secret put BOX_CLIENT_ID
wrangler secret put BOX_CLIENT_SECRET
```

The Clerk publishable key is set in `wrangler.toml` under `[vars]`.

### 4. Database Schema
Run the SQL queries in `schema.sql` against your Neon Postgres database.

### 5. Running Locally
```bash
npm run dev
```

### 6. Deployment
```bash
npm run deploy
```

## Adding a New Provider
To add a new provider, you must implement the `ProviderModule` interface defined in `src/providers/types.ts`.
Create a new directory in `src/providers/` (e.g., `src/providers/onedrive`), implement the class, and register it in `src/providers/registry.ts`.
Also, add an entry to the `host_meta` table in the database.
