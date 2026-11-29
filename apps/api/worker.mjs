import {createServer} from 'node:http';
import {Queue,Worker} from 'bullmq';
import {database} from './db.mjs';
import {mailer} from './integrations.mjs';
import {completeJob,failJob} from './jobs.mjs';

const config=process.env;
const redis=new URL(config.REDIS_URL);
if(!['redis:','rediss:'].includes(redis.protocol)) throw Error('Invalid REDIS_URL');
const options={host:redis.hostname,port:Number(redis.port||6379),username:decodeURIComponent(redis.username)||undefined,
  password:decodeURIComponent(redis.password)||undefined,db:Number(redis.pathname.slice(1)||0),maxRetriesPerRequest:null,
  connectTimeout:3000,enableOfflineQueue:false,...(redis.protocol==='rediss:'?{tls:{}}:{})};
const connection={...options,enableOfflineQueue:true};
const db=database(config.DATABASE_URL);
await db.migrate();
const mail=mailer(config);
const queue=new Queue('worksphere',{connection:options});
const redisClient=queue.client;
const worker=new Worker('worksphere',job=>completeJob(db,job.data.id,job.data.recovery,config,mail),{connection,concurrency:4});
function report(event,error){console.error(JSON.stringify({event,code:error?.code??'UNAVAILABLE'}));}
queue.on('error',error=>report('queue_unavailable',error));
worker.on('error',error=>report('worker_unavailable',error));

let stopping=false;
let cycle;
async function relay(){
  const {rows}=await db.query(`SELECT id,kind,recovery FROM outbox WHERE completed_at IS NULL AND failed_at IS NULL
    AND run_at<=now() AND (dispatched_at IS NULL OR dispatched_at<now()-interval '1 minute') ORDER BY run_at,id LIMIT 30`);
  for(const row of rows){
    const key=row.id+'-'+row.recovery;
    const job=await queue.add(row.kind,{id:row.id,recovery:row.recovery},{jobId:key,attempts:row.kind==='email'?1:5,backoff:{type:'exponential',delay:1000}});
    if(await job.isFailed()) await failJob(db,row.id,row.recovery);
    await db.query('UPDATE outbox SET dispatched_at=now() WHERE id=$1 AND recovery=$2',[row.id,row.recovery]);
  }
}
worker.on('failed',(job,error)=>{
  report('job_attempt_failed',error);
  if(job&&job.attemptsMade>=(job.opts.attempts??1)) void failJob(db,job.data.id,job.data.recovery).catch(e=>report('job_failure_persist_error',e));
});
function poll(){
  if(stopping||cycle) return;
  cycle=relay().catch(error=>report('relay_retry',error)).finally(()=>{cycle=undefined;});
}
const interval=setInterval(poll,1500);
poll();
const readiness=createServer((_req,res)=>{
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Readiness timeout')),1800);});
  const checks=Promise.all([db.query('SELECT 1'),redisClient.then(redis=>{if(redis.status!=='ready') throw Error('Queue unavailable');return redis.ping();})]);
  void Promise.race([checks,timeout]).then(()=>{res.writeHead(200).end('ready');},()=>{res.writeHead(503).end('unavailable');}).finally(()=>clearTimeout(timer));
}).listen(4101,'127.0.0.1');
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
  stopping=true;
  clearInterval(interval);
  readiness.close();
  setTimeout(()=>process.exit(1),15000).unref();
  await cycle;
  await Promise.all([worker.close(),queue.close()]);
  await db.close();
});
