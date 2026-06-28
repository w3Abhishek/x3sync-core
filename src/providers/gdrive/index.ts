import { ProviderModule, UploadResult, DownloadResult, QuotaResult } from '../types';

export class GDriveProvider implements ProviderModule {
  readonly type = 'gdrive';
  readonly displayName = 'Google Drive';
  
  constructor(private clientId: string, private clientSecret: string) {}
  
  async upload(stream: ReadableStream, fileName: string, size: number, accessToken: string): Promise<UploadResult> {
    try {
      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=media', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/octet-stream',
          'Content-Length': size.toString()
        },
        body: stream
      });
      
      if (!res.ok) return { success: false, providerId: '', providerPath: '', size: 0, error: await res.text() };
      
      const data: any = await res.json();
      return { success: true, providerId: data.id, providerPath: '', size };
    } catch (e: any) {
      return { success: false, providerId: '', providerPath: '', size: 0, error: e.message };
    }
  }

  async download(providerId: string, accessToken: string): Promise<DownloadResult> {
    try {
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${providerId}?alt=media`, {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      
      if (!res.ok) return { success: false, stream: null, size: 0, error: await res.text() };
      
      return { success: true, stream: res.body, size: Number(res.headers.get('Content-Length') || 0) };
    } catch (e: any) {
      return { success: false, stream: null, size: 0, error: e.message };
    }
  }

  async delete(providerId: string, accessToken: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${providerId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      if (!res.ok) return { success: false, error: await res.text() };
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  async getQuota(accessToken: string): Promise<QuotaResult> {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=storageQuota', {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    if (!res.ok) throw new Error(await res.text());
    const data: any = await res.json();
    const total = Number(data.storageQuota.limit || 0);
    const used = Number(data.storageQuota.usage || 0);
    return { total, used, available: Math.max(0, total - used) };
  }

  async refreshToken(refreshToken: string): Promise<{ accessToken: string; refreshToken: string; expiresAt: Date }> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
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
      scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
      access_type: 'offline',
      prompt: 'consent',
      state
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string; expiresAt: Date; email?: string }> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });
    if (!res.ok) throw new Error(await res.text());
    const data: any = await res.json();
    
    let email = undefined;
    if (data.access_token) {
      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { 'Authorization': `Bearer ${data.access_token}` }
      });
      if (userRes.ok) {
        const userData: any = await userRes.json();
        email = userData.email;
      }
    }
    
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: new Date(Date.now() + data.expires_in * 1000),
      email
    };
  }
}
