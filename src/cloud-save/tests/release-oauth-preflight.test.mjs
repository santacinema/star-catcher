import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {validateOAuthStageConfig,checkDbIdentity,checkSecretNames,SECRET_NAMES} from '../../../scripts/release-oauth-preflight.mjs';
const sourceDir=resolve('.'),configPath=resolve('local/api.discovery.local.json');
const uuid='12345678-1234-4234-8234-123456789abc';
const base={name:'star-catcher-release-api',compatibility_date:'2027-01-02',workers_dev:true,preview_urls:false,
  main:'../worker/release/entry.mjs',vars:{RELEASE_ENABLED:'true',RELEASE_GOOGLE_ENABLED:'false',RELEASE_YANDEX_ENABLED:'false'},
  d1_databases:[{binding:'RELEASE_DB',database_name:'star-catcher-release-preview-db',database_id:uuid}]};
const config=(changes={})=>({...structuredClone(base),...changes});
const check=c=>validateOAuthStageConfig(c,{configPath,sourceDir});
const metadata=names=>names.map(name=>({name,type:'secret_text'}));
test('exact stage name, entry, single fresh binding, disabled providers, no alternate routes or embedded secrets',()=>{
  assert.equal(check(config()),uuid);
  for(const patch of [{name:'star-catcher-api'},{name:'star-catcher-preview'},{workers_dev:false},{preview_urls:true},
    {routes:['public.example/*']},{account_id:'other'},{main:'../worker/production.mjs'},
    {vars:{...base.vars,RELEASE_GOOGLE_ENABLED:'true'}},{vars:{...base.vars,RELEASE_GOOGLE_CLIENT_SECRET:'fixture'}},
    {d1_databases:[{...base.d1_databases[0],database_id:'00000000-0000-4000-8000-000000000000'}]},
    {d1_databases:[{...base.d1_databases[0],database_name:'star-catcher-db'}]},
    {d1_databases:[{...base.d1_databases[0],binding:'DB'}]},
    {d1_databases:[base.d1_databases[0],base.d1_databases[0]]}])assert.throws(()=>check(config(patch)));
});
test('read-only database identity must match one exact name and UUID',()=>{
  assert.doesNotThrow(()=>checkDbIdentity([{name:'old-db',uuid:'other'},{name:'star-catcher-release-preview-db',uuid}],uuid));
  for(const data of [[],[{name:'old-db',uuid}],[{name:'star-catcher-release-preview-db',uuid:'other'}],[{name:'star-catcher-release-preview-db',uuid},{name:'old-db',uuid}]])
    assert.throws(()=>checkDbIdentity(data,uuid));
});
test('new provider cannot overwrite either existing secret; complete other pair can remain; successful install verified by names only',()=>{
  const g=SECRET_NAMES.google,y=SECRET_NAMES.yandex;
  assert.equal(checkSecretNames([],'google'),0);
  assert.equal(checkSecretNames(metadata(y),'google'),2);
  assert.equal(checkSecretNames(metadata([...g,...y]),'google',true),4);
  for(const names of [[g[0]],g,[y[0]],['PRODUCTION_KEY'],[y[0],y[0]]])assert.throws(()=>checkSecretNames(metadata(names),'google'));
  assert.throws(()=>checkSecretNames(metadata([g[0]]),'google',true));
  assert.throws(()=>checkSecretNames([{name:g[0],type:'plain_text'}],'google'));
});
