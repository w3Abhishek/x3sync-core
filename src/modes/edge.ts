import { getDbClient, query } from '../db/client';
import { getProviderModule } from '../providers/registry';
import { ensureTokenValidity } from '../providers/tokenManager';

export async function handleEdgeDownload(request: Request, fileId: string, userId: string, env: any): Promise<Response> {
  const dekHeader = request.headers.get('X-X3Sync-Encrypted-DEK');
  
  // Ephemeral Key Exchange Step
  if (!dekHeader) {
    const keyPair = await crypto.subtle.generateKey(
      { name: 'X25519' },
      true,
      ['deriveKey']
    ) as CryptoKeyPair;
    
    const pubKey = await crypto.subtle.exportKey('raw', keyPair.publicKey);
    const b64Pub = btoa(String.fromCharCode(...new Uint8Array(pubKey)));
    
    return new Response(JSON.stringify({ status: 'key_exchange' }), {
      headers: {
        'X-X3Sync-Ephemeral-Key': b64Pub,
        'Content-Type': 'application/json'
      }
    });
  }
  
  // Streaming Step
  // For POC: dekHeader contains the raw DEK in base64.
  const rawDekBytes = new Uint8Array(atob(dekHeader).split('').map(c => c.charCodeAt(0)));
  const dek = await crypto.subtle.importKey(
    'raw',
    rawDekBytes,
    { name: 'AES-GCM', length: 256 },
    true,
    ['decrypt']
  );
  
  const client = getDbClient(env.NEON_DATABASE_URL);
  
  const fileRes = await query(client, 'SELECT * FROM files WHERE id = $1 AND user_id = $2', [fileId, userId]);
  if (fileRes.rows.length === 0) return new Response('Not found', { status: 404 });
  const file = fileRes.rows[0];

  const chunksRes = await query(client, 'SELECT * FROM chunks WHERE file_id = $1 ORDER BY chunk_index ASC', [fileId]);
  const chunks = chunksRes.rows;

  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  
  // Process asynchronously
  (async () => {
    try {
      const fetchPromises = chunks.map(async (chunk) => {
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

        if (replicasRes.rows.length === 0) throw new Error(`No replicas for chunk ${chunk.chunk_index}`);

        let replica = replicasRes.rows[0];
        replica = await ensureTokenValidity(replica, env, query, client);
        
        const mod = getProviderModule(replica.provider_type, env);
        const dlResult = await mod.download(replica.provider_file_id, replica.access_token);
        
        if (!dlResult.success || !dlResult.stream) {
          throw new Error(`Failed to download chunk ${chunk.chunk_index} from ${replica.provider_type}`);
        }
        
        const buffer = await new Response(dlResult.stream).arrayBuffer();
        const ivBytes = new Uint8Array(atob(chunk.iv).split('').map(c => c.charCodeAt(0)));
        
        const decryptedBuffer = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: ivBytes },
          dek,
          buffer
        );
        
        return new Uint8Array(decryptedBuffer);
      });

      for (const p of fetchPromises) {
        const decryptedBuffer = await p;
        await writer.write(decryptedBuffer);
      }
    } catch (err) {
      console.error('Edge download streaming error:', err);
    } finally {
      await writer.close();
    }
  })();
  
  return new Response(stream.readable, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-X3Sync-Mode': 'edge',
      'X-X3Sync-Chunk-Count': file.chunk_count.toString(),
      'X-X3Sync-File-Name': file.obfuscated_name
    }
  });
}
