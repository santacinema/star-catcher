// Explicit isolated candidate entry. No deployment configuration is included.
import {createReleaseWorker} from './worker.mjs';
import {createGoogleProvider} from './google-provider.mjs';
import {createYandexProvider} from './yandex-provider.mjs';
export default createReleaseWorker({providerFactories:{google:createGoogleProvider,yandex:createYandexProvider}});
