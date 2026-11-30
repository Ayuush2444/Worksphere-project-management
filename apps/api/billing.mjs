import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {activity,Problem} from './domain.mjs';
import {signedWebhook} from './integrations.mjs';

const states=z.enum(['trialing','active','incomplete','incomplete_expired','past_due','canceled','unpaid','paused']);
const providerId=prefix=>z.string().regex(new RegExp('^'+prefix+'_[A-Za-z0-9]+$'));
const customer=providerId('cus'), subscription=providerId('sub'), sessionId=providerId('cs_test');
const eventSchema=z.object({id:providerId('evt'),type:z.string(),livemode:z.literal(false),data:z.object({object:z.record(z.string(),z.unknown())})});
const unavailable=()=>new Problem(503,'BILLING_UNAVAILABLE','Sandbox billing is unavailable. Try again or check the billing configuration.');
const canCheckout=status=>!status||['canceled','incomplete_expired'].includes(status);
const active=status=>['trialing','active'].includes(status);
const configured=env=>/^sk_test_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY??'')
  && /^price_[A-Za-z0-9]+$/.test(env.STRIPE_TEAM_PRICE_ID??'')
  && /^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET??'');
const lock=(client,org)=>client.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[org]);
const select=async(client,org)=>(await client.query('SELECT * FROM organization_billing WHERE org_id=$1',[org])).rows[0];

function trustedUrl(value,hostname){
  try{
    const url=new URL(value);
    if(url.origin==='https://'+hostname && !url.username && !url.password) return url.href;
  }catch{}
  throw unavailable();
}

export class StripeIdempotencyMismatch extends Error {}

export function stripeRequest(env){
  return async(path,params,key)=>{
    const headers={authorization:'Bearer '+env.STRIPE_SECRET_KEY,'Stripe-Version':'2026-09-30.endive'};
    if(params) headers['content-type']='application/x-www-form-urlencoded';
    if(key) headers['idempotency-key']=key;
    try{
      const result=await fetch('https://api.stripe.com/v1'+path,{method:params?'POST':'GET',headers,
        body:params?new URLSearchParams(params):undefined,signal:AbortSignal.timeout(6500),redirect:'error'});
      const data=await result.json();
      if(result.status===400&&data.error?.type==='idempotency_error') throw new StripeIdempotencyMismatch();
      if(!result.ok) throw unavailable();
      return data;
    }catch(error){
      if(error instanceof StripeIdempotencyMismatch) throw error;
      throw unavailable();
    }
  };
}

