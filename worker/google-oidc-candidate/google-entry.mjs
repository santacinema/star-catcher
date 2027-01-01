// Explicit alternate build entry for star-catcher-sandbox-api ONLY.
import baseWorker from '../sandbox/entry.mjs';
import {createGoogleProvider} from './google-provider.mjs';
import {createGoogleSandboxEntry} from './google-login.mjs';
export default createGoogleSandboxEntry({baseWorker,providerFactory:createGoogleProvider});
