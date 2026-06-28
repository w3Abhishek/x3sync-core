import { Router } from 'itty-router';
import { getDbClient, query } from './db/client';
import { getProviderModule } from './providers/registry';
import { getUserIdFromRequest, verifyClerkJwt } from './auth/clerk';
import { handleSovereignDownload } from './modes/sovereign';
import { handleEdgeDownload } from './modes/edge';

import indexHtml from './frontend/index.html';
import appTxt from './frontend/app.txt';
import cryptoTxt from './frontend/crypto.txt';

const router = Router();

router.get('/', () => new Response(indexHtml, { headers: { 'Content-Type': 'text/html' } }));
router.get('/app.js', () => new Response(appTxt, { headers: { 'Content-Type': 'application/javascript' } }));
router.get('/crypto.js', () => new Response(cryptoTxt, { headers: { 'Content-Type': 'application/javascript' } }));

const withAuth = async (request: any, env: any) => {
  const token = request.headers.get('Authorization')?.substring(7);
  if (!token) return new Response('Unauthorized', { status: 401 });
  
  const payload = await verifyClerkJwt(token);
  if (!payload) return new Response('Unauthorized', { status: 401 });
  
  request.user = { id: payload.sub || payload.user_id };
};

router.get('/health', () => new Response(JSON.stringify({ status: 'ok' })));

router.get('/auth/:provider', (req, env) => {
  const { provider } = req.params;
  const mod = getProviderModule(provider, env);
  const reqUrl = new URL(req.url);
  const token = reqUrl.searchParams.get('token');
  
  // For POC, we'll extract the user ID from the JWT payload without strict signature verification, 
  // or default to a dummy ID if no token is provided.
  let userId = 'dummy-user-id';
  if (token) {
    try {
      const payloadStr = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
      const payload = JSON.parse(payloadStr);
      userId = payload.sub || payload.user_id || 'dummy-user-id';
    } catch(e) {}
  }
  
  const host = reqUrl.host.replace('127.0.0.1', 'localhost');
  const callbackUrl = `${reqUrl.protocol}//${host}/auth/${provider}/callback`;
  const url = mod.getAuthUrl(callbackUrl, userId); // Pass userId as state
  return Response.redirect(url, 302);
});

router.get('/auth/:provider/callback', async (req, env) => {
  const { provider } = req.params;
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const userId = url.searchParams.get('state') || 'dummy-user-id';
  
  if (!code) return new Response('Missing code', { status: 400 });

  const mod = getProviderModule(provider, env);
  const host = url.host.replace('127.0.0.1', 'localhost');
  const callbackUrl = `${url.protocol}//${host}/auth/${provider}/callback`;
  const tokens = await mod.exchangeCode(code, callbackUrl);
  
  // Fetch quota to get accurate quota_total
  let quota = { total: 0, used: 0 };
  try {
    quota = await mod.getQuota(tokens.accessToken);
  } catch (err) {
    console.error('Failed to get quota', err);
  }
  
  // Save tokens in DB
  const client = getDbClient(env.NEON_DATABASE_URL);
  
  try {
    await query(client, `
      INSERT INTO users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING
    `, [userId, tokens.email || 'unknown@example.com']);
    
    await query(client, `
      INSERT INTO provider_accounts (user_id, provider_type, display_name, access_token, refresh_token, token_expires_at, quota_total, quota_used)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (user_id, provider_type, display_name) 
      DO UPDATE SET access_token = $4, refresh_token = $5, token_expires_at = $6, quota_total = $7, quota_used = $8, is_active = true
    `, [
      userId, 
      provider, 
      provider, 
      tokens.accessToken, 
      tokens.refreshToken || '', 
      tokens.expiresAt.toISOString(), 
      quota.total, 
      quota.used
    ]);
  } catch (err) {
    console.error('DB Error:', err);
  }
  
  return Response.redirect(`${url.protocol}//${url.host}/`, 302);
});

router.get('/api/providers', withAuth, async (req: any, env: any) => {
  const client = getDbClient(env.NEON_DATABASE_URL);
  const res = await query(client, 'SELECT id, provider_type, display_name, quota_total, quota_used FROM provider_accounts WHERE user_id = $1 AND is_active = true', [req.user.id]);
  return new Response(JSON.stringify({ success: true, data: res.rows }));
});

