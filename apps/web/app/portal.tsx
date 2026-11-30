'use client';
import {QueryClient,QueryClientProvider,useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {useRef,useState} from 'react';
import {z} from 'zod';
import {ApiError,request,submit} from './transport';
import type {Identity} from './model';
import {Workspace} from './workspace';

const credentials=z.object({email:z.email(),password:z.string().min(12).max(128)});
const demoAccounts=[
  {role:'Organization owner',name:'Maya Chen',initials:'MC',email:'maya@orchard.example',scope:'Orchard Studio',description:'Manage members, projects, and workflows.'},
  {role:'Project manager',name:'Jules Reyes',initials:'JR',email:'jules@orchard.example',scope:'Orchard Studio',description:'Plan delivery and coordinate tasks.'},
  {role:'Team member',name:'Sam Patel',initials:'SP',email:'sam@orchard.example',scope:'Orchard Studio',description:'Work on assigned tasks and follow updates.'},
  {role:'Auditor',name:'Nina Brooks',initials:'NB',email:'nina@orchard.example',scope:'Orchard Studio',description:'Review workspace activity and audit history.'},
  {role:'Platform administrator',name:'Rene Ellis',initials:'RE',email:'admin@worksphere.example',scope:'Platform',description:'Manage organizations and their owners.'},
  {role:'Second organization owner',name:'Alex Noor',initials:'AN',email:'alex@haven.example',scope:'Haven Works',description:'Explore a separate organization and its projects.'}
];
export function Brand(){return <div className="brand"><span className="mark" aria-hidden="true">W</span>WorkSphere</div>;}
function SignIn({success}:{success:()=>Promise<void>}){
  const [email,setEmail]=useState('');
  const password=useRef<HTMLInputElement>(null);
  const selected=demoAccounts.find(account=>account.email===email);
  const login=useMutation({mutationFn:async(data:unknown)=>{
    const valid=credentials.safeParse(data);
    if(!valid.success) throw Error('Enter a valid email and a password of 12–128 characters.');
    await submit('/login',valid.data,'POST',false);
    await success();
  }});
  function chooseAccount(address:string){
    login.reset();
    setEmail(address);
    if(password.current){password.current.value='';password.current.focus();}
  }
  return <main id="main" className="entry">
    <header className="entry-header"><Brand/><a href="#workspace-sign-in">Sign in</a></header>
    <div className="entry-layout">
      <section className="entry-roles" aria-labelledby="role-heading">
        <div className="entry-intro"><h1 id="role-heading">Choose a workspace role.</h1><p>Select a demo account to fill in its email, or sign in with your own work email.</p></div>
        <div className="role-grid" role="group" aria-label="Demo accounts">
          {demoAccounts.map(account=><button type="button" className="role-choice" key={account.email}
            aria-label={account.role+', '+account.name} aria-pressed={selected===account} disabled={login.isPending}
            onClick={()=>chooseAccount(account.email)}>
            <span className="role-top"><span className="role-initials" aria-hidden="true">{account.initials}</span><span className="role-scope">{account.scope}</span></span>
            <span className="role-title">{account.role}</span><span className="role-name">{account.name}</span>
            <span className="role-description">{account.description}</span>
          </button>)}
        </div>
      </section>
      <section className="entry-panel" id="workspace-sign-in" aria-labelledby="sign-in-heading">
        <form className="login entry-form" onSubmit={e=>{e.preventDefault();login.mutate(Object.fromEntries(new FormData(e.currentTarget)));}}>
          <h2 id="sign-in-heading">Welcome back.</h2>
          <p aria-live="polite" className="entry-account">{selected?'Signing in as '+selected.name+' · '+selected.role:'Enter your account credentials.'}</p>
          <label>Work email<input name="email" type="email" autoComplete="username" required placeholder="you@studio.example" value={email}
            onChange={e=>{login.reset();setEmail(e.target.value);}} disabled={login.isPending}/></label>
          <label>Password<input ref={password} name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required disabled={login.isPending}/></label>
          {login.error&&<p className="error" role="alert">{login.error.message}</p>}
          <button className="primary" disabled={login.isPending}>{login.isPending?'Signing in…':'Sign in'}</button>
          {selected&&<button className="entry-reset" type="button" disabled={login.isPending} onClick={()=>{login.reset();setEmail('');if(password.current)password.current.value='';}}>Use a different account</button>}
        </form>
      </section>
    </div>
  </main>;
}
export function Portal({initialSession}:{initialSession:boolean}){
  const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}}));
  return <QueryClientProvider client={client}><Session initialSession={initialSession}/></QueryClientProvider>;
}
function Session({initialSession}:{initialSession:boolean}){
  const client=useQueryClient();
  const [enabled,setEnabled]=useState(initialSession);
  const options={queryKey:['identity'],queryFn:()=>request<Identity>('/me')};
  const identity=useQuery({...options,enabled});
  if(identity.isLoading) return <main id="main" className="standalone" role="status">Opening your workspace…</main>;
  if(identity.error&&(!(identity.error instanceof ApiError)||identity.error.status!==401)) return <main id="main" className="standalone"><p role="alert">{identity.error.message}</p><button onClick={()=>identity.refetch()}>Try again</button></main>;
  if(!identity.data||identity.error) return <SignIn success={async()=>{await client.fetchQuery(options);setEnabled(true);}}/>;
  return <Workspace identity={identity.data} logout={async()=>{await submit('/logout',undefined,'POST',false);setEnabled(false);client.clear();}}/>;
}
