import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {stageConfigs,prepareReleaseStage,NAMES,DRY_RUN_DB} from '../../../scripts/prepare-release-stage.mjs';
test('exact named stage worker pair, no live routes, provider flags disabled, dummy D1 only',()=>{
  const {preview,api}=stageConfigs({sourceDir:'.',outDir:'./new'});
  assert.equal(preview.name,NAMES.app);assert.equal(api.name,NAMES.api);
  for(const c of [preview,api]){
    assert.equal(c.workers_dev,false);assert.equal(c.preview_urls,false);assert.equal('routes' in c,false);assert.equal('account_id' in c,false);
  }
  assert.equal(preview.assets.directory,'./assets');assert.equal(preview.assets.html_handling,'force-trailing-slash');
  assert.deepEqual(api.vars,{RELEASE_ENABLED:'false',RELEASE_YANDEX_ENABLED:'false',RELEASE_GOOGLE_ENABLED:'false'});
  assert.deepEqual(api.d1_databases,[{binding:'RELEASE_DB',database_name:NAMES.database,database_id:DRY_RUN_DB}]);
  assert.match(api.main,/worker\/release\/entry\.mjs$/);
  assert.throws(()=>stageConfigs({}),/Explicit new/);
});
test('stage preparation refuses existing destination without modification',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'release-stage-test-'));
  try{const marker=join(dir,'keep.txt');await writeFile(marker,'untouched');
    await assert.rejects(prepareReleaseStage({sourceDir:dir,outDir:dir}),/Output already exists/);
    assert.equal(await readFile(marker,'utf8'),'untouched');
  }finally{await rm(dir,{recursive:true,force:true});}
});
