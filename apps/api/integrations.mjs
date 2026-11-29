import {S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand} from '@aws-sdk/client-s3';
import nodemailer from 'nodemailer';
import {createHmac,timingSafeEqual} from 'node:crypto';

export function storage(env){
  if(!env.S3_BUCKET) return null;
  const client=new S3Client({region:env.S3_REGION||'us-east-1',endpoint:env.S3_ENDPOINT,forcePathStyle:Boolean(env.S3_ENDPOINT),
    credentials:env.S3_ACCESS_KEY && env.S3_SECRET_KEY?{accessKeyId:env.S3_ACCESS_KEY,secretAccessKey:env.S3_SECRET_KEY}:undefined,maxAttempts:2});
  const options=()=>({abortSignal:AbortSignal.timeout(8000)});
  return {
    put:(Key,Body)=>client.send(new PutObjectCommand({Bucket:env.S3_BUCKET,Key,Body,ContentType:'application/octet-stream'}),options()),
    get:Key=>client.send(new GetObjectCommand({Bucket:env.S3_BUCKET,Key}),options()),
    delete:Key=>client.send(new DeleteObjectCommand({Bucket:env.S3_BUCKET,Key}),options())
  };
}

export function mailer(env){
  if(!env.SMTP_URL) return null;
  const smtp=nodemailer.createTransport(env.SMTP_URL,{connectionTimeout:5000,greetingTimeout:5000,socketTimeout:10000,disableFileAccess:true,disableUrlAccess:true});
  return data=>smtp.sendMail({...data,from:env.SMTP_FROM});
}
export function signedWebhook(secret,time,signature,body,now=Date.now()){
  if(!secret || !/^\d{10}$/.test(time??'') || !/^[a-f0-9]{64}$/i.test(signature??'') || Math.abs(now/1000-Number(time))>300) return false;
  return timingSafeEqual(createHmac('sha256',secret).update(time+'.').update(body).digest(),Buffer.from(signature,'hex'));
}
export async function analytics(config,tasks){
  const response=await fetch(new URL('/v1/report',config.ANALYTICS_URL),{
    method:'POST',signal:AbortSignal.timeout(5000),
    headers:{authorization:'Bearer '+config.ANALYTICS_TOKEN,'content-type':'application/json'},
    body:JSON.stringify(tasks)
  });
  if(!response.ok) throw Error('Analytics service unavailable');
  return response.json();
}
