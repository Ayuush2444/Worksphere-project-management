'use client';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useEffect,useState} from 'react';
import {initials,stages} from './model';
import type {Identity,Entry,Task} from './model';
import {request} from './transport';
import {TaskCard} from './ui';
import {CreateDialog,InviteDialog,TaskDialog} from './dialogs';
import {Module} from './modules';
import {Billing} from './billing';

const groups=[
  ['Workspace',[['Board','▦'],['Projects','▣'],['Teams','♧'],['Milestones','◇'],['Activity','≋']]],
  ['Operations',[['Automations','ϟ'],['Analytics','▥'],['Inbox','◉'],['Billing','◇'],['Audit log','≡'],['Failed jobs','!']]],
  ['Platform',[['Organizations','◎']]]
] as const;
const createLabels:Record<string,string>={Board:'New task',Projects:'New project',Teams:'New team',Milestones:'New milestone',Automations:'New rule',Organizations:'New organization'};
export function Workspace({identity,logout}:{identity:Identity;logout:()=>Promise<void>}){
  const [billingReturn]=useState(()=>{
    if(typeof window==='undefined') return undefined;
    const params=new URLSearchParams(window.location.search);
    if(!['returned','canceled'].includes(params.get('billing')??'')) return undefined;
    return identity.organizations.find(org=>org.id===params.get('organization')&&org.role==='owner');
  });
  const [orgId,setOrg]=useState(billingReturn?.id||identity.organizations[0]?.id||'');
  const [section,setSection]=useState(billingReturn?'Billing':identity.organizations.length?'Board':'Organizations');
  const [project,setProject]=useState('');
  const [search,setSearch]=useState('');
  const [layout,setLayout]=useState('board');
  const [offset,setOffset]=useState(0);
  const [modal,setModal]=useState('');
  const [mobile,setMobile]=useState(false);
  const [failure,setFailure]=useState('');
  const client=useQueryClient();
  const org=identity.organizations.find(x=>x.id===orgId);
  const manage=org?.role==='owner'||org?.role==='manager';
  const base='/orgs/'+orgId;
  const projects=useQuery({queryKey:[orgId,'projects'],queryFn:()=>request<Entry[]>(base+'/projects?limit=100'),enabled:!!org});
  const members=useQuery({queryKey:[orgId,'members'],queryFn:()=>request<Entry[]>(base+'/members?limit=100'),enabled:!!org});
  const taskPath='/tasks?limit=60&offset='+offset+(project?'&projectId='+project:'');
  const tasks=useQuery({queryKey:[orgId,taskPath],queryFn:()=>request<Task[]>(base+taskPath),enabled:!!org&&section==='Board'});
  useEffect(()=>{
    if(!orgId) return;
    const stream=new EventSource('/api/v1/orgs/'+orgId+'/events');
    stream.addEventListener('workspace',()=>{void client.invalidateQueries({queryKey:[orgId],predicate:q=>!['analytics','task'].includes(String(q.queryKey[1]))||q.queryKey.length>3});});
    stream.onerror=()=>{void client.invalidateQueries({queryKey:['identity']});};
    return ()=>stream.close();
  },[orgId,client]);
  const shown=(tasks.data??[]).filter(t=>t.title.toLowerCase().includes(search.trim().toLowerCase()));
  const counts=stages.map(stage=>shown.filter(t=>t.status===stage.key).length);
  const completion=shown.length?Math.round(100*counts[3]/shown.length):0;
  const context=section==='Board'?'Delivery board':section;
  const canShow=(name:string)=>{
    if(name==='Organizations') return identity.platform_admin;
    if(!org) return false;
    if(name==='Audit log') return ['owner','auditor'].includes(org.role);
    if(name==='Billing'||name==='Failed jobs') return org.role==='owner';
    return true;
  };
  function move(name:string){setSection(name);setMobile(false);setFailure('');}
  return <div className="workspace">
    <aside className={'sidebar '+(mobile?'mobile-open':'')} aria-label="Workspace navigation">
      <div className="brand"><span className="mark" aria-hidden="true">W</span>WorkSphere</div>
      {org&&<label className="org-select"><span className="org-symbol">{initials(org.name)}</span><span><small>Workspace</small><select aria-label="Organization" value={orgId} onChange={e=>{setOrg(e.target.value);setProject('');setOffset(0);move('Board');}}>{identity.organizations.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></span></label>}
      <nav>{groups.map(([label,items])=>items.some(([name])=>canShow(name))&&<section key={label}><h2>{label}</h2>{items.filter(([name])=>canShow(name)).map(([name,icon])=><button key={name} className={'nav '+(section===name?'current':'')} onClick={()=>move(name)} aria-current={section===name?'page':undefined}><span aria-hidden="true">{icon}</span>{name}</button>)}</section>)}</nav>
      <div className="account"><span className="avatar">{initials(identity.name)}</span><div><strong>{identity.name}</strong><small>{org?.role??(identity.platform_admin?'Platform admin':'Account')}</small></div><button className="icon" aria-label="Sign out" onClick={()=>void logout().catch(e=>setFailure(e.message))}>↪</button></div>
    </aside>
    <div className="surface">
      <header className="topbar"><button className="icon mobile-toggle" aria-label="Toggle navigation" aria-expanded={mobile} onClick={()=>setMobile(!mobile)}>☰</button><div className="crumb"><span>{org?.name??'WorkSphere'}</span><span aria-hidden="true">/</span><b>{context}</b></div><div className="header-actions">{org?.role==='owner'&&<button onClick={()=>setModal('invite')}>Invite member</button>}{org&&<button className="icon" aria-label="Open inbox" onClick={()=>move('Inbox')}>◉</button>}</div></header>
      <main id="main" className="main">
        {failure&&<p className="error" role="alert">{failure}</p>}
        <div className="page-head"><div><h1>{context}</h1><p>{section==='Board'?'Plan work, track progress, and keep delivery moving.':section==='Organizations'?'Manage organizations and their owners.':org?.name}</p></div>{(section==='Organizations'?identity.platform_admin:manage)&&createLabels[section]&&<button className="primary" onClick={()=>setModal('create')}>＋ {createLabels[section]}</button>}</div>
        {!org&&!identity.platform_admin&&<p className="empty">Your account has no workspace memberships.</p>}
        {section==='Board'&&org&&<>
          <div className="summary">
            <div className="summary-card"><span>Tasks in view</span><strong>{shown.length}</strong><small>{project?'Selected project':'All projects'}</small></div>
            <div className="summary-card"><span>In progress</span><strong>{counts[1]}</strong><small>Work underway</small></div>
            <div className="summary-card"><span>In review</span><strong>{counts[2]}</strong><small>Ready for feedback</small></div>
            <div className="summary-card accent"><span>Completion</span><strong>{completion}%</strong><div className="meter" role="progressbar" aria-label="Completion" aria-valuenow={completion}><i style={{width:completion+'%'}}/></div></div>
          </div>
          <div className="board-tools"><div className="tabs"><button aria-pressed={layout==='board'} onClick={()=>setLayout('board')}>▦ Board</button><button aria-pressed={layout==='list'} onClick={()=>setLayout('list')}>≡ List</button></div><div className="filters"><input type="search" aria-label="Search visible tasks" placeholder="Search tasks…" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter by project" value={project} onChange={e=>{setProject(e.target.value);setOffset(0);}}><option value="">All projects</option>{projects.data?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></div>
          {tasks.isPending?<p role="status">Loading tasks…</p>:tasks.error?<p className="error" role="alert">{tasks.error.message} <button onClick={()=>tasks.refetch()}>Retry</button></p>:layout==='board'?
            <div className="board">{stages.map((stage,index)=><section className={'lane '+stage.key} key={stage.key} aria-label={stage.label}><div className="lane-head"><span className="stage-icon" aria-hidden="true">{stage.symbol}</span><h2>{stage.label}</h2><span className="count">{counts[index]}</span></div><div className="lane-cards">{shown.filter(t=>t.status===stage.key).map(t=><TaskCard key={t.id} task={t} open={()=>setModal(t.id)}/>)}{counts[index]===0&&<p className="lane-empty">No tasks in this stage</p>}</div></section>)}</div>:
            <div className="record-list">{shown.map(t=><TaskCard key={t.id} task={t} open={()=>setModal(t.id)}/>)}{!shown.length&&<p>No matching tasks.</p>}</div>}
          {(offset>0||tasks.data?.length===60)&&<div className="pager"><button disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-60))}>Previous</button><button disabled={tasks.data?.length!==60} onClick={()=>setOffset(offset+60)}>Next</button></div>}
        </>}
        {section==='Billing'&&org?.role==='owner'&&<Billing key={orgId} orgId={orgId}/>}
        {section!=='Board'&&section!=='Billing'&&canShow(section)&&<Module key={section+orgId} section={section} orgId={orgId} manage={!!manage} members={members.data??[]} projects={projects.data??[]} openProject={id=>{setProject(id);setOffset(0);move('Board');}}/>}
      </main>
    </div>
    {modal==='create'&&<CreateDialog title={createLabels[section]} section={section} orgId={orgId} projects={projects.data??[]} members={members.data??[]} initialProject={project} close={()=>setModal('')}/>}
    {modal==='invite'&&<InviteDialog base={base} close={()=>setModal('')}/>}
    {modal&&modal!=='create'&&modal!=='invite'&&org&&<TaskDialog id={modal} org={org} user={identity.id} members={members.data??[]} close={()=>setModal('')}/>}
  </div>;
}
