'use client';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {useState} from 'react';
import {date,dueDate,stages,transitions} from './model';
import type {Entry,Task,Org} from './model';
import {ApiError,request,submit} from './transport';
import {Modal} from './ui';

function People({members,current}:{members:Entry[];current?:string}){
  return <label>Assignee<select name="assigneeId" defaultValue={current??''}><option value="">Unassigned</option>{members.map(m=><option value={m.id} key={m.id}>{m.name}</option>)}</select></label>;
}
function Priority({current='normal'}:{current?:string}){
  return <label>Priority<select name="priority" defaultValue={current}><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></label>;
}
const message=(error:Error|null)=>error&&<p role="alert" className="error">{error.message}</p>;

export function CreateDialog({title,section,orgId,projects,members,initialProject,close}:{title:string;section:string;orgId:string;projects:Entry[];members:Entry[];initialProject:string;close:()=>void}){
  const client=useQueryClient();
  const [project,setProject]=useState(initialProject);
  const base='/orgs/'+orgId;
  const board=section==='Board';
  const milestones=useQuery({queryKey:[orgId,'milestone-options'],queryFn:()=>request<Entry[]>(base+'/milestones?limit=100'),enabled:board&&!!project});
  const parents=useQuery({queryKey:[orgId,'parent-options',project],queryFn:()=>request<Task[]>(base+'/tasks?projectId='+project+'&limit=100'),enabled:board&&!!project});
  const mutation=useMutation({mutationFn:async(form:FormData)=>{
    const fields=Object.fromEntries(form);
    let body:Record<string,unknown>=fields;
    let path=section.toLowerCase();
    if(board){
      path='tasks';
      body={title:fields.title,projectId:fields.projectId,description:fields.description,priority:fields.priority,assigneeId:fields.assigneeId||null,parentId:fields.parentId||undefined,milestoneId:fields.milestoneId||undefined,dueAt:dueDate(form.get('dueAt'))};
    }
    if(section==='Milestones') body={name:fields.name,projectId:fields.projectId,dueAt:dueDate(form.get('dueAt'))};
    if(section==='Automations') path='rules';
    await submit((section==='Organizations'?'':base)+'/'+path,body);
  },onSuccess:async()=>{await client.invalidateQueries({queryKey:[orgId]});close();}});
  return <Modal title={title} close={close}><form className="stack" onSubmit={e=>{e.preventDefault();mutation.mutate(new FormData(e.currentTarget));}}>
    <label>{board?'Title':'Name'}<input name={board?'title':'name'} maxLength={140} required/></label>
    {(board||section==='Milestones')&&<><label>Project<select name="projectId" value={project} onChange={e=>setProject(e.target.value)} required><option value="">Choose project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Due date<input type="date" name="dueAt"/></label></>}
    {(board||section==='Projects')&&<label>Description<textarea name="description" maxLength={8000}/></label>}
    {board&&<><div className="inline"><Priority/><People members={members}/></div><label>Parent task<select name="parentId" key={'p'+project}><option value="">None</option>{parents.data?.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label><label>Milestone<select name="milestoneId" key={'m'+project}><option value="">None</option>{milestones.data?.filter(m=>m.project_id===project).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label></>}
    {section==='Automations'&&<><label>When a task enters<select name="status">{stages.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select></label><label>Message<textarea name="message" maxLength={500} required/></label></>}
    {section==='Organizations'&&<label>Existing owner email<input name="ownerEmail" type="email" required/></label>}
    {message(mutation.error)}<button className="primary" disabled={mutation.isPending}>{mutation.isPending?'Creating…':'Create'}</button>
  </form></Modal>;
}

export function InviteDialog({base,close}:{base:string;close:()=>void}){
  const invite=useMutation({mutationFn:(form:FormData)=>submit<{inviteUrl:string}>(base+'/invitations',Object.fromEntries(form))});
  return <Modal title="Invite member" close={close}><form className="stack" onSubmit={e=>{e.preventDefault();invite.mutate(new FormData(e.currentTarget));}}><label>Email<input name="email" type="email" required/></label><label>Role<select name="role"><option value="member">Team member</option><option value="manager">Project manager</option><option value="auditor">Auditor</option></select></label>
    {message(invite.error)}{invite.data&&<label>Share invitation link<input readOnly value={invite.data.inviteUrl} onFocus={e=>e.target.select()}/></label>}
    <button className="primary" disabled={invite.isPending}>Create invitation</button></form></Modal>;
}

export function TaskDialog({id,org,user,members,close}:{id:string;org:Org;user:string;members:Entry[];close:()=>void}){
  const client=useQueryClient();
  const path='/orgs/'+org.id+'/tasks/'+id;
  const key=[org.id,'task',id];
  const task=useQuery({queryKey:key,queryFn:()=>request<Task>(path)});
  const comments=useQuery({queryKey:[...key,'comments'],queryFn:()=>request<{id:string;body:string;author:string}[]>(path+'/comments')});
  const files=useQuery({queryKey:[...key,'attachments'],queryFn:()=>request<{id:string;name:string;bytes:number}[]>(path+'/attachments')});
  const change=useMutation({mutationFn:({suffix='',options}:{suffix?:string;options:RequestInit})=>request(path+suffix,options),onSuccess:()=>client.invalidateQueries({queryKey:[org.id]})});
  const data=task.data;
  const manage=['owner','manager'].includes(org.role);
  const canMove=manage||org.role==='member'&&data?.assignee_id===user;
  const write=org.role!=='auditor';
  return <Modal title={data?.title||'Task details'} close={close}>
    {message(task.error)}{task.isPending&&<p role="status">Loading task…</p>}
    {data&&<div className="stack">
      <div className="task-meta"><span className={'priority '+data.priority}>{data.priority} priority</span><span>Version {data.version}</span>{data.due_at&&<span>Due {date(data.due_at)}</span>}</div>
      {canMove?<form className="stack" key={data.version} onSubmit={e=>{
        e.preventDefault();const form=new FormData(e.currentTarget);
        const patch:Record<string,unknown>={version:data.version,status:form.get('status')};
        if(manage) Object.assign(patch,{title:form.get('title'),description:form.get('description'),priority:form.get('priority'),assigneeId:form.get('assigneeId')||null,dueAt:dueDate(form.get('dueAt'))});
        change.mutate({options:{method:'PATCH',body:JSON.stringify(patch)}});
      }}>
        {manage?<><label>Title<input name="title" required maxLength={140} defaultValue={data.title}/></label><label>Description<textarea name="description" maxLength={8000} defaultValue={data.description}/></label><div className="inline"><People members={members} current={data.assignee_id}/><Priority current={data.priority}/></div><label>Due date<input name="dueAt" type="date" defaultValue={data.due_at?.slice(0,10)}/></label></>:<p>{data.description}</p>}
        <label>Stage<select name="status" defaultValue={data.status}>{stages.filter(s=>s.key===data.status||transitions[data.status].includes(s.key)).map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        <button className="primary" disabled={change.isPending}>Save changes</button>
      </form>:<p>{data.description||'No description.'}</p>}
      {message(change.error)}{change.error instanceof ApiError&&change.error.status===409&&<button onClick={()=>{change.reset();void task.refetch();}}>Reload task</button>}
      <section className="detail-section"><h3>Comments</h3>{message(comments.error)}{comments.data?.map(c=><div className="comment" key={c.id}><strong>{c.author}</strong><p>{c.body}</p></div>)}
        {write&&<form className="stack" onSubmit={e=>{
          e.preventDefault();const form=e.currentTarget;
          change.mutate({suffix:'/comments',options:{method:'POST',body:JSON.stringify({body:new FormData(form).get('body')})}},{onSuccess:()=>form.reset()});
        }}><label>Add comment<textarea name="body" required maxLength={4000}/></label><button disabled={change.isPending}>Post comment</button></form>}
      </section>
      <section className="detail-section"><h3>Attachments</h3>{message(files.error)}{files.data?.map(file=><p key={file.id}><a href={'/api/v1/orgs/'+org.id+'/attachments/'+file.id}>{file.name}</a> · {file.bytes} B</p>)}
        {write&&<form className="stack" onSubmit={e=>{
          e.preventDefault();const form=e.currentTarget;const file=new FormData(form).get('file');
          if(file instanceof File&&file.size) change.mutate({suffix:'/attachments',options:{method:'POST',headers:{'content-type':'application/octet-stream','x-file-name':encodeURIComponent(file.name)},body:file}},{onSuccess:()=>form.reset()});
        }}><label>Choose file<input type="file" name="file" required/></label><button disabled={change.isPending}>Upload file</button></form>}
      </section>
    </div>}
  </Modal>;
}