router.delete('/api/providers/:id', withAuth, async (req: any, env: any) => {
  const client = getDbClient(env.NEON_DATABASE_URL);
  await query(client, 'UPDATE provider_accounts SET is_active = false WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  return new Response(JSON.stringify({ success: true }));
});

router.get('/api/files', withAuth, async (req: any, env: any) => {
  const client = getDbClient(env.NEON_DATABASE_URL);
  const res = await query(client, 'SELECT id, original_name, obfuscated_name, original_size, compressed_size, encrypted_size, chunk_count, download_mode, status, created_at FROM files WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
  return new Response(JSON.stringify({ success: true, data: res.rows }));
});

router.get('/api/files/:fileId', withAuth, async (req: any, env: any) => {
  const client = getDbClient(env.NEON_DATABASE_URL);
  const res = await query(client, 'SELECT * FROM files WHERE id = $1 AND user_id = $2', [req.params.fileId, req.user.id]);
  if (res.rows.length === 0) return new Response('Not Found', { status: 404 });
  return new Response(JSON.stringify({ success: true, data: res.rows[0] }));
});

router.post('/api/files/upload', withAuth, async (req: any, env: any) => {
  const data = await req.json();
  const client = getDbClient(env.NEON_DATABASE_URL);
  const fileId = crypto.randomUUID();
  
  await query(client, `
    INSERT INTO files (id, user_id, original_name, obfuscated_name, mime_type, original_size, compressed_size, encrypted_size, chunk_count, chunk_size_bytes, replication_factor, download_mode, encryption_iv, dek_encrypted, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'uploading')
  `, [
    fileId, req.user.id, data.originalName, data.obfuscatedName, data.mimeType || 'application/octet-stream', data.originalSize, data.compressedSize || data.originalSize, data.encryptedSize || data.originalSize, data.chunkCount, data.chunkSizeBytes, data.replicationFactor || 2, data.downloadMode || 'sovereign', data.encryptionIv, data.dekEncrypted
  ]);
  
  return new Response(JSON.stringify({ success: true, fileId }));
});

import { selectProviders } from './providers/router';
import { ensureTokenValidity } from './providers/tokenManager';

router.post('/api/files/:fileId/chunks/:index', withAuth, async (req: any, env: any) => {
  const { fileId, index } = req.params;
  const chunkIndex = parseInt(index);
  
  const iv = req.headers.get('X-X3Sync-IV') || 'dummy-iv';
  const chunkHash = req.headers.get('X-X3Sync-Hash') || 'dummy-hash';
  const rf = parseInt(req.headers.get('X-X3Sync-RF') || '2');
  const buffer = await req.arrayBuffer();
  
  const client = getDbClient(env.NEON_DATABASE_URL);
  
  const providersRes = await query(client, 'SELECT * FROM provider_accounts WHERE user_id = $1 AND is_active = true', [req.user.id]);
  const selectedProviders = selectProviders(providersRes.rows, buffer.byteLength, rf);
  
  if (selectedProviders.length === 0) return new Response('No available providers', { status: 507 });
  
  const chunkId = crypto.randomUUID();
  await query(client, `
    INSERT INTO chunks (id, file_id, chunk_index, chunk_hash, encrypted_size, iv, status)
    VALUES ($1, $2, $3, $4, $5, $6, 'active')
  `, [chunkId, fileId, chunkIndex, chunkHash, buffer.byteLength, iv]);
  
  const fileName = `${fileId}_chunk_${chunkIndex}.bin`;
  for (let i = 0; i < selectedProviders.length; i++) {
    let p = selectedProviders[i];
    p = await ensureTokenValidity(p, env, query, client);
    const mod = getProviderModule(p.provider_type, env);
    const stream = new Response(buffer).body; 
    if (!stream) continue;
    
    const result = await mod.upload(stream, fileName, buffer.byteLength, p.access_token);
    
    if (result.success) {
      await query(client, `
        INSERT INTO chunk_replicas (chunk_id, provider_account_id, provider_file_id, provider_file_path, is_primary, status)
        VALUES ($1, $2, $3, $4, $5, 'active')
      `, [chunkId, p.id, result.providerId, result.providerPath || '', i === 0]);
      
      await query(client, 'UPDATE provider_accounts SET quota_used = quota_used + $1 WHERE id = $2', [buffer.byteLength, p.id]);
    } else {
      console.error(`Upload failed for provider ${p.provider_type}:`, result.error);
    }
  }
  
  return new Response(JSON.stringify({ success: true }));
});

router.post('/api/files/:fileId/complete', withAuth, async (req: any, env: any) => {
  const client = getDbClient(env.NEON_DATABASE_URL);
  await query(client, 'UPDATE files SET status = $1 WHERE id = $2 AND user_id = $3', ['active', req.params.fileId, req.user.id]);
  return new Response(JSON.stringify({ success: true }));
});

router.get('/api/files/:fileId/chunks/:index/download', withAuth, async (req: any, env: any) => {
  const { fileId, index } = req.params;
  const client = getDbClient(env.NEON_DATABASE_URL);
  
  // Get chunk details
  const chunkRes = await query(client, 'SELECT id, iv FROM chunks WHERE file_id = $1 AND chunk_index = $2', [fileId, parseInt(index, 10)]);
  if (chunkRes.rows.length === 0) return new Response('Chunk not found', { status: 404 });
  const chunk = chunkRes.rows[0];
  
  // Get replicas
  let replicasRes = await query(client, `
    SELECT cr.provider_file_id, p.id, p.provider_type, p.access_token, p.refresh_token, p.token_expires_at
    FROM chunk_replicas cr 
    JOIN provider_accounts p ON cr.provider_account_id = p.id 
    WHERE cr.chunk_id = $1 AND cr.is_primary = true
  `, [chunk.id]);
  
  if (replicasRes.rows.length === 0) {
    replicasRes = await query(client, `
      SELECT cr.provider_file_id, p.id, p.provider_type, p.access_token, p.refresh_token, p.token_expires_at
      FROM chunk_replicas cr 
      JOIN provider_accounts p ON cr.provider_account_id = p.id 
      WHERE cr.chunk_id = $1
    `, [chunk.id]);
  }
  
  if (replicasRes.rows.length === 0) return new Response('No replicas found', { status: 404 });
  
  let replica = replicasRes.rows[0];
  replica = await ensureTokenValidity(replica, env, query, client);
  const mod = getProviderModule(replica.provider_type, env);
  
  try {
    const dlResult = await mod.download(replica.provider_file_id, replica.access_token);
    if (!dlResult.success || !dlResult.stream) {
      console.error(`Download failed from ${replica.provider_type}:`, dlResult.error);
      return new Response('Failed to download from provider', { status: 502 });
    }
    
    return new Response(dlResult.stream, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-X3Sync-IV': chunk.iv
      }
    });
  } catch (err) {
    console.error('Download error:', err);
    return new Response('Internal error during download', { status: 500 });
  }
});

