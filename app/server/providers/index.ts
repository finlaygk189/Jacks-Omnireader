import type { Provider } from '../../shared/types.js';
import { mangadex } from './mangadex.js';
import { novelfull } from './novelfull';
import { ranobedb } from './ranobedb';
import { gutenberg } from './gutenberg.js';

/** Only reviewed adapters are registered. APKs and arbitrary third-party scripts are not executed. */
export const providers: Provider[] = [mangadex, gutenberg, ranobedb, novelfull];
export function getProvider(id: string): Provider | undefined {
  return providers.find((provider) => provider.info.id === id);
}
export { ProviderError, fetchProviderMedia, isAllowedMediaUrl } from './http.js';
