import { getProviderModule } from './registry';

// Assumes query is passed in to avoid circular dependencies
export async function ensureTokenValidity(providerAccount: any, env: any, queryFn: any, client: any) {
  if (!providerAccount.token_expires_at) return providerAccount;

  const expiresAt = new Date(providerAccount.token_expires_at);
  // Add 5 min buffer (300000 ms)
  if (expiresAt.getTime() - Date.now() < 300000) {
    if (!providerAccount.refresh_token) {
      console.warn(`Cannot refresh token for ${providerAccount.provider_type}: no refresh token`);
      return providerAccount;
    }
    
    try {
      const mod = getProviderModule(providerAccount.provider_type, env);
      const newTokens = await mod.refreshToken(providerAccount.refresh_token);
      
      await queryFn(client, `
        UPDATE provider_accounts 
        SET access_token = $1, refresh_token = $2, token_expires_at = $3
        WHERE id = $4
      `, [newTokens.accessToken, newTokens.refreshToken, newTokens.expiresAt.toISOString(), providerAccount.id]);
      
      providerAccount.access_token = newTokens.accessToken;
      providerAccount.refresh_token = newTokens.refreshToken;
      providerAccount.token_expires_at = newTokens.expiresAt.toISOString();
      console.log(`Successfully refreshed token for ${providerAccount.provider_type}`);
    } catch (err) {
      console.error(`Failed to refresh token for ${providerAccount.provider_type}:`, err);
    }
  }
  return providerAccount;
}
