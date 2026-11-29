import {activity} from './domain.mjs';
import {computeAnalytics} from './org.mjs';
import {inviteToken} from './security.mjs';

export async function completeJob(db,id,recovery,config,sendMail){
  return db.tx(async client=>{
    const {rows:[job]}=await client.query('SELECT * FROM outbox WHERE id=$1 AND recovery=$2 AND completed_at IS NULL AND failed_at IS NULL FOR UPDATE',[id,recovery]);
    if(!job) return false;
    const {payload:p,org_id:org,event_key:key}=job;
    if(job.kind==='notify'){
      await insertNotification(client,org,p.user,key,p.message);
    }else if(job.kind==='reminder'){
      const {rows:[task]}=await client.query("SELECT title FROM tasks WHERE org_id=$1 AND id=$2 AND version=$3 AND assignee_id=$4 AND status<>'done'",[org,p.task,p.version,p.user]);
      if(task) await insertNotification(client,org,p.user,key,'Due now · '+task.title);
    }else if(job.kind==='analytics'){
      const report=await computeAnalytics(client,org,config);
      await client.query(`INSERT INTO analytics_snapshots(org_id,report) VALUES($1,$2)
        ON CONFLICT(org_id) DO UPDATE SET report=EXCLUDED.report,generated_at=now()`,[org,report]);
    }else if(job.kind==='email'){
      if(!sendMail) throw Error('Mail service unavailable');
      const {rows:[invite]}=await client.query('SELECT email FROM invitations WHERE id=$1 AND org_id=$2 AND accepted_at IS NULL AND expires_at>now()',[p.invitation,org]);
      if(invite){
        const url=new URL('/invite#'+inviteToken(p.invitation,config),config.WEB_ORIGIN);
        await sendMail({to:invite.email,subject:'Your WorkSphere invitation',text:'Join your workspace: '+url,messageId:'<'+p.invitation+'@worksphere.example>'});
      }
    }else{
      throw Error('Unknown job kind');
    }
    await client.query('UPDATE outbox SET completed_at=now() WHERE id=$1',[id]);
    return true;
  });
}
function insertNotification(client,org,user,key,message){
  return client.query(`INSERT INTO notifications(org_id,user_id,event_key,message)
    SELECT org_id,user_id,$3,$4 FROM memberships WHERE org_id=$1 AND user_id=$2 ON CONFLICT(event_key) DO NOTHING`,[org,user,key,message]);
}

export async function failJob(db,id,recovery){
  return db.tx(async client=>{
    const {rows:[job]}=await client.query(`UPDATE outbox SET failed_at=now() WHERE id=$1 AND recovery=$2
      AND completed_at IS NULL AND failed_at IS NULL RETURNING org_id,kind`,[id,recovery]);
    if(job) await activity(client,job.org_id,null,'job.failed',id,{kind:job.kind});
  });
}
