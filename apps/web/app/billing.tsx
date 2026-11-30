'use client';

import {useMutation,useQuery} from '@tanstack/react-query';
import {request,submit} from './transport';

type BillingState={enabled:boolean;plan:'free'|'team';status:string|null;canCheckout:boolean;canManage:boolean};
export function Billing({orgId}:{orgId:string}){
  const base='/orgs/'+orgId+'/billing';
  const billing=useQuery({queryKey:[orgId,'billing'],queryFn:()=>request<BillingState>(base),refetchInterval:5000});
  const action=useMutation({mutationFn:(path:'checkout'|'portal')=>submit<{url:string}>(base+'/'+path),
    onSuccess:({url})=>window.location.assign(url)});
  if(billing.isPending) return <p role="status">Loading billing…</p>;
  if(billing.error) return <p className="error" role="alert">{billing.error.message} <button onClick={()=>billing.refetch()}>Retry</button></p>;
  const {enabled,plan,status,canCheckout,canManage}=billing.data;
  return <section className="record-list" aria-label="Subscription plans">
    <p role="status">Current plan: <strong>{plan==='team'?'Team':'Free'}</strong>{status&&' · '+status.replaceAll('_',' ')}</p>
    <p>Sandbox billing uses test payments. Subscription status updates when Stripe confirms the change.</p>
    {!enabled&&<p className="empty">Stripe sandbox billing has not been configured on this server.</p>}
    {action.error&&<p className="error" role="alert">{action.error.message}</p>}
    <div className="analytics-grid">
      <article className="record"><div><h2>Free</h2><p>Use the workspace without a subscription.</p></div></article>
      <article className="record"><div><h2>Team</h2><p>Monthly sandbox subscription. Stripe shows the configured price at checkout.</p></div>
        {canCheckout&&<button className="primary" disabled={action.isPending} onClick={()=>action.mutate('checkout')}>Start test checkout</button>}
      </article>
    </div>
    {canManage&&<div className="section-actions"><button disabled={action.isPending} onClick={()=>action.mutate('portal')}>Manage test subscription</button></div>}
  </section>;
}

