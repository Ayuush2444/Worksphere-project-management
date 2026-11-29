export class Problem extends Error {
  constructor(status,code,message){
    super(message);
    this.status=status;
    this.code=code;
  }
}
export const missing=()=>new Problem(404,'NOT_FOUND','This item could not be found.');
export const forbidden=()=>new Problem(403,'FORBIDDEN','You do not have permission for this action.');
export const conflict=()=>new Problem(409,'STALE_TASK','This task changed. Refresh it before trying again.');

export async function activity(client,org,actor,action,entity,detail={}){
  await client.query('INSERT INTO activity(org_id,actor_id,action,entity_id,detail) VALUES ($1,$2,$3,$4,$5)',[org,actor,action,entity,detail]);
}

export async function enqueue(client,org,kind,key,payload,runAt=null){
  await client.query(`INSERT INTO outbox(org_id,kind,event_key,payload,run_at)
    VALUES ($1,$2,$3,$4,COALESCE($5,now())) ON CONFLICT(event_key) DO NOTHING`,[org,kind,key,payload,runAt]);
}

const transitions={
  backlog:['active'],
  active:['backlog','review'],
  review:['active','done'],
  done:['active']
};

export async function updateTask(db,org,actor,id,input,member){
  return db.tx(async client=>{
    const {rows:[before]}=await client.query('SELECT * FROM tasks WHERE org_id=$1 AND id=$2 FOR UPDATE',[org,id]);
    if(!before) throw missing();
    if(member && (before.assignee_id!==actor || Object.keys(input).some(k=>!['status','version'].includes(k)))) throw forbidden();
    if(before.version!==input.version) throw conflict();
    const status=input.status??before.status;
    if(status!==before.status && !transitions[before.status].includes(status)){
      throw new Problem(422,'INVALID_TRANSITION','This stage cannot move directly to the selected stage.');
    }
    const {rows:[after]}=await client.query(`UPDATE tasks SET title=$1,description=$2,status=$3,priority=$4,assignee_id=$5,due_at=$6,
      started_at=CASE WHEN $3='active' THEN COALESCE(started_at,now()) ELSE started_at END,
      completed_at=CASE WHEN $3='done' THEN COALESCE(completed_at,now()) ELSE NULL END,
      version=version+1,updated_at=now() WHERE org_id=$7 AND id=$8 AND version=$9 RETURNING *`,[
      input.title??before.title,input.description??before.description,status,input.priority??before.priority,
      input.assigneeId===undefined?before.assignee_id:input.assigneeId,input.dueAt===undefined?before.due_at:input.dueAt,
      org,id,input.version
    ]);
    if(!after) throw conflict();
    await activity(client,org,actor,'task.updated',id,{version:after.version,before:{title:before.title,description:before.description,status:before.status,priority:before.priority,assignee:before.assignee_id,dueAt:before.due_at},after:{title:after.title,description:after.description,status:after.status,priority:after.priority,assignee:after.assignee_id,dueAt:after.due_at}});
    if(after.assignee_id){
      const prefix='task:'+id+':'+after.version;
      if(before.assignee_id!==after.assignee_id || before.status!==status){
        await enqueue(client,org,'notify',prefix+':update',{user:after.assignee_id,message:after.title+' · '+status});
      }
      if(before.status!==status){
        const {rows}=await client.query('SELECT id,message FROM workflow_rules WHERE org_id=$1 AND enabled AND trigger_status=$2',[org,status]);
        for(const rule of rows) await enqueue(client,org,'notify',prefix+':rule:'+rule.id,{user:after.assignee_id,message:rule.message});
      }
      if(after.due_at && status!=='done'){
        await enqueue(client,org,'reminder',prefix+':reminder',{user:after.assignee_id,task:id,version:after.version},after.due_at);
      }
    }
    return after;
  });
}
