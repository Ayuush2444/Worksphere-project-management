import {passwordHash} from './security.mjs';

export const fixturePassword='Orchard-demo-2026!';
const people=[
  ['maya@orchard.example','Maya Chen','owner'],['jules@orchard.example','Jules Reyes','manager'],
  ['sam@orchard.example','Sam Patel','member'],['nina@orchard.example','Nina Brooks','auditor'],
  ['alex@haven.example','Alex Noor','owner'],['admin@worksphere.example','Rene Ellis','platform']
];
const cards=[
  [0,1,'backlog','high','Draft partner rollout','Outline the handoff for early access partners.',8],
  [1,2,'backlog','normal','Plan the next research round','Choose the pilot cohort and schedule interviews.',12],
  [0,0,'backlog','low','Archive discovery notes','Make the findings available to the delivery team.',14],
  [0,2,'active','high','Finalize launch checklist','Confirm owners for release day and follow-up.',2],
  [1,1,'active','normal','Prototype the intake flow','Validate the first-pass experience with two teams.',3],
  [0,0,'active','normal','Prepare stakeholder briefing','Build an update on scope, milestones, and risks.',5],
  [1,2,'review','high','Review accessibility findings','Verify the fixes from the keyboard and contrast audit.',1],
  [0,1,'review','normal','Approve release notes','Check terminology and planned availability.',4],
  [0,2,'done','normal','Publish the project charter','Shared the project goals, scope, and owner list.',-1],
  [1,0,'done','low','Map stakeholder needs','Consolidated the notes from discovery interviews.',-3],
  [0,1,'done','normal','Set baseline milestones','Agreed on a delivery calendar with the project team.',-2]
];
export async function seed(db){
  const hash=await passwordHash(fixturePassword);
  return db.tx(async client=>{
    const {rows:[{count}]}=await client.query('SELECT count(*) AS count FROM users');
    if(Number(count)) throw Error('Seed requires an empty database.');
    const {rows:orgs}=await client.query("INSERT INTO organizations(name) VALUES ('Orchard Studio'),('Haven Works') RETURNING *");
    const users=[];
    for(const [i,[email,name,role]] of people.entries()){
      const {rows:[user]}=await client.query('INSERT INTO users(email,name,password_hash,platform_admin) VALUES($1,$2,$3,$4) RETURNING id,name',[email,name,hash,role==='platform']);
      users.push(user);
      if(role!=='platform') await client.query('INSERT INTO memberships VALUES($1,$2,$3)',[orgs[i===4?1:0].id,user.id,role]);
    }
    const {rows:projects}=await client.query(`INSERT INTO projects(org_id,name,description)
      VALUES($1,'Atlas Launch','Coordinate the release of the Atlas program.'),
      ($1,'Field Research','Run discovery and shape the next intake experience.'),
      ($2,'Harbor Internal','Private workspace belonging to Haven Works.') RETURNING *`,orgs.map(o=>o.id));
    await client.query("INSERT INTO teams(org_id,name) VALUES($1,'Delivery'),($1,'Design'),($2,'Operations')",orgs.map(o=>o.id));
    await client.query("INSERT INTO milestones(org_id,project_id,name,due_at) VALUES($1,$2,'Launch readiness',now()+interval '10 days')",[orgs[0].id,projects[0].id]);
    const tasks=[];
    for(const [project,assignee,status,priority,title,description,day] of cards){
      const {rows:[task]}=await client.query(`INSERT INTO tasks(org_id,project_id,assignee_id,status,priority,title,description,due_at,started_at,completed_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,now()+$8*interval '1 day',
        CASE WHEN $4<>'backlog' THEN now()-interval '4 days' END,
        CASE WHEN $4='done' THEN now()-interval '1 day' END) RETURNING *`,[orgs[0].id,projects[project].id,users[assignee].id,status,priority,title,description,day]);
      tasks.push(task);
    }
    await client.query("INSERT INTO tasks(org_id,project_id,title) VALUES($1,$2,'Harbor budget review')",[orgs[1].id,projects[2].id]);
    await client.query("INSERT INTO comments(org_id,task_id,author_id,body) VALUES($1,$2,$3,'Please confirm the release owner before the review.')",[orgs[0].id,tasks[3].id,users[0].id]);
    await client.query("INSERT INTO workflow_rules(org_id,name,trigger_status,message) VALUES($1,'Review handoff','review','Your task is ready for review.')",[orgs[0].id]);
    await client.query("INSERT INTO activity(org_id,actor_id,action,entity_id) VALUES($1,$2,'project.created',$3)",[orgs[0].id,users[0].id,projects[0].id]);
    return {orgs,users,projects,tasks};
  });
}
