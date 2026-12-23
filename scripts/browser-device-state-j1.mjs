// Test-only: await the resolved boolean, never the truthiness of a Promise.
import {setTimeout as sleep} from 'node:timers/promises';
export async function waitForDeviceState(page, predicate, label, timeout=12000) {
 const deadline=performance.now()+timeout;
 let timer, stopped=false;
 try {
  return await Promise.race([
   (async()=>{
    while(!stopped&&performance.now()<deadline){
     if(await page.evaluate(predicate)===true&&!stopped)return;
     const remaining=deadline-performance.now();
     if(remaining>0)await sleep(Math.min(50,remaining));
    }
    throw new Error('Device state not confirmed: '+label);
   })(),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Device state not confirmed: '+label)),timeout);})
  ]);
 }finally{stopped=true;clearTimeout(timer);}
}
