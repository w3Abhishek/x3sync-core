import { ProviderModule, UploadResult, DownloadResult, QuotaResult } from '../types';

export class DropboxProvider implements ProviderModule {
  readonly type = 'dropbox';
  readonly displayName = 'Dropbox';
  
  constructor(private clientId: string, private clientSecret: string) {}
  
  async upload(stream: ReadableStream, fileName: string, size: number, accessToken: string): Promise<UploadResult> {
    try {
      const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({
            path: `/${fileName}`,
            mode: 'add',
            autorename: true,
            mute: false
          })
        },
        body: stream
      });
      
      if (!res.ok) return { success: false, providerId: '', providerPath: '', size: 0, error: await res.text() };
      
      const data: any = await res.json();
      return { success: true, providerId: data.id, providerPath: data.path_display, size };
    } catch (e: any) {
      return { success: false, providerId: '', providerPath: '', size: 0, error: e.message };
    }
  }

  async download(providerId: string, accessToken: string): Promise<DownloadResult> {
    try {
      const res = await fetch('https://content.dropboxapi.com/2/files/download', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Dropbox-API-Arg': JSON.stringify({ path: providerId })
        }
      });
      
      if (!res.ok) return { success: false, stream: null, size: 0, error: await res.text() };
      
      const resultObj = JSON.parse(res.headers.get('Dropbox-API-Result') || '{}');
      return { success: true, stream: res.body, size: resultObj.size || 0 };
    } catch (e: any) {
      return { success: false, stream: null, size: 0, error: e.message };
    }
  }

  async delete(providerId: string, accessToken: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ path: providerId })
      });
      if (!res.ok) return { success: false, error: await res.text() };
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  async getQuota(accessToken: string): Promise<QuotaResult> {
    const res = await fetch('https://api.dropboxapi.com/2/users/get_space_usage', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    if (!res.ok) throw new Error(await res.text());
    const data: any = await res.json();
    const used = data.used || 0;
    const total = data.allocation?.allocated || 0;
    return { total, used, available: Math.max(0, total - used) };
  }

  async refreshToken(refreshToken: string): Promise<{ accessToken: string; refreshToken: string; expiresAt: Date }> {
    const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${btoa(`${this.clientId}:${this.clientSecret}`)}`
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken
      })
    });
    if (!res.ok) throw new Error(await res.text());
    const data: any = await res.json();
    return {
      accessToken: data.access_token,
      refreshToken: refreshToken,
      expiresAt: new Date(Date.now() + data.expires_in * 1000)
    };
  }

  getAuthUrl(redirectUri: string, state: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      token_access_type: 'offline',
      state
    });
    return `https://www.dropbox.com/oauth2/authorize?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string; expiresAt: Date; email?: string }> {
    const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${btoa(`${this.clientId}:${this.clientSecret}`)}`
      },
      body: new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri
      })
    });
    if (!res.ok) throw new Error(await res.text());
    const data: any = await res.json();
    
    // Get email
    let email = undefined;
    const userRes = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${data.access_token}` }
    });
    if (userRes.ok) {
      const userData: any = await userRes.json();
      email = userData.email;
    }
    
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: new Date(Date.now() + (data.expires_in || 14400) * 1000),
      email
    };
  }
}
