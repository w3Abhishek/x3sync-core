import { ProviderModule } from './types';
import { GDriveProvider } from './gdrive/index';
import { DropboxProvider } from './dropbox/index';
import { KoofrProvider } from './koofr/index';

export function getProviderModule(providerType: string, env: any): ProviderModule {
  switch (providerType) {
    case 'gdrive':
      return new GDriveProvider(env.GDRIVE_CLIENT_ID, env.GDRIVE_CLIENT_SECRET);
    case 'dropbox':
      return new DropboxProvider(env.DROPBOX_CLIENT_ID, env.DROPBOX_CLIENT_SECRET);
    case 'koofr':
      return new KoofrProvider(env.KOOFR_CLIENT_ID, env.KOOFR_CLIENT_SECRET);
    default:
      throw new Error(`Unsupported provider: ${providerType}`);
  }
}
