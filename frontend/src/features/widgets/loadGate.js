const queues=new Map();
export function limitedRead(server,signal,load,limit=3){
  if(signal.aborted)return Promise.reject(signal.reason);
  const group=queues.get(server)||{busy:0,queue:[]};
  queues.set(server,group);
  function pump(){
    while(group.busy<limit&&group.queue.length){
      const next=group.queue.shift();
      group.busy++;
      next().finally(()=>{group.busy--;pump()});
    }
    if(!group.busy&&!group.queue.length)queues.delete(server);
  }
  return new Promise((resolve,reject)=>{
    const cancel=()=>{
      group.queue=group.queue.filter(fn=>fn!==run);
      reject(signal.reason);
    };
    const run=async()=>{
      signal.removeEventListener("abort",cancel);
      try{resolve(await load())}catch(e){reject(e)}
    };
    signal.addEventListener("abort",cancel,{once:true});
    group.queue.push(run);
    pump();
  });
}
