'use client';
import {QueryClient,QueryClientProvider,useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {useState} from 'react';
import {z} from 'zod';
import {ApiError,request,submit} from './transport';
import type {Identity} from './model';
import {Workspace} from './workspace';

const credentials=z.object({email:z.email(),password:z.string().min(12).max(128)});
export function Brand(){return <div className="brand"><span className="mark" aria-hidden="true">W</span>WorkSphere</div>;}
function SignIn({success}:{success:()=>Promise<void>}){
  const login=useMutation({mutationFn:async(data:unknown)=>{
    const valid=credentials.safeParse(data);
    if(!valid.success) throw Error('Enter a valid email and a password of 12–128 characters.');
    await submit('/login',valid.data,'POST',false);
    await success();
  }});
  return <main id="main" className="signin"><div className="sign-art"><Brand/><div className="orbit one"/><div className="orbit two"/><div className="orbit three"/><p className="sign-copy">Make room<br/>for <em>good work.</em></p></div>
    <form className="login" onSubmit={e=>{e.preventDefault();login.mutate(Object.fromEntries(new FormData(e.currentTarget)));}}><h1>Welcome back.</h1><p>Sign in to open your workspace.</p>
      <label>Work email<input name="email" type="email" autoComplete="email" required placeholder="you@studio.example"/></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required/></label>
      {login.error&&<p className="error" role="alert">{login.error.message}</p>}
      <button className="primary" disabled={login.isPending}>{login.isPending?'Signing in…':'Sign in'}</button>
    </form></main>;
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
