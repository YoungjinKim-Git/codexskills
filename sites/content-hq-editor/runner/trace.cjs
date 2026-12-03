'use strict';
const {session}=require('./paths.cjs');
const {randomUUID}=require('node:crypto');
function event(type,tool,call,label){
 const ctx=session.getStore();if(!ctx?.trace)return;
 ctx.trace.push({at:Date.now(),type,tool,call,channel:ctx.channel||'콘텐츠 HQ',label:String(label||tool).slice(0,900)});
}
async function traced(tool,input,run,summary){
 const call=randomUUID();event('tool_call_start',tool,call,input);
 try{const result=await run();event('tool_call_end',tool,call,summary(result));return result}
 catch(error){event('tool_error',tool,call,String(error.message).replace(/[A-Za-z]:[\\/][^\n]+/g,'작업 파일'));throw error}
}
module.exports={event,traced};
