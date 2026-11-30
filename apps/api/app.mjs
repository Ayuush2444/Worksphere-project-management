import express from 'express';
import helmet from 'helmet';
import {billing as createBilling} from './billing.mjs';
import {getAbsoluteFSPath} from 'swagger-ui-dist';
import {fileURLToPath} from 'node:url';
import {rateLimit} from 'express-rate-limit';
import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {z,ZodError} from 'zod';
import * as s from './schema.mjs';
import {sessions,digest,passwordHash} from './security.mjs';
import {organizations} from './org.mjs';
import {activity,enqueue,forbidden,missing,Problem} from './domain.mjs';
import {signedWebhook} from './integrations.mjs';

export function createApp({db,config,store=null,bus=new EventEmitter(),logger=console,rate=true,billingProvider}){
  const billing=createBilling(db,config,billingProvider);
  const session=sessions(db,config.JWT_SECRET);
  const app=express();
  const isSecure=config.WEB_ORIGIN?.startsWith('https://')??false;
  if(config.TRUST_PROXY==='1') app.set('trust proxy',1);
  app.disable('x-powered-by');
  bus.setMaxListeners(110);
  let requests=0,failures=0;
  app.use((req,res,next)=>{
    req.requestId=randomUUID();
    const start=performance.now();
    res.set({'X-Request-ID':req.requestId,'Cache-Control':'no-store'});
    requests++;
    res.on('finish',()=>{
      if(res.statusCode>=500) failures++;
      logger.info(JSON.stringify({event:'request',requestId:req.requestId,method:req.method,status:res.statusCode,durationMs:Math.round(performance.now()-start)}));
    });
    next();
  });
  app.use(helmet());
  app.get('/healthz',(_req,res)=>res.json({status:'ok'}));
  app.get('/readyz',async(_req,res)=>{
    try{await db.query('SELECT 1');res.json({status:'ready'});}
    catch{res.status(503).json({status:'unavailable'});}
  });
  app.get('/metrics',(req,res)=>{
    if(!config.METRICS_TOKEN || req.get('authorization')!=='Bearer '+config.METRICS_TOKEN) throw missing();
    res.type('text/plain').send('worksphere_http_requests_total '+requests+'\nworksphere_http_failures_total '+failures+'\n');
  });
  app.get('/api/openapi.json',(_req,res)=>res.sendFile(fileURLToPath(new URL('../../docs/openapi.json',import.meta.url))));
  app.get('/api/docs',(_req,res)=>res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WorkSphere API</title><link rel="stylesheet" href="/api/swagger/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="/api/swagger/swagger-ui-bundle.js"></script><script src="/api/swagger-init.js"></script></body></html>`));
  app.get('/api/swagger-init.js',(_req,res)=>res.type('js').send("window.ui=SwaggerUIBundle({url:'/api/openapi.json',dom_id:'#swagger-ui',validatorUrl:null});"));
  app.get('/api/swagger/:asset', (req,res)=>{
    if(!['swagger-ui.css','swagger-ui-bundle.js'].includes(req.params.asset)) throw missing();
    res.sendFile(req.params.asset,{root:getAbsoluteFSPath()});
  });
  if(rate) app.use('/api',rateLimit({windowMs:60000,limit:300,standardHeaders:'draft-8',legacyHeaders:false,handler:(_q,_s,next)=>next(new Problem(429,'RATE_LIMIT','Too many requests. Try again shortly.'))}));
  app.post('/api/v1/webhooks/calendar',express.raw({type:'application/json',limit:'64kb'}),async(req,res)=>{
    if(!Buffer.isBuffer(req.body)||!signedWebhook(config.WEBHOOK_SECRET,req.get('x-event-time'),req.get('x-event-signature'),req.body)){
      throw new Problem(401,'INVALID_SIGNATURE','Signature verification failed.');
    }
    let value;
    try{value=JSON.parse(req.body.toString('utf8'));}
    catch{throw new Problem(422,'VALIDATION','The event is invalid.');}
    const event=z.strictObject({eventId:z.string().min(1).max(150),orgId:s.uuid,type:z.literal('calendar.synced')}).parse(value);
    const duplicate=await db.tx(async client=>{
      const {rowCount}=await client.query("INSERT INTO webhook_receipts(provider,event_id,org_id) VALUES('calendar',$1,$2) ON CONFLICT DO NOTHING",[event.eventId,event.orgId]);
      if(rowCount) await activity(client,event.orgId,null,event.type,event.orgId);
      return !rowCount;
    });
    if(!duplicate) bus.emit(event.orgId);
    res.json({data:{duplicate}});
  });
  app.post('/api/v1/webhooks/stripe',express.raw({type:'application/json',limit:'256kb'}),async(req,res)=>{
    res.json({data:await billing.webhook(req.get('stripe-signature'),req.body)});
  });
  app.use(express.json({limit:'64kb'}));
  app.use('/api',(req,_res,next)=>{
    if(!['GET','HEAD','OPTIONS'].includes(req.method)){
      const origin=req.get('origin');
      if(origin!==config.WEB_ORIGIN || !origin) throw forbidden();
    }
    next();
  });
  if(rate) app.use(['/api/v1/login','/api/v1/refresh','/api/v1/invitations/accept'],rateLimit({windowMs:60000,limit:20,standardHeaders:'draft-8',legacyHeaders:false,handler:(_q,_s,next)=>next(new Problem(429,'RATE_LIMIT','Try again in a minute.'))}));
  const cookies=(req,name)=>req.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
  const cookieOptions={httpOnly:true,secure:isSecure,sameSite:'strict',path:'/'};
  const set=(res,data)=>res.cookie('ws_access',data.access,{...cookieOptions,maxAge:600000}).cookie('ws_refresh',data.refresh,{...cookieOptions,maxAge:2592000000});
  const auth=async(req,_res,next)=>{
    const user=await session.authenticate(cookies(req,'ws_access'));
    if(!user) throw new Problem(401,'UNAUTHENTICATED','Sign in to continue.');
    req.user=user;
    next();
  };
  app.post('/api/v1/login',async(req,res)=>{
    const x=z.strictObject({email:s.email,password:s.password}).parse(req.body);
    const data=await session.login(x.email,x.password);
    if(!data) throw new Problem(401,'INVALID_LOGIN','Email or password is incorrect.');
    set(res,data).json({data:{signedIn:true}});
  });
  app.post('/api/v1/refresh',async(req,res)=>{
    const refresh=cookies(req,'ws_refresh');
    const data=refresh && await session.rotate(refresh);
    if(!data) throw new Problem(401,'UNAUTHENTICATED','Sign in to continue.');
    set(res,data).json({data:{signedIn:true}});
  });
  app.post('/api/v1/logout',async(req,res)=>{
    const user=await session.authenticate(cookies(req,'ws_access'));
    if(user) await session.revoke(user.session_id);
    else {
      const refresh=cookies(req,'ws_refresh');
      if(refresh) await db.query('UPDATE sessions SET revoked_at=now() WHERE revoked_at IS NULL AND refresh_hash=$1',[digest(refresh)]);
    }
    res.clearCookie('ws_access',cookieOptions).clearCookie('ws_refresh',cookieOptions).status(204).end();
  });
  app.post('/api/v1/invitations/accept',async(req,res)=>{
    const x=z.strictObject({token:z.string().regex(/^[\w-]{43}$/),name:s.name,password:s.password}).parse(req.body);
    const [hash,signedIn]=await Promise.all([passwordHash(x.password),session.authenticate(cookies(req,'ws_access'))]);
    const data=await db.tx(async client=>{
      const {rows:[invite]}=await client.query('SELECT * FROM invitations WHERE token_hash=$1 AND accepted_at IS NULL AND expires_at>now() FOR UPDATE',[digest(x.token)]);
      if(!invite) throw missing();
      let {rows:[user]}=await client.query('INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id',[invite.email,x.name,hash]);
      if(!user){
user=signedIn;
        if(user?.email!==invite.email) throw new Problem(409,'ACCOUNT_EXISTS','Sign in with the invited email before accepting.');
      }
      await client.query('INSERT INTO memberships VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[invite.org_id,user.id,invite.role]);
      await client.query('UPDATE invitations SET accepted_at=now() WHERE id=$1',[invite.id]);
      await activity(client,invite.org_id,user.id,'invitation.accepted',invite.id);
      return {accepted:true};
    });
    res.json({data});
  });
  app.get('/api/v1/me',auth,async(req,res)=>{
    const {rows}=await db.query('SELECT o.id,o.name,m.role FROM memberships m JOIN organizations o ON o.id=m.org_id WHERE m.user_id=$1 ORDER BY o.name,o.id',[req.user.id]);
    const {id,name,email,platform_admin}=req.user;
    res.json({data:{id,name,email,platform_admin,organizations:rows}});
  });
  app.get('/api/v1/organizations',auth,async(req,res)=>{
    if(!req.user.platform_admin) throw forbidden();
    const {limit,offset}=s.pagination.parse(req.query);
    const {rows}=await db.query('SELECT id,name FROM organizations ORDER BY name,id LIMIT $1 OFFSET $2',[limit,offset]);
    res.json({data:rows,meta:{limit,offset}});
  });
  app.post('/api/v1/organizations',auth,async(req,res)=>{
    if(!req.user.platform_admin) throw forbidden();
    const x=z.strictObject({name:s.name,ownerEmail:s.email}).parse(req.body);
    const result=await db.tx(async client=>{
      const {rows:[user]}=await client.query('SELECT id FROM users WHERE email=$1',[x.ownerEmail]);
      if(!user) throw missing();
      const {rows:[org]}=await client.query('INSERT INTO organizations(name) VALUES($1) RETURNING *',[x.name]);
      await client.query("INSERT INTO memberships VALUES($1,$2,'owner')",[org.id,user.id]);
      await activity(client,org.id,req.user.id,'organization.created',org.id);
      return org;
    });
    res.status(201).json({data:result});
  });
  app.use('/api/v1/orgs/:orgId',auth,organizations({db,store,config,bus,billing}));
  app.use((_req,_res,next)=>next(missing()));
  app.use((error,req,res,next)=>{
    if(res.headersSent) return next(error);
    let problem=error instanceof Problem?error:undefined;
    if(error instanceof ZodError) problem=new Problem(422,'VALIDATION','Check the submitted fields and try again.');
    if(error.type==='entity.parse.failed') problem=new Problem(400,'INVALID_JSON','The request body is invalid.');
    if(error.type==='entity.too.large') problem=new Problem(413,'TOO_LARGE','The request exceeds the size limit.');
    if(error.code==='23503') problem=missing();
    if(error.code==='23505') problem=new Problem(409,'ALREADY_EXISTS','A matching record already exists.');
    if(['57014','57P01','ECONNREFUSED','ETIMEDOUT','08006'].includes(error.code) || error.message?.includes('timeout exceeded')) problem=new Problem(503,'DATABASE_UNAVAILABLE','The workspace is temporarily unavailable.');
    if(!problem){
      logger.error(JSON.stringify({event:'unexpected_failure',requestId:req.requestId,code:error.code??'UNEXPECTED'}));
      problem=new Problem(500,'INTERNAL','Something went wrong. Try again or contact support.');
    }
    res.status(problem.status).json({error:{code:problem.code,message:problem.message,requestId:req.requestId}});
  });
  return app;
}
