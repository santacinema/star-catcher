// Shared browser input recorder for the deterministic replay candidate.
// It never sends a player-reported award or collision. The server replays inputs.
import {createStageReplay,TICK_RATE} from './release-run-replay.mjs';
const STEP_MS=1000/TICK_RATE,MAX_FRAME_MS=40;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export function createRunRecorder(issued){
  if(!issued||typeof issued.id!=='string'||!issued.spec)throw Error('invalid_issued_run');
  const id=issued.id,sim=createStageReplay(issued.spec),frames=[];
  let left=false,right=false,aim=-1,ability=0,last=null,remainder=0,paused=false;
  const clear=()=>{left=false;right=false;aim=-1;ability=0;last=null;};
  function keys({left:nextLeft,right:nextRight}){if(typeof nextLeft!=='boolean'||typeof nextRight!=='boolean')throw Error('invalid_direction');left=nextLeft;right=nextRight;}
  function pointer(clientX,rect){
    if(!Number.isFinite(clientX)||!rect||!Number.isFinite(rect.left)||!Number.isFinite(rect.width)||rect.width<=0)throw Error('invalid_pointer');
    // Match the existing absolute touch steering in the 800x500 logical canvas.
    aim=Math.round(clamp((clientX-rect.left)*800/rect.width-39,0,722)*10);
  }
  function activate(){ability=1;}
  function step(){
    if(paused||sim.view().status!=='playing')return sim.view();
    const f=[Number(right)-Number(left),aim,ability];aim=-1;ability=0;frames.push(f);return sim.frame(f);
  }
  function advance(timestamp){
    if(!Number.isFinite(timestamp)||timestamp<0)throw Error('invalid_frame_time');
    if(paused||sim.view().status!=='playing')return sim.view();
    if(last===null){last=timestamp;return sim.view();}
    if(timestamp<last)throw Error('non_monotonic_frame_time');
    remainder+=Math.min(timestamp-last,MAX_FRAME_MS);last=timestamp;
    while(remainder+1e-8>=STEP_MS&&sim.view().status==='playing'){remainder=Math.max(0,remainder-STEP_MS);step();}
    return sim.view();
  }
  function pause(){paused=true;clear();}
  function resume(){paused=false;clear();}
  function proof(){sim.result();return {id,frames:structuredClone(frames)};}
  return Object.freeze({keys,pointer,activate,step,advance,pause,resume,view:sim.view,proof});
}