async function findPreviousCheckout(provider,org,attempt){
  if(attempt.stripe_checkout_session_id){
    return provider('/checkout/sessions/'+attempt.stripe_checkout_session_id);
  }
  // Stripe may have accepted an attempt before the response reached this server.
  // Check the entire creation window before allowing a new idempotency key.
  const end=Math.floor(new Date(attempt.checkout_expires_at).getTime()/1000);
  const query=new URLSearchParams({limit:'100','created[gte]':String(end-3610),'created[lte]':String(end)});
  for(let page=0;page<5;page++){
    const result=await provider('/checkout/sessions?'+query);
    if(!Array.isArray(result.data)||typeof result.has_more!=='boolean') throw unavailable();
    const matches=result.data.filter(item=>item?.metadata?.orgId===org&&item?.metadata?.checkoutId===attempt.checkout_id);
    const pending=matches.find(item=>item.livemode!==false||item.status!=='expired');
    if(pending) return pending;
    if(!result.has_more) return null;
    const cursor=result.data.at(-1)?.id;
    if(!sessionId.safeParse(cursor).success||query.get('starting_after')===cursor) throw unavailable();
    query.set('starting_after',cursor);
  }
  throw new Problem(409,'CHECKOUT_PENDING','The previous sandbox checkout needs reconciliation before another can start.');
}
export function billing(db,env,provider=stripeRequest(env)){
  const enabled=configured(env);
  const requireEnabled=()=>{if(!enabled) throw unavailable();};
  const returnUrl=(org,result)=>env.WEB_ORIGIN+'/?'+new URLSearchParams({billing:result,organization:org});
  return {
    async read(org){
      const row=await select(db,org);
      return {enabled,plan:active(row?.status)?'team':'free',status:row?.status??null,
        canCheckout:enabled&&canCheckout(row?.status),canManage:enabled&&Boolean(row?.stripe_customer_id)};
    },
    async checkout(org){
      requireEnabled();
      const row=await db.tx(async client=>{
        await lock(client,org);
        const prior=await select(client,org);
        if(!canCheckout(prior?.status)) throw new Problem(409,'SUBSCRIPTION_EXISTS','Manage the existing subscription in the billing portal.');
        if(prior?.checkout_expires_at && new Date(prior.checkout_expires_at)>new Date()) return prior;
        if(prior?.checkout_expires_at){
          const previous=await findPreviousCheckout(provider,org,prior);
          if(previous&&(previous.livemode!==false||previous.status!=='expired')) throw new Problem(409,'CHECKOUT_PENDING','The previous sandbox checkout is awaiting confirmation.');
        }
        const id=randomUUID(), expires=new Date(Date.now()+60*60*1000);
        const {rows:[next]}=await client.query(`INSERT INTO organization_billing(org_id,checkout_id,checkout_expires_at)
          VALUES($1,$2,$3) ON CONFLICT(org_id) DO UPDATE SET checkout_id=EXCLUDED.checkout_id,
          checkout_expires_at=EXCLUDED.checkout_expires_at,checkout_url=NULL,stripe_checkout_session_id=NULL RETURNING *`,[org,id,expires]);
        return next;
      });
      if(row.checkout_url) return {url:trustedUrl(row.checkout_url,'checkout.stripe.com')};
      const expires=Math.floor(new Date(row.checkout_expires_at).getTime()/1000);
      if(expires-Math.floor(Date.now()/1000)<31*60) throw new Problem(409,'CHECKOUT_PENDING','Wait for the previous checkout attempt to expire before trying again.');
      const params={
        mode:'subscription','line_items[0][price]':env.STRIPE_TEAM_PRICE_ID,'line_items[0][quantity]':'1',
        'allowed_payment_method_types[0]':'card',expires_at:String(expires),
        'metadata[orgId]':org,'metadata[checkoutId]':row.checkout_id,
        'subscription_data[metadata][orgId]':org,'subscription_data[metadata][checkoutId]':row.checkout_id,
        ...(row.stripe_customer_id?{customer:row.stripe_customer_id}:{}),
        success_url:returnUrl(org,'returned'),cancel_url:returnUrl(org,'canceled')
      };
      const key='worksphere-checkout-'+row.checkout_id;
      let data;
      try{
        data=await provider('/checkout/sessions',params,key);
      }catch(error){
        if(!(error instanceof StripeIdempotencyMismatch)) throw error;
        const previous=await findPreviousCheckout(provider,org,row);
        if(previous&&(previous.livemode!==false||previous.status!=='open')){
          throw new Problem(409,'CHECKOUT_PENDING','The previous sandbox checkout is awaiting confirmation.');
        }
        // Stripe retained the old request. A shared replacement key keeps parallel retries idempotent.
        try{data=previous??await provider('/checkout/sessions',params,key+'-endive');}
        catch(retryError){
          if(retryError instanceof StripeIdempotencyMismatch) throw unavailable();
          throw retryError;
        }
      }
      if(data.livemode!==false||!sessionId.safeParse(data.id).success) throw unavailable();
      const url=trustedUrl(data.url,'checkout.stripe.com');
      await db.query('UPDATE organization_billing SET checkout_url=$3,stripe_checkout_session_id=$4 WHERE org_id=$1 AND checkout_id=$2 AND checkout_expires_at>now()',[org,row.checkout_id,url,data.id]);
      return {url};
    },
    async portal(org){
      requireEnabled();
      const row=await select(db,org);
      if(!row?.stripe_customer_id) throw new Problem(409,'NO_CUSTOMER','Complete a sandbox checkout first.');
      const data=await provider('/billing_portal/sessions',{customer:row.stripe_customer_id,return_url:returnUrl(org,'returned')});
      return {url:trustedUrl(data.url,'billing.stripe.com')};
    },
    async webhook(header,body){
      requireEnabled();
      const parts=(header??'').split(',');
      const time=parts.find(x=>x.startsWith('t='))?.slice(2);
      const signatures=parts.filter(x=>x.startsWith('v1=')).slice(0,8);
      if(!Buffer.isBuffer(body)||!signatures.some(x=>signedWebhook(env.STRIPE_WEBHOOK_SECRET,time,x.slice(3),body))){
        throw new Problem(401,'INVALID_SIGNATURE','Stripe signature verification failed.');
      }
      let raw;
      try{raw=JSON.parse(body.toString('utf8'));}catch{throw new Problem(422,'INVALID_EVENT','The Stripe event body is invalid.');}
      const {id,type,data:{object}}=eventSchema.parse(raw);
      const checkout=type==='checkout.session.completed';
      if(!checkout&&!['customer.subscription.updated','customer.subscription.deleted'].includes(type)) return {received:true};
      const metadata=z.object({orgId:z.uuid(),checkoutId:z.uuid()}).safeParse(object.metadata);
      const sub=subscription.safeParse(checkout?object.subscription:object.id);
      if(!metadata.success||!sub.success||(checkout&&(!sessionId.safeParse(object.id).success||object.mode!=='subscription'||object.payment_status!=='paid'))) return {received:true};
      const {orgId,checkoutId}=metadata.data;
      return db.tx(async client=>{
        await lock(client,orgId);
        const row=await select(client,orgId);
        if(!row||(checkout?row.checkout_id!==checkoutId||(row.stripe_checkout_session_id&&row.stripe_checkout_session_id!==object.id):row.stripe_subscription_id!==sub.data)) return {received:true};
        const receipt=await client.query("INSERT INTO webhook_receipts(provider,event_id,org_id) VALUES('stripe',$1,$2) ON CONFLICT DO NOTHING",[id,orgId]);
        if(!receipt.rowCount) return {received:true,duplicate:true};
        const latest=await provider('/subscriptions/'+sub.data);
        const remoteCustomer=customer.safeParse(latest.customer);
        const status=states.safeParse(latest.status);
        const matchesPrice=Array.isArray(latest.items?.data)&&latest.items.data.length===1&&latest.items.data[0]?.price?.id===env.STRIPE_TEAM_PRICE_ID;
        if(latest.id!==sub.data||latest.livemode!==false||latest.metadata?.orgId!==orgId||latest.metadata?.checkoutId!==checkoutId||
          !remoteCustomer.success||!status.success||!matchesPrice||
          (row.stripe_customer_id&&row.stripe_customer_id!==remoteCustomer.data)||(checkout&&object.customer!==remoteCustomer.data)) throw unavailable();
        await client.query(`UPDATE organization_billing SET stripe_customer_id=$2,stripe_subscription_id=$3,status=$4,
          checkout_url=CASE WHEN $5 THEN NULL ELSE checkout_url END,
          checkout_expires_at=CASE WHEN $5 THEN NULL ELSE checkout_expires_at END,updated_at=now()
          WHERE org_id=$1`,[orgId,remoteCustomer.data,sub.data,status.data,checkout]);
        if(row.status!==status.data||row.stripe_subscription_id!==sub.data){
          await activity(client,orgId,null,'billing.subscription_updated',orgId,{status:status.data});
        }
        return {received:true};
      });
    }
  };
}

