import test from 'node:test';
import assert from 'node:assert/strict';
import {renderReleasePreview,buildReleasePreview} from '../../../scripts/build-release-preview.mjs';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const fixture='<html lang="ru"><head></head><body><div class="menu-wallet"></div><script>(()=>{\n\'use strict\';\nconst TEMPORARY_TITAN_TEST_UNLOCK=true;\n})();\n</script></body></html>';
test('preview HTML scopes account UI, disables test Titan, leaves original string unchanged',()=>{
  const result=renderReleasePreview(fixture,'<dialog id="releaseAccountDialog"></dialog>');
  assert.ok(result.includes('data-release-accounts="preview"'));
  assert.ok(result.includes('id="releaseAccountTrigger"'));
  assert.ok(result.includes('id="releaseAccountDialog"'));
  assert.ok(result.includes('TEMPORARY_TITAN_TEST_UNLOCK=false;'));
  assert.equal(renderReleasePreview(fixture.replace(/\n/g,'\r\n'),'<dialog id="releaseAccountDialog"></dialog>'),result);
  assert.match(result,/__releaseGameReady/);
  assert.ok(!result.includes('earnedBridge'));
  assert.match(result,/star-catcher-release-runtime-v1/);
  assert.ok(fixture.includes('TEMPORARY_TITAN_TEST_UNLOCK=true;'));
  assert.throws(()=>renderReleasePreview(fixture.replace('menu-wallet','changed'),''),/template changed/);
  assert.throws(()=>renderReleasePreview(fixture+'localCloudPanel',''),/Test-only/);
});
test('refuses existing destination without touching its contents',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'release-output-guard-'));
  try{const marker=join(folder,'keep.txt');await writeFile(marker,'untouched');
    await assert.rejects(buildReleasePreview({sourceDir:folder,outDir:folder}),/Output already exists/);
    assert.equal(await readFile(marker,'utf8'),'untouched');
  }finally{await rm(folder,{recursive:true,force:true});}
});
