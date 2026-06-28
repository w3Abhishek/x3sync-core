export interface ProviderFile {
  providerId: string        // ID assigned by provider
  providerPath: string      // path on provider
  size: number              // bytes
  createdAt: string         // ISO timestamp
}

export interface UploadResult {
  success: boolean
  providerId: string        // file ID on provider
  providerPath: string
  size: number
  error?: string
}

export interface DownloadResult {
  success: boolean
  stream: ReadableStream | null
  size: number
  error?: string
}

export interface QuotaResult {
  total: number             // bytes
  used: number              // bytes
  available: number         // bytes
}

export interface ProviderModule {
  // Identity
  readonly type: string     // 'gdrive' | 'dropbox' | 'box'
  readonly displayName: string

  // Core operations - every provider MUST implement these
  upload(
    stream: ReadableStream,
    fileName: string,
    size: number,
    accessToken: string
  ): Promise<UploadResult>

  download(
    providerId: string,
    accessToken: string
  ): Promise<DownloadResult>

  delete(
    providerId: string,
    accessToken: string
  ): Promise<{ success: boolean; error?: string }>

  getQuota(
    accessToken: string
  ): Promise<QuotaResult>

  refreshToken(
    refreshToken: string
  ): Promise<{
    accessToken: string
    refreshToken: string
    expiresAt: Date
  }>

  // OAuth
  getAuthUrl(
    redirectUri: string,
    state: string
  ): string

  exchangeCode(
    code: string,
    redirectUri: string
  ): Promise<{
    accessToken: string
    refreshToken: string
    expiresAt: Date
    email?: string
  }>
}
