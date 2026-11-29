'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useState} from 'react';
import {submit} from '../transport';
export default function Invitation(){
  const router=useRouter();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  return <main id="main" className="signin"><form className="login" onSubmit={async e=>{
    e.preventDefault();const form=new FormData(e.currentTarget);setBusy(true);setError('');
    try{await submit('/invitations/accept',{token:window.location.hash.slice(1),name:form.get('name'),password:form.get('password')},'POST',false);router.replace('/');router.refresh();}
    catch(error){setError((error as Error).message);}finally{setBusy(false);}
  }}><h1>Accept invitation</h1><p>Join your organization’s workspace.</p>
    <label>Name<input name="name" autoComplete="name" maxLength={140} required/></label>
    <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
    {error&&<p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy}>{busy?'Joining…':'Join workspace'}</button><Link href="/">Back to sign in</Link>
  </form></main>;
}
