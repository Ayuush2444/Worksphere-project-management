'use client';
import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {date} from './model';
import type {Entry,Report} from './model';
import {request,submit} from './transport';
import {Modal} from './ui';

const routes:Record<string,string>={Projects:'projects',Teams:'teams',Milestones:'milestones',Activity:'activity',Automations:'rules',Analytics:'analytics',Inbox:'notifications','Audit log':'audit','Failed jobs':'jobs',Organizations:'organizations'};
export function Module({section,orgId,manage,members,projects,openProject}:{section:string;orgId:string;manage:boolean;members:Entry[];projects:Entry[];openProject:(id:string)=>void}){
  const [offset,setOffset]=useState(0);
  const [editing,setEditing]=useState<Entry|null>(null);
  const base=section==='Organizations'?'':'/orgs/'+orgId;
  const route=routes[section];
  const client=useQueryClient();
  const pageable=!['Analytics','Failed jobs'].includes(section);
  const content=useQuery({queryKey:[orgId,route,offset],queryFn:()=>request<Entry[]|Report>(base+'/'+route+(pageable?'?limit=30&offset='+offset:'')),refetchInterval:section==='Analytics'||section==='Inbox'?15000:false});
  const write=useMutation({mutationFn:({path,body,method}:{path:string;body?:unknown;method?:string})=>submit(base+path,body,method),onSuccess:()=>client.invalidateQueries({queryKey:[orgId]})});
  const save=useMutation({mutationFn:(form:FormData)=>submit(base+'/projects/'+editing?.id,Object.fromEntries(form),'PATCH'),
    onSuccess:async()=>{await client.invalidateQueries({queryKey:[orgId]});setEditing(null);}});
  if(content.isPending) return <p role="status">Loading {section.toLowerCase()}…</p>;
  if(content.error) return <p className="error" role="alert">{content.error.message} <button onClick={()=>content.refetch()}>Retry</button></p>;
  return <>
    {write.error&&<p className="error" role="alert">{write.error.message}</p>}
    {section==='Analytics'&&manage&&<div className="section-actions"><button disabled={write.isPending} onClick={()=>write.mutate({path:'/analytics'})}>Refresh report</button>{write.isSuccess&&<span role="status">Report refresh queued</span>}</div>}
    {Array.isArray(content.data)?<><div className="record-list">{content.data.map(item=><article className="record" key={item.id||item.sequence}><div><h2>{item.name||item.message||item.action?.replaceAll('.',' ')||item.kind}</h2><small>{[item.actor,item.role,item.trigger_status,date(item.due_at||item.created_at||item.failed_at)].filter(Boolean).join(' · ')}</small>{item.description&&<p>{item.description}</p>}</div>
      {section==='Projects'&&<div className="inline"><button onClick={()=>openProject(item.id)}>View tasks</button>{manage&&<button onClick={()=>{save.reset();setEditing(item);}}>Edit project</button>}</div>}
      {section==='Teams'&&manage&&<form className="inline" onSubmit={e=>{e.preventDefault();write.mutate({path:'/teams/'+item.id+'/members',body:{userId:new FormData(e.currentTarget).get('userId')}});}}><select name="userId" aria-label={'Add member to '+item.name} required><option value="">Choose member</option>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select><button disabled={write.isPending}>Add</button></form>}
      {section==='Automations'&&manage&&<button disabled={write.isPending} onClick={()=>write.mutate({path:'/rules/'+item.id,body:{enabled:!item.enabled},method:'PATCH'})}>{item.enabled?'Disable':'Enable'}</button>}
      {section==='Inbox'&&!item.read_at&&<button disabled={write.isPending} onClick={()=>write.mutate({path:'/notifications/'+item.id,method:'PATCH'})}>Mark as read</button>}
      {section==='Failed jobs'&&<button disabled={write.isPending} onClick={()=>write.mutate({path:'/jobs/'+item.id+'/retry'})}>Retry</button>}
    </article>)}{!content.data.length&&<p className="empty">Nothing to show here yet.</p>}</div>
    {pageable&&(offset>0||content.data.length===30)&&<div className="pager"><button disabled={offset===0} onClick={()=>setOffset(offset-30)}>Previous</button><button disabled={content.data.length!==30} onClick={()=>setOffset(offset+30)}>Next</button></div>}</>:content.data&&<Analytics report={content.data.report} members={members} projects={projects}/>}
    {editing&&<Modal title="Edit project" close={()=>setEditing(null)}><form className="stack" onSubmit={e=>{e.preventDefault();save.mutate(new FormData(e.currentTarget));}}>
      <label>Name<input name="name" defaultValue={editing.name} maxLength={140} required/></label>
      <label>Description<textarea name="description" defaultValue={editing.description} maxLength={8000}/></label>
      {save.error&&<p className="error" role="alert">{save.error.message}</p>}
      <button className="primary" disabled={save.isPending}>Save project</button>
    </form></Modal>}
  </>;
}
function Analytics({report,members,projects}:{report:Report['report'];members:Entry[];projects:Entry[]}){
  return <><div className="summary"><div className="summary-card"><span>Total tasks</span><strong>{report.total}</strong></div><div className="summary-card"><span>Overdue</span><strong>{report.overdue}</strong></div><div className="summary-card"><span>Average cycle time</span><strong>{report.cycle_time_hours===null?'—':report.cycle_time_hours+' h'}</strong></div><div className="summary-card accent"><span>On-time delivery</span><strong>{report.on_time_percent===null?'—':report.on_time_percent+'%'}</strong></div></div>
    <div className="analytics-grid"><section className="record-list"><h2>Workload</h2>{Object.entries(report.workload).map(([id,count])=><div className="record" key={id}>{members.find(m=>m.id===id)?.name??(id==='unassigned'?'Unassigned':id)} <strong>{count}</strong></div>)}</section><section className="record-list"><h2>Project health</h2>{Object.entries(report.project_health).map(([id,row])=><div className="record" key={id}>{projects.find(m=>m.id===id)?.name??id}<span>{row.done}/{row.total} done · {row.overdue} overdue</span></div>)}</section></div></>;
}
