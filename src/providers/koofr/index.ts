import { ProviderModule } from '../types';

export class KoofrProvider implements ProviderModule {
  private KOOFR_API = 'https://app.koofr.net/api/v2.1';
  private KOOFR_CONTENT_API = 'https://app.koofr.net/content/api/v2.1';
  private AUTH_URL = 'https://app.koofr.net/oauth2/auth';
  private TOKEN_URL = 'https://app.koofr.net/oauth2/token';

  constructor(private clientId: string, private clientSecret: string) {}

  getAuthUrl(redirectUri: string, state: string): string {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: redirectUri,
      state: state,
      scope: 'public' // Koofr requires scopes, public is their standard API scope
    });
    return `${this.AUTH_URL}?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string) {
    const params = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: redirectUri
    });

    const res = await fetch(this.TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });

    if (!res.ok) {
      throw new Error(`Failed to exchange Koofr code: ${await res.text()}`);
    }

    const data: any = await res.json();
    
    // Now we need the user's primary mount ID for storage
    const mountsRes = await fetch(`${this.KOOFR_API}/mounts`, {
      headers: {
        'Authorization': `Bearer ${data.access_token}`
      }
    });

    if (!mountsRes.ok) {
      throw new Error('Failed to fetch Koofr mounts');
    }

    const mountsData: any = await mountsRes.json();
    const primaryMount = mountsData.mounts.find((m: any) => m.isPrimary);
    
    if (!primaryMount) {
      throw new Error('No primary Koofr mount found');
    }

    // We store both the access token and the mount ID in our token
    const compositeToken = `${data.access_token}|${primaryMount.id}`;

    return {
      accessToken: compositeToken,
      refreshToken: data.refresh_token || '',
      expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000),
      email: 'koofr-oauth-user'
    };
  }

  async refreshToken(refreshToken: string) {
    // Note: Koofr token stored in DB might have the mountId concatenated if it was the access_token.
    // The refresh_token itself does not have mountId.
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: this.clientId,
      client_secret: this.clientSecret
    });

    const res = await fetch(this.TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });

    if (!res.ok) throw new Error('Failed to refresh Koofr token: ' + await res.text());

    const data: any = await res.json();
    
    // We also need the mount ID again to reconstruct the composite access token
    const mountsRes = await fetch(`${this.KOOFR_API}/mounts`, {
      headers: { 'Authorization': `Bearer ${data.access_token}` }
    });
    if (!mountsRes.ok) throw new Error('Failed to fetch Koofr mounts after refresh');
    
    const mountsData: any = await mountsRes.json();
    const primaryMount = mountsData.mounts.find((m: any) => m.isPrimary);
    
    return {
      accessToken: `${data.access_token}|${primaryMount.id}`,
      refreshToken: data.refresh_token || refreshToken,
      expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000)
    };
  }

  async getQuota(accessToken: string) {
    const [token, mountId] = accessToken.split('|');
    const res = await fetch(`${this.KOOFR_API}/mounts/${mountId}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    
    if (!res.ok) throw new Error('Failed to fetch Koofr quota');
    
    const data: any = await res.json();
    return {
      total: (data.spaceTotal || 0) * 1024 * 1024,
      used: (data.spaceUsed || 0) * 1024 * 1024
    };
  }

  async upload(stream: ReadableStream, fileName: string, size: number, accessToken: string) {
    try {
      const [token, mountId] = accessToken.split('|');
      const res = await fetch(`${this.KOOFR_CONTENT_API}/mounts/${mountId}/files/put?path=/&filename=${encodeURIComponent(fileName)}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/octet-stream'
        },
        body: stream,
        duplex: 'half'
      } as RequestInit); // cast needed for fetch with duplex

      if (!res.ok) {
        return { success: false, error: await res.text() };
      }

      return {
        success: true,
        providerId: fileName, // Koofr retrieves via filename path
        providerPath: `/${fileName}`
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async download(fileId: string, accessToken: string) {
    try {
      const [token, mountId] = accessToken.split('|');
      const res = await fetch(`${this.KOOFR_CONTENT_API}/mounts/${mountId}/files/get?path=/${encodeURIComponent(fileId)}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (!res.ok) {
        const errText = await res.text();
        console.error('Koofr download failed:', res.status, errText);
        return { success: false, error: errText };
      }

      return {
        success: true,
        stream: res.body as ReadableStream
      };
    } catch (err: any) {
      console.error('Koofr download exception:', err);
      return { success: false, error: err.message };
    }
  }
}
