'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {execute,settings:runnerSettings,connection}=require('./start.cjs');
const {settings,processJob}=require('./jobs.cjs');
const {styles,projectSlides}=require('./cards.cjs');

test('연결 자격은 한 원점으로만 HTTPS 전송한다',async t=>{
  assert.throws(()=>runnerSettings(['--site','http://example.org'],{HQ_RUNNER_TOKEN:'pair'}));
  assert.throws(()=>runnerSettings(['--site','https://example.org/redirect'],{HQ_RUNNER_TOKEN:'pair'}));
  let captured;
  t.mock.method(global,'fetch',async(url,opts)=>{
    captured={url,...opts};
    return Response.json({job:null});
  });
  const opts=runnerSettings(['--site','https://example.org'],{HQ_RUNNER_TOKEN:'pair',HQ_SITE_SERVICE_TOKEN:'site'});
  assert.deepEqual(await connection(opts)('claim',{}),{job:null});
  assert.equal(captured.url,'https://example.org/api/runner/claim');
  assert.equal(captured.redirect,'error');
  assert.equal(captured.headers.Authorization,'Bearer pair');
  assert.equal(captured.headers['OAI-Sites-Authorization'],'Bearer site');
});

test('전송 실패 뒤 새 임대를 받으면 보관한 결과를 재사용한다',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hq-runner-test-'));
  const file=path.join(dir,'result.json');
  t.after(async()=>{await fs.unlink(file);await fs.rmdir(dir);});
  const payload={topics:[{title:'확인'}]};
  const job={id:'fixture',lease:'first',kind:'brief',input:{}};
  let runs=0;
  const handle=async()=>{runs++;return payload;};
  const base={job,site:'https://example.org',cache:()=>file,handle};
  await assert.rejects(execute({...base,api:async()=>{throw new Error('연결 끊김');}}));
  const responses=[];
  await execute({...base,job:{...job,lease:'second'},api:async(endpoint,body)=>responses.push([endpoint,body])});
  assert.equal(runs,1);
  assert.deepEqual(responses,[['finish',{id:'fixture',lease:'second',result:payload}]]);
});

test('미승인 카드 설정은 제작 전 대기하고 PC 브랜드는 등록 원본만 읽는다',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hq-setting-test-'));
  t.after(async()=>{if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('hq-setting-test-'))await fs.rm(dir,{recursive:true,force:true});});
  const topic={title:'검증',facts:[{text:'검증 내용',issuer:'W3C',url:'https://www.w3.org/TR/png-3/'}]};
  const result=await processJob({id:'sample',kind:'produce',input:{topic,channels:['cards']}},'example',()=>{},dir);
  assert.equal(result.pendingCard,true);
  assert.deepEqual(result.documents,[]);
  assert.equal(result.deck,undefined);
  await assert.rejects(settings({channels:['press'],brand:'../outside'},topic));
});

test('마이펫닥터 공식 세트와 편집용 원문·줄바꿈·출처를 유지한다',async()=>{
  assert.ok(styles.includes('mypet_01'));
  assert.ok(!styles.includes('soi-1'));
  const card={type:'inner-1',headline:'A < B',body:'첫 줄\n둘째 줄\n자료 출처: W3C',sources:['W3C'],details:[{key:'subtext',value:'다음 문구'}]};
  const [projected]=await projectSlides({style:'mypet_01',slides:[card]});
  assert.equal(projected.headline,'A < B');
  assert.equal(projected.body,'첫 줄\n둘째 줄');
  assert.deepEqual(projected.credits,['자료 출처 · W3C']);
  assert.equal(projected.subtext,'다음 문구');
});
