import {createReleaseAccountClient} from '../release-account-client.mjs';
import {RELEASE_PROFILES} from '../release-profiles.mjs';
import {mountReleaseAccountUI} from './account-ui.mjs';

// No production enablement, localhost fallback, query flag or bypass.
// Only generated release preview HTML on the exact preview origin/path can start.
const {origin,pathname}=window.location;
if(origin+pathname===RELEASE_PROFILES.preview.app&&document.documentElement.dataset.releaseAccounts==='preview'){
  const bridge=await window.__releaseGameReady;
  if(bridge)mountReleaseAccountUI({client:createReleaseAccountClient({enabled:true,profile:'preview'}),bridge});
}
