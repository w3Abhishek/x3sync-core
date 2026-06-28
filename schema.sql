-- Users (synced from Clerk)
CREATE TABLE users (
  id TEXT PRIMARY KEY,              -- Clerk user ID
  email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Provider accounts connected by user
CREATE TABLE provider_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  provider_type TEXT NOT NULL,      -- 'gdrive' | 'dropbox' | 'box'
  display_name TEXT,
  access_token TEXT NOT NULL,       -- encrypted at rest
  refresh_token TEXT,               -- encrypted at rest
  token_expires_at TIMESTAMPTZ,
  quota_total BIGINT,               -- bytes
  quota_used BIGINT,                -- bytes
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, provider_type, display_name)
);

-- HOST_META registry (provider capabilities)
CREATE TABLE host_meta (
  provider_type TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  max_file_size BIGINT NOT NULL,    -- max single upload bytes
  supports_resume BOOLEAN DEFAULT FALSE,
  supports_folders BOOLEAN DEFAULT TRUE,
  auth_type TEXT NOT NULL,          -- 'oauth2'
  oauth_scopes TEXT[],
  api_base_url TEXT NOT NULL,
  rate_limit_per_min INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Files uploaded by users
CREATE TABLE files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  obfuscated_name TEXT NOT NULL,    -- e.g. eushsbbeksuenns.bin
  mime_type TEXT,
  original_size BIGINT NOT NULL,    -- bytes before compression
  compressed_size BIGINT,           -- bytes after zstd
  encrypted_size BIGINT,            -- bytes after encryption
  chunk_count INTEGER NOT NULL,
  chunk_size_bytes INTEGER NOT NULL,-- adaptive chunk size used
  replication_factor INTEGER DEFAULT 2,
  download_mode TEXT DEFAULT 'sovereign', -- 'sovereign' | 'edge'
  encryption_iv TEXT NOT NULL,      -- base64 encoded master IV
  dek_encrypted TEXT NOT NULL,      -- DEK encrypted with user master key
  status TEXT DEFAULT 'uploading',  -- 'uploading'|'active'|'degraded'
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Chunk manifest
CREATE TABLE chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID REFERENCES files(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  chunk_hash TEXT NOT NULL,         -- SHA-256 of plaintext chunk
  encrypted_size BIGINT NOT NULL,
  iv TEXT NOT NULL,                 -- base64, unique per chunk
  status TEXT DEFAULT 'active',     -- 'active'|'degraded'|'missing'
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(file_id, chunk_index)
);

-- Chunk replicas (where each chunk lives)
CREATE TABLE chunk_replicas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chunk_id UUID REFERENCES chunks(id) ON DELETE CASCADE,
  provider_account_id UUID REFERENCES provider_accounts(id),
  provider_file_id TEXT NOT NULL,   -- ID returned by provider API
  provider_file_path TEXT,          -- path on provider
  is_primary BOOLEAN DEFAULT FALSE,
  status TEXT DEFAULT 'active',     -- 'active'|'degraded'|'missing'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Replication queue (for self-healing)
CREATE TABLE replication_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chunk_id UUID REFERENCES chunks(id),
  action TEXT NOT NULL,             -- 're-replicate'|'verify'
  priority INTEGER DEFAULT 5,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

-- Insert HOST_META for our three providers
INSERT INTO host_meta VALUES (
  'gdrive', 'Google Drive', 5368709120, false, true, 
  'oauth2', ARRAY['https://www.googleapis.com/auth/drive.file'],
  'https://www.googleapis.com/drive/v3', 100, NOW()
);
INSERT INTO host_meta VALUES (
  'dropbox', 'Dropbox', 157286400, false, true,
  'oauth2', ARRAY['files.content.write', 'files.content.read'],
  'https://api.dropboxapi.com/2', 100, NOW()
);
INSERT INTO host_meta VALUES (
  'box', 'Box', 5368709120, false, true,
  'oauth2', ARRAY['root_readwrite'],
  'https://api.box.com/2.0', 100, NOW()
);
