import {Router,raw} from 'express';
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import * as s from './schema.mjs';
import {activity,enqueue,forbidden,missing,Problem,updateTask} from './domain.mjs';
import {digest,inviteToken} from './security.mjs';
import {analytics} from './integrations.mjs';

export function organizations({db,store,config,bus,billing}){
  const router=Router({mergeParams:true});
  router.use(async(req,res,next)=>{
    req.org=s.uuid.parse(req.params.orgId);
    const {rows:[row]}=await db.query('SELECT role FROM memberships WHERE org_id=$1 AND user_id=$2',[req.org,req.user.id]);
    if(!row) throw missing();
    req.role=row.role;
    next();
  });
  const write=req=>{if(req.role==='auditor') throw forbidden();};
  const manage=req=>{if(!['manager','owner'].includes(req.role)) throw forbidden();};
  const owner=req=>{if(req.role!=='owner') throw forbidden();};
  const id=req=>s.uuid.parse(req.params.id);
  const send=(res,data,status=200)=>res.status(status).json({data});
  router.get('/billing',async(req,res)=>{owner(req);send(res,await billing.read(req.org));});
  router.post('/billing/checkout',async(req,res)=>{owner(req);send(res,await billing.checkout(req.org),201);});
  router.post('/billing/portal',async(req,res)=>{owner(req);send(res,await billing.portal(req.org),201);});
  const audit=async(req,action,callback)=>{
    const data=await db.tx(async client=>{
      const row=await callback(client);
      if(!row) throw missing();
      await activity(client,req.org,req.user.id,action,row.id);
      return row;
    });
    bus.emit(req.org);
    return data;
  };
  const list=(path,query)=>router.get(path,async(req,res)=>{
    const {limit,offset}=s.pagination.parse(req.query);
    const {rows}=await db.query(query,[req.org,limit,offset]);
    res.json({data:rows,meta:{limit,offset,next:rows.length===limit?offset+limit:null}});
  });
  list('/projects','SELECT * FROM projects WHERE org_id=$1 ORDER BY created_at DESC,id LIMIT $2 OFFSET $3');
  list('/teams','SELECT * FROM teams WHERE org_id=$1 ORDER BY name,id LIMIT $2 OFFSET $3');
  list('/milestones','SELECT * FROM milestones WHERE org_id=$1 ORDER BY due_at NULLS LAST,id LIMIT $2 OFFSET $3');
  list('/members',"SELECT u.id,u.name,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY u.name,u.id LIMIT $2 OFFSET $3");
  list('/rules','SELECT * FROM workflow_rules WHERE org_id=$1 ORDER BY name,id LIMIT $2 OFFSET $3');
  list('/activity','SELECT a.sequence,a.action,a.entity_id,a.created_at,u.name AS actor FROM activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.org_id=$1 ORDER BY sequence DESC LIMIT $2 OFFSET $3');
  router.get('/audit',async(req,res)=>{
    if(!['owner','auditor'].includes(req.role)) throw forbidden();
    const {limit,offset}=s.pagination.parse(req.query);
    const {rows}=await db.query('SELECT * FROM activity WHERE org_id=$1 ORDER BY sequence DESC LIMIT $2 OFFSET $3',[req.org,limit,offset]);
    res.json({data:rows,meta:{limit,offset}});
  });
  router.post('/projects',async(req,res)=>{
    manage(req);
    const x=z.strictObject({name:s.name,description:s.text.default('')}).parse(req.body);
    send(res,await audit(req,'project.created',async client=>(await client.query('INSERT INTO projects(org_id,name,description) VALUES($1,$2,$3) RETURNING *',[req.org,x.name,x.description])).rows[0]),201);
  });
  router.patch('/projects/:id',async(req,res)=>{
    manage(req);
    const x=z.strictObject({name:s.name,description:s.text}).parse(req.body);
    send(res,await audit(req,'project.updated',async client=>(await client.query('UPDATE projects SET name=$3,description=$4 WHERE org_id=$1 AND id=$2 RETURNING *',[req.org,id(req),x.name,x.description])).rows[0]));
  });
  router.post('/teams',async(req,res)=>{
    manage(req);
    const x=z.strictObject({name:s.name}).parse(req.body);
    send(res,await audit(req,'team.created',async client=>(await client.query('INSERT INTO teams(org_id,name) VALUES($1,$2) RETURNING *',[req.org,x.name])).rows[0]),201);
  });
  router.post('/teams/:id/members',async(req,res)=>{
    manage(req);
    const {userId}=z.strictObject({userId:s.uuid}).parse(req.body);
    send(res,await audit(req,'team.member_added',async client=>(await client.query('INSERT INTO team_members VALUES($1,$2,$3) RETURNING team_id AS id,user_id',[req.org,id(req),userId])).rows[0]),201);
  });
  router.post('/milestones',async(req,res)=>{
    manage(req);
    const x=z.strictObject({name:s.name,projectId:s.uuid,dueAt:s.date.optional()}).parse(req.body);
    send(res,await audit(req,'milestone.created',async client=>(await client.query('INSERT INTO milestones(org_id,project_id,name,due_at) VALUES($1,$2,$3,$4) RETURNING *',[req.org,x.projectId,x.name,x.dueAt??null])).rows[0]),201);
  });
  router.post('/invitations',async(req,res)=>{
    owner(req);
    const x=z.strictObject({email:s.email,role:s.role}).parse(req.body);
    const invitationId=randomUUID(), value=inviteToken(invitationId,config);
    const invitation=await audit(req,'invitation.created',async client=>{
      const {rows:[row]}=await client.query("INSERT INTO invitations(org_id,email,role,token_hash,expires_at,id) VALUES($1,$2,$3,$4,now()+interval '2 days',$5) RETURNING id,email,role,expires_at",[req.org,x.email,x.role,digest(value),invitationId]);
      await enqueue(client,req.org,'email','invite:'+row.id,{invitation:row.id});
      return row;
    });
    send(res,{...invitation,inviteUrl:new URL('/invite#'+value,config.WEB_ORIGIN).toString()},201);
  });
  router.post('/rules',async(req,res)=>{
    manage(req);
    const x=z.strictObject({name:s.name,status:s.status,message:z.string().trim().min(1).max(500)}).parse(req.body);
    send(res,await audit(req,'rule.created',async client=>(await client.query('INSERT INTO workflow_rules(org_id,name,trigger_status,message) VALUES($1,$2,$3,$4) RETURNING *',[req.org,x.name,x.status,x.message])).rows[0]),201);
  });
  router.patch('/rules/:id',async(req,res)=>{
    manage(req);
    const {enabled}=z.strictObject({enabled:z.boolean()}).parse(req.body);
    send(res,await audit(req,'rule.updated',async client=>(await client.query('UPDATE workflow_rules SET enabled=$3 WHERE org_id=$1 AND id=$2 RETURNING *',[req.org,id(req),enabled])).rows[0]));
  });
  router.get('/tasks',async(req,res)=>{
    const {limit,offset,projectId,status}=s.pagination.parse(req.query);
    const {rows}=await db.query(`SELECT t.*, p.name AS project_name,u.name AS assignee FROM tasks t JOIN projects p ON (t.org_id,t.project_id)=(p.org_id,p.id)
      LEFT JOIN users u ON u.id=t.assignee_id WHERE t.org_id=$1 AND ($4::uuid IS NULL OR t.project_id=$4) AND ($5::text IS NULL OR t.status=$5)
      ORDER BY t.created_at DESC,t.id LIMIT $2 OFFSET $3`,[req.org,limit,offset,projectId??null,status??null]);
    res.json({data:rows,meta:{limit,offset,next:rows.length===limit?offset+limit:null}});
  });
  router.get('/tasks/:id',async(req,res)=>{
    const {rows:[row]}=await db.query('SELECT * FROM tasks WHERE org_id=$1 AND id=$2',[req.org,id(req)]);
    if(!row) throw missing();
    send(res,row);
  });
  router.post('/tasks',async(req,res)=>{
    manage(req);
    const x=s.taskCreate.parse(req.body);
    send(res,await audit(req,'task.created',async client=>{
      const {rows:[row]}=await client.query(`INSERT INTO tasks(org_id,project_id,parent_id,milestone_id,assignee_id,title,description,priority,due_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[req.org,x.projectId,x.parentId??null,x.milestoneId??null,x.assigneeId??null,x.title,x.description??'',x.priority??'normal',x.dueAt??null]);
      if(row.assignee_id){
        await enqueue(client,req.org,'notify','task:'+row.id+':1:assignment',{user:row.assignee_id,message:'Assigned · '+row.title});
        if(row.due_at) await enqueue(client,req.org,'reminder','task:'+row.id+':1:reminder',{user:row.assignee_id,task:row.id,version:1},row.due_at);
      }
      return row;
    }),201);
  });
  router.patch('/tasks/:id',async(req,res)=>{
    write(req);
    const task=await updateTask(db,req.org,req.user.id,id(req),s.taskUpdate.parse(req.body),req.role==='member');
    bus.emit(req.org);
    send(res,task);
  });
  router.get('/tasks/:id/comments',async(req,res)=>{
    const {limit,offset}=s.pagination.parse(req.query);
    const {rows}=await db.query(`SELECT c.id,c.body,c.created_at,u.name AS author FROM comments c JOIN users u ON u.id=c.author_id
      WHERE c.org_id=$1 AND c.task_id=$2 ORDER BY c.created_at DESC,c.id LIMIT $3 OFFSET $4`,[req.org,id(req),limit,offset]);
    send(res,rows);
  });
  router.post('/tasks/:id/comments',async(req,res)=>{
    write(req);
    const {body}=z.strictObject({body:z.string().trim().min(1).max(4000)}).parse(req.body);
    send(res,await audit(req,'comment.created',async client=>(await client.query('INSERT INTO comments(org_id,task_id,author_id,body) VALUES($1,$2,$3,$4) RETURNING *',[req.org,id(req),req.user.id,body])).rows[0]),201);
  });
  router.get('/tasks/:id/attachments',async(req,res)=>{
    const {rows}=await db.query('SELECT id,name,bytes,created_at FROM attachments WHERE org_id=$1 AND task_id=$2 ORDER BY created_at DESC LIMIT 100',[req.org,id(req)]);
    send(res,rows);
  });
  router.post('/tasks/:id/attachments',raw({type:'application/octet-stream',limit:'5mb'}),async(req,res)=>{
    write(req);
    const task=id(req);
    let decoded;
    try{decoded=decodeURIComponent(req.get('x-file-name')??'');}catch{throw new Problem(422,'INVALID_FILE','Choose a file with a valid name.');}
    const filename=s.name.parse(decoded);
    if(!/^[\p{L}\p{N} ._()-]+$/u.test(filename) || !Buffer.isBuffer(req.body) || !req.body.length) throw new Problem(422,'INVALID_FILE','Choose a valid nonempty file.');
    if(!store) throw new Problem(503,'STORAGE_UNAVAILABLE','File storage is offline.');
    const {rowCount}=await db.query('SELECT id FROM tasks WHERE org_id=$1 AND id=$2',[req.org,task]);
    if(!rowCount) throw missing();
    const key=req.org+'/'+randomUUID();
    try{await store.put(key,req.body);}catch{throw new Problem(503,'STORAGE_UNAVAILABLE','File storage is temporarily unavailable.');}
    try{
      send(res,await audit(req,'attachment.created',async client=>(await client.query('INSERT INTO attachments(org_id,task_id,name,object_key,bytes) VALUES($1,$2,$3,$4,$5) RETURNING id,name,bytes,created_at',[req.org,task,filename,key,req.body.length])).rows[0]),201);
    }catch(error){
      await store.delete(key).catch(()=>{});
      throw error;
    }
  });
  router.get('/attachments/:id',async(req,res)=>{
    const {rows:[row]}=await db.query('SELECT name,object_key FROM attachments WHERE org_id=$1 AND id=$2',[req.org,id(req)]);
    if(!row) throw missing();
    if(!store) throw new Problem(503,'STORAGE_UNAVAILABLE','File storage is offline.');
    let object;
    try{object=await store.get(row.object_key);}catch{throw new Problem(503,'STORAGE_UNAVAILABLE','File storage is temporarily unavailable.');}
    res.attachment(row.name).type('application/octet-stream');
    await pipeline(object.Body,res);
  });
  router.get('/notifications',async(req,res)=>{
    const {limit,offset}=s.pagination.parse(req.query);
    const {rows}=await db.query('SELECT id,message,created_at,read_at FROM notifications WHERE org_id=$1 AND user_id=$2 ORDER BY created_at DESC,id LIMIT $3 OFFSET $4',[req.org,req.user.id,limit,offset]);
    send(res,rows);
  });
  router.patch('/notifications/:id',async(req,res)=>{
    const {rows:[row]}=await db.query('UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE org_id=$1 AND user_id=$2 AND id=$3 RETURNING id,read_at',[req.org,req.user.id,id(req)]);
    if(!row) throw missing();
    send(res,row);
  });
  router.get('/analytics',async(req,res)=>{
    const {rows:[snapshot]}=await db.query('SELECT report,generated_at FROM analytics_snapshots WHERE org_id=$1',[req.org]);
    if(snapshot) return send(res,snapshot);
    if(!config.ANALYTICS_URL) throw new Problem(503,'ANALYTICS_UNAVAILABLE','Analytics is offline.');
    const report=await computeAnalytics(db,req.org,config);
    send(res,{report,generated_at:new Date().toISOString()});
  });
  router.post('/analytics',async(req,res)=>{
    manage(req);
    await db.tx(client=>enqueue(client,req.org,'analytics','analytics:'+req.org+':'+Math.floor(Date.now()/60000),{}));
    send(res,{queued:true},202);
  });
  router.get('/jobs',async(req,res)=>{
    owner(req);
    const {rows}=await db.query('SELECT id,kind,failed_at,recovery FROM outbox WHERE org_id=$1 AND failed_at IS NOT NULL ORDER BY failed_at DESC LIMIT 100',[req.org]);
    send(res,rows);
  });
  router.post('/jobs/:id/retry',async(req,res)=>{
    owner(req);
    send(res,await audit(req,'job.retried',async client=>(await client.query(`UPDATE outbox SET failed_at=NULL,dispatched_at=NULL,run_at=now(),recovery=recovery+1
      WHERE org_id=$1 AND id=$2 AND failed_at IS NOT NULL RETURNING id,kind,recovery`,[req.org,id(req)])).rows[0]),202);
  });
  router.get('/events',async(req,res)=>{
    const event=()=>res.write('event: workspace\ndata: {}\n\n');
    if(bus.listenerCount(req.org)>=100) throw new Problem(503,'STREAM_CAPACITY','Live updates are busy. Try again shortly.');
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
    res.flushHeaders();
    event();
    bus.on(req.org,event);
    const timer=setInterval(()=>res.write(': heartbeat\n\n'),15000);
    const expiration=setTimeout(()=>res.end(),55000);
    res.on('close',()=>{clearInterval(timer);clearTimeout(expiration);bus.off(req.org,event);});
  });
  return router;
}
export async function computeAnalytics(db,org,config){
  const {rows}=await db.query('SELECT status,assignee_id,project_id,due_at,started_at,completed_at FROM tasks WHERE org_id=$1 ORDER BY id LIMIT 10001',[org]);
  if(rows.length>10000) throw new Problem(422,'REPORT_LIMIT','Use the streaming export processor for reports above 10,000 tasks.');
  try{return await analytics(config,rows);}catch{throw new Problem(503,'ANALYTICS_UNAVAILABLE','Analytics is temporarily unavailable.');}
}
