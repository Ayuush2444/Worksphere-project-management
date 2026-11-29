import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import supertest from 'supertest';
import {createHmac,randomUUID} from 'node:crypto';
import {createApp} from '../apps/api/app.mjs';
import {database} from '../apps/api/db.mjs';
import {fixturePassword,seed} from '../apps/api/fixtures.mjs';
import {completeJob,failJob} from '../apps/api/jobs.mjs';
import {embedded} from './embedded.mjs';

const config={WEB_ORIGIN:'http://localhost:3000',JWT_SECRET:'test-jwt-secret-12345678901234567890',WEBHOOK_SECRET:'webhook-secret-1234567890123456789'};
const logger={info(){},error(){}};
let db, app, fx, owner, manager, member, auditor, outsider, org, task;
const origin=req=>req.set('Origin',config.WEB_ORIGIN);
const cookies=result=>(result.headers['set-cookie']||[]).map(x=>x.split(';')[0]).join('; ');
async function sign(email){
  const agent=supertest.agent(app);
  const res=await origin(agent.post('/api/v1/login')).send({email,password:fixturePassword});
  expect(res.status).toBe(200);
  return agent;
}

describe('Core API and database',()=>{
  beforeAll(async()=>{
    db=process.env.TEST_DATABASE_URL?database(process.env.TEST_DATABASE_URL):await embedded();
    if(process.env.TEST_DATABASE_URL) await db.migrate();
    fx=await seed(db);
    app=createApp({db,config,logger,rate:false});
    org='/api/v1/orgs/'+fx.orgs[0].id;
    task=org+'/tasks/'+fx.tasks[3].id;
    [owner,manager,member,auditor,outsider]=await Promise.all(['maya@orchard.example','jules@orchard.example','sam@orchard.example','nina@orchard.example','alex@haven.example'].map(sign));
  },45000);
  afterAll(async()=>{await db?.close();});

  it('enforces origin, input validation, access control, and safe errors',async()=>{
    expect((await supertest(app).get(org+'/tasks')).status).toBe(401);
    expect((await outsider.get(org+'/tasks')).status).toBe(404);
    expect((await owner.post(org+'/teams').send({name:'Forged'})).status).toBe(403);
    expect((await origin(auditor.patch(task)).send({version:1,status:'review'})).status).toBe(403);
    expect((await origin(member.patch(task)).send({version:1,title:'Forbidden title'})).status).toBe(403);
    expect((await owner.get(org+'/tasks?limit=101')).body.error.code).toBe('VALIDATION');
    expect((await owner.get(org+'/tasks/'+randomUUID())).status).toBe(404);
    expect((await origin(manager.post(org+'/tasks')).send({projectId:fx.projects[2].id,title:'Wrong tenant'})).status).toBe(404);
    expect((await origin(manager.post(org+'/tasks')).send({projectId:fx.projects[0].id,title:'Wrong assignee',assigneeId:fx.users[4].id})).status).toBe(404);
    expect((await origin(manager.patch(task)).send({version:1,status:'done'})).body.error.code).toBe('INVALID_TRANSITION');
    expect((await owner.get(org+'/tasks?limit=2')).body.meta.next).toBe(2);
  });

  it('checks the full project, team, milestone, and subtask ownership chain',async()=>{
    const create=(who,path,body)=>origin(who.post(org+path)).send(body);
    const team=await create(manager,'/teams',{name:'Isolated team'});
    expect(team.status).toBe(201);
    expect((await create(manager,'/teams/'+team.body.data.id+'/members',{userId:fx.users[4].id})).status).toBe(404);
    expect((await create(manager,'/teams/'+team.body.data.id+'/members',{userId:fx.users[2].id})).status).toBe(201);
    expect((await create(manager,'/teams/'+team.body.data.id+'/members',{userId:fx.users[2].id})).status).toBe(409);
    expect((await create(manager,'/milestones',{name:'Foreign',projectId:fx.projects[2].id})).status).toBe(404);
    const milestone=await create(manager,'/milestones',{name:'Delivery checkpoint',projectId:fx.projects[0].id});
    expect(milestone.status).toBe(201);
    expect((await create(manager,'/tasks',{title:'Wrong project',projectId:fx.projects[1].id,milestoneId:milestone.body.data.id})).status).toBe(404);
    expect((await create(manager,'/tasks',{title:'Wrong parent',projectId:fx.projects[1].id,parentId:fx.tasks[3].id})).status).toBe(404);
    expect((await create(manager,'/tasks',{title:'Valid subtask',projectId:fx.projects[0].id,parentId:fx.tasks[3].id,milestoneId:milestone.body.data.id})).status).toBe(201);
    expect((await origin(auditor.patch(org+'/projects/'+fx.projects[0].id)).send({name:'No',description:''})).status).toBe(403);
    expect((await origin(manager.patch(org+'/projects/'+fx.projects[0].id)).send({name:'Atlas release',description:'Updated brief'})).status).toBe(200);
    expect((await manager.get(org+'/audit')).status).toBe(403);
    expect((await auditor.get(org+'/audit')).status).toBe(200);
  });

  it('isolates platform administration from tenant data and serves API documentation',async()=>{
    const admin=await sign('admin@worksphere.example');
    expect((await owner.get('/api/v1/organizations')).status).toBe(403);
    expect((await admin.get('/api/v1/organizations')).body.data).toHaveLength(2);
    expect((await admin.get(org+'/tasks')).status).toBe(404);
    const access=await origin(admin.post('/api/v1/organizations')).send({name:'Studio Field',ownerEmail:'maya@orchard.example'});
    expect(access.status).toBe(201);
    expect((await owner.get('/api/v1/orgs/'+access.body.data.id+'/tasks')).body.data).toEqual([]);
    const spec=await supertest(app).get('/api/openapi.json');
    expect(spec.body.openapi).toBe('3.1.0');
    expect(spec.body.paths['/orgs/{orgId}/tasks/{id}'].patch.responses[409]).toBeDefined();
    expect((await supertest(app).get('/api/docs')).status).toBe(200);
    expect((await supertest(app).get('/api/swagger/swagger-ui.css')).status).toBe(200);
  });

  it('commits one of twenty simultaneous changes with one audit record and exactly-once inbox effects',async()=>{
    const attempts=await Promise.all(Array.from({length:20},(_,i)=>origin((i%2?owner:manager).patch(task)).send({version:1,status:'review',title:'Concurrent update '+i})));
    expect(attempts.filter(x=>x.status===200)).toHaveLength(1);
    expect(attempts.filter(x=>x.status===409)).toHaveLength(19);
    expect(attempts.filter(x=>x.status===409).every(x=>x.body.error.code==='STALE_TASK')).toBe(true);
    const latest=await owner.get(task);
    expect(latest.body.data.version).toBe(2);
    const events=await db.query("SELECT detail FROM activity WHERE entity_id=$1 AND action='task.updated'",[fx.tasks[3].id]);
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0].detail.before.title).toBe(fx.tasks[3].title);
    expect(events.rows[0].detail.after.title).toBe(latest.body.data.title);
    const pending=await db.query("SELECT id FROM outbox WHERE kind='notify' ORDER BY event_key");
    expect(pending.rows).toHaveLength(2);
    for(const {id} of pending.rows){
      const outcomes=await Promise.all(Array.from({length:8},()=>completeJob(db,id,0,config,null)));
      expect(outcomes.filter(Boolean)).toHaveLength(1);
    }
    expect((await member.get(org+'/notifications')).body.data).toHaveLength(2);
    expect((await manager.get(org+'/notifications')).body.data).toHaveLength(0);
  });

  it('rotates a refresh token, revokes on replay, and invalidates access immediately',async()=>{
    const client=supertest(app);
    const login=await origin(client.post('/api/v1/login')).send({email:'maya@orchard.example',password:fixturePassword});
    const original=cookies(login);
    expect(login.headers['set-cookie']).toHaveLength(2);
    expect(login.headers['set-cookie'].every(value=>value.includes('HttpOnly')&&value.includes('SameSite=Strict'))).toBe(true);
    const rotated=await origin(client.post('/api/v1/refresh')).set('Cookie',original);
    expect(rotated.status).toBe(200);
    const replacement=cookies(rotated);
    expect((await client.get('/api/v1/me').set('Cookie',replacement)).status).toBe(200);
    expect((await origin(client.post('/api/v1/refresh')).set('Cookie',original)).status).toBe(401);
    expect((await client.get('/api/v1/me').set('Cookie',replacement)).status).toBe(401);
  });

  it('revokes a session when two requests race to rotate the same refresh token',async()=>{
    const client=supertest(app);
    const login=await origin(client.post('/api/v1/login')).send({email:'maya@orchard.example',password:fixturePassword});
    const old=cookies(login);
    const rotate=()=>origin(client.post('/api/v1/refresh')).set('Cookie',old);
    const results=await Promise.all([rotate(),rotate()]);
    expect(results.map(x=>x.status).sort()).toEqual([200,401]);
    const winner=cookies(results.find(x=>x.status===200));
    expect((await client.get('/api/v1/me').set('Cookie',winner)).status).toBe(401);
  });

  it('accepts an invitation once, retries a failed mail job under owner control, and preserves safe logs',async()=>{
    const created=await origin(owner.post(org+'/invitations')).send({email:'recruit@orchard.example',role:'member'});
    expect(created.status).toBe(201);
    const {id,inviteUrl}=created.body.data;
    const token=new URL(inviteUrl).hash.slice(1);
    const {rows:[job]}=await db.query('SELECT * FROM outbox WHERE event_key=$1',['invite:'+id]);
    expect(JSON.stringify(job.payload)).not.toContain(token);
    await expect(completeJob(db,job.id,0,config,async()=>{throw Error('provider unavailable');})).rejects.toThrow();
    await failJob(db,job.id,0);
    expect((await manager.get(org+'/jobs')).status).toBe(403);
    expect((await owner.get(org+'/jobs')).body.data).toHaveLength(1);
    expect((await origin(owner.post(org+'/jobs/'+job.id+'/retry'))).status).toBe(202);
    expect(await completeJob(db,job.id,0,config,null)).toBe(false);
    const sent=[];
    expect(await completeJob(db,job.id,1,config,async message=>sent.push(message))).toBe(true);
    expect(sent[0].text).toContain(inviteUrl);
    const claim=()=>origin(supertest(app).post('/api/v1/invitations/accept')).send({name:'New Recruit',token,password:fixturePassword});
    const valid=await Promise.all([claim(),claim()]);
    expect(valid.map(x=>x.status).sort()).toEqual([200,404]);
  });

  it('deduplicates verified provider events and rejects altered signatures',async()=>{
    const path='/api/v1/webhooks/calendar';
    const stamp=String(Math.floor(Date.now()/1000));
    const event=JSON.stringify({orgId:fx.orgs[0].id,type:'calendar.synced',eventId:'test-calendar'});
    const sign=(body,time)=>createHmac('sha256',config.WEBHOOK_SECRET).update(time+'.'+body).digest('hex');
    const send=(signature,time=stamp)=>supertest(app).post(path).type('json').set('x-event-time',time).set('x-event-signature',signature).send(event);
    expect((await send('a'.repeat(64))).status).toBe(401);
    const stale=String(Number(stamp)-301);
    expect((await send(sign(event,stale),stale)).status).toBe(401);
    const accepted=await Promise.all(Array.from({length:10},()=>send(sign(event,stamp))));
    expect(accepted.filter(x=>x.body.data?.duplicate===false)).toHaveLength(1);
    expect(accepted.filter(x=>x.body.data?.duplicate===true)).toHaveLength(9);
  });

  it('preserves tenant isolation on attachments and responds to database failure',async()=>{
    const stored=new Map();
    const integrated=createApp({db,config,logger,rate:false,store:{put:async(key,body)=>stored.set(key,body)}});
    const login=async email=>cookies(await origin(supertest(integrated).post('/api/v1/login')).send({email,password:fixturePassword}));
    const ownerCookies=await login('maya@orchard.example');
    const attackerCookies=await login('alex@haven.example');
    const upload=(path,cookie)=>origin(supertest(integrated).post(path)).set('Cookie',cookie).type('application/octet-stream').set('x-file-name','checklist.txt').send(Buffer.from('synthetic attachment'));
    expect((await upload(task+'/attachments',attackerCookies)).status).toBe(404);
    expect((await upload(task+'/attachments',ownerCookies)).status).toBe(201);
    expect(stored.size).toBe(1);
    const offline=createApp({db:{query:async()=>{throw Object.assign(Error('internal db secret'),{code:'57014'});}},config,logger,rate:false});
    expect((await supertest(offline).get('/healthz')).status).toBe(200);
    expect((await supertest(offline).get('/readyz')).status).toBe(503);
    const res=await supertest(offline).get(org+'/tasks').set('Cookie',ownerCookies);
    expect(res.status).toBe(503);
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
    expect(res.text).not.toContain('internal db secret');
  });
});