router.get('/api/files/:fileId/download', withAuth, async (req: any, env: any) => {
  const url = new URL(req.url);
  const mode = url.searchParams.get('mode') || 'sovereign';
  
  if (mode === 'sovereign') {
    return handleSovereignDownload(req.params.fileId, req.user.id, env);
  } else {
    return handleEdgeDownload(req, req.params.fileId, req.user.id, env);
  }
});

router.delete('/api/files/:fileId', withAuth, async (req: any, env: any) => {
  // Delete file POC
  return new Response(JSON.stringify({ success: true }));
});

router.get('/api/quota', withAuth, async (req: any, env: any) => {
  const client = getDbClient(env.NEON_DATABASE_URL);
  const res = await query(client, 'SELECT SUM(quota_total) as total, SUM(quota_used) as used FROM provider_accounts WHERE user_id = $1 AND is_active = true', [req.user.id]);
  return new Response(JSON.stringify({ success: true, data: { total: Number(res.rows[0]?.total || 0), used: Number(res.rows[0]?.used || 0) } }));
});

router.all('*', () => new Response('Not Found', { status: 404 }));

export default {
  fetch: (request: Request, env: any, ctx: ExecutionContext) =>
    router.fetch(request, env, ctx).catch((err: any) => {
      console.error(err);
      return new Response('Internal Server Error', { status: 500 });
    }),
  async queue(batch: MessageBatch<any>, env: any): Promise<void> {
    // Process replication queue messages
  }
};
