import {createHmac} from 'node:crypto';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import supertest from 'supertest';
import {createApp} from '../apps/api/app.mjs';
import {StripeIdempotencyMismatch} from '../apps/api/billing.mjs';
import {fixturePassword,seed} from '../apps/api/fixtures.mjs';
import {embedded} from './embedded.mjs';

const config={WEB_ORIGIN:'http://localhost:3000',JWT_SECRET:'billing-fixture-jwt-not-a-real-secret-123',
  STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_TEAM_PRICE_ID:'price_team'};
const logger={info(){},error(){}};
let db,org,other,app,owner,manager,foreign;
let stripeSubscription,checkoutParams,providerFailures=0;
const provider=vi.fn(async(path,params)=>{
  if(path==='/checkout/sessions'){
    checkoutParams=params;
    return {id:'cs_test_fixture',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_fixture'};
  }
  if(path.startsWith('/subscriptions/')){
    if(providerFailures>0){providerFailures--;throw Object.assign(Error('Unavailable'),{code:'TEST_PROVIDER'});}
    return stripeSubscription;
  }
  if(path==='/billing_portal/sessions') return {url:'https://billing.stripe.com/p/session/test_fixture'};
  throw Error('Unexpected provider call');
});
const mutation=req=>req.set('Origin',config.WEB_ORIGIN);
async function agent(app,email){
  const a=supertest.agent(app);
  const login=await mutation(a.post('/api/v1/login')).send({email,password:fixturePassword});
  expect(login.status).toBe(200);
  return a;
}
async function webhook(event,{timestamp=Math.floor(Date.now()/1000),signature}={}){
  const data=JSON.stringify(event);
  const hash=signature??createHmac('sha256',config.STRIPE_WEBHOOK_SECRET).update(timestamp+'.'+data).digest('hex');
  return supertest(app).post('/api/v1/webhooks/stripe').type('json').set('Stripe-Signature','t='+timestamp+',v1='+hash).send(data);
}
const root=()=>'/api/v1/orgs/'+org+'/billing';
function event(id,type,object,livemode=false){return {id:'evt_'+id,type,livemode,data:{object}};}

beforeAll(async()=>{
  db=await embedded();
  const fixtures=await seed(db);
  [org,other]=fixtures.orgs.map(row=>row.id);
  app=createApp({db,config,billingProvider:provider,logger,rate:false});
  [owner,manager,foreign]=await Promise.all(['maya@orchard.example','jules@orchard.example','alex@haven.example'].map(email=>agent(app,email)));
});
afterAll(()=>db?.close());

it('enforces owner-only sandbox billing, signed idempotent fulfillment, and current Stripe subscription state',async()=>{
  expect((await manager.get(root())).status).toBe(403);
  expect((await mutation(foreign.post(root()+'/checkout'))).status).toBe(404);
  expect((await owner.post(root()+'/checkout')).status).toBe(403);
  expect((await owner.get(root())).body.data).toMatchObject({enabled:true,plan:'free',canCheckout:true});
  const requests=await Promise.all(Array.from({length:6},()=>mutation(owner.post(root()+'/checkout'))));
  expect(requests.every(res=>res.status===201)).toBe(true);
  const keys=provider.mock.calls.filter(([part])=>part==='/checkout/sessions').map(call=>call[2]);
  expect(new Set(keys).size).toBe(1);
  expect(checkoutParams['line_items[0][price]']).toBe('price_team');
  expect(checkoutParams['allowed_payment_method_types[0]']).toBe('card');
  expect(checkoutParams['payment_method_types[0]']).toBeUndefined();
  expect(checkoutParams['metadata[orgId]']).toBe(org);
  expect((await owner.get(root())).body.data.plan).toBe('free');

  const metadata={orgId:org,checkoutId:checkoutParams['metadata[checkoutId]']};
  stripeSubscription={id:'sub_fixture',customer:'cus_fixture',livemode:false,status:'active',metadata,items:{data:[{price:{id:'price_team'}}]}};
  const session={id:'cs_test_fixture',subscription:'sub_fixture',customer:'cus_fixture',mode:'subscription',payment_status:'paid',metadata};
  const completed=event('completed','checkout.session.completed',session);
  expect((await webhook(completed,{signature:'a'.repeat(64)})).status).toBe(401);
  expect((await webhook(completed,{timestamp:Math.floor(Date.now()/1000)-400})).status).toBe(401);
  expect((await webhook({...completed,livemode:true})).status).toBe(422);
  expect((await webhook(event('unpaid','checkout.session.completed',{...session,payment_status:'unpaid'}))).status).toBe(200);
  expect((await webhook(event('other','checkout.session.completed',{...session,metadata:{...metadata,orgId:other}}))).status).toBe(200);
  expect((await owner.get(root())).body.data.plan).toBe('free');

  providerFailures=1;
  expect((await webhook(completed)).status).toBe(500);
  expect((await webhook(completed)).status).toBe(200);
  expect((await webhook(completed)).body.data.duplicate).toBe(true);
  expect((await owner.get(root())).body.data).toMatchObject({plan:'team',status:'active',canManage:true,canCheckout:false});
  expect((await mutation(owner.post(root()+'/checkout'))).status).toBe(409);
  expect((await mutation(owner.post(root()+'/portal'))).body.data.url).toBe('https://billing.stripe.com/p/session/test_fixture');

  stripeSubscription.status='canceled';
  expect((await webhook(event('deleted','customer.subscription.deleted',{id:'sub_fixture',metadata,status:'canceled'}))).status).toBe(200);
  expect((await webhook(event('late','customer.subscription.updated',{id:'sub_fixture',metadata,status:'active'}))).status).toBe(200);
  expect((await owner.get(root())).body.data).toMatchObject({plan:'free',status:'canceled',canCheckout:true});
  const {rows:[row]}=await db.query("SELECT count(*)::integer AS count FROM activity WHERE org_id=$1 AND action='billing.subscription_updated'",[org]);
  expect(row.count).toBe(2);
});

it('disables billing if a live key is configured',async()=>{
  const liveApp=createApp({db,config:{...config,STRIPE_SECRET_KEY:'sk_live_rejected'},billingProvider:provider,logger,rate:false});
  const live=await agent(liveApp,'maya@orchard.example');
  expect((await live.get(root())).body.data.enabled).toBe(false);
  expect((await mutation(live.post(root()+'/checkout'))).status).toBe(503);
});


it('recovers an expired attempt only after Stripe confirms it did not become a subscription',async()=>{
  const {rows:[prior]}=await db.query("INSERT INTO organization_billing(org_id,checkout_id,checkout_expires_at) VALUES($1,gen_random_uuid(),now()-interval '1 hour') RETURNING checkout_id",[other]);
  let exists=true;
  const recoveryProvider=vi.fn(async(path)=>{
    if(path.startsWith('/checkout/sessions?')) return {has_more:false,data:exists?[{
      id:'cs_test_pending',status:'complete',livemode:false,metadata:{orgId:other,checkoutId:prior.checkout_id}
    }]:[]};
    expect(path).toBe('/checkout/sessions');
    return {id:'cs_test_recovered',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_recovered'};
  });
  const recoveryApp=createApp({db,config,billingProvider:recoveryProvider,logger,rate:false});
  const account=await agent(recoveryApp,'alex@haven.example');
  const endpoint='/api/v1/orgs/'+other+'/billing/checkout';
  expect((await mutation(account.post(endpoint))).status).toBe(409);
  expect(recoveryProvider).toHaveBeenCalledTimes(1);
  exists=false;
  expect((await mutation(account.post(endpoint))).status).toBe(201);
  expect(recoveryProvider).toHaveBeenCalledTimes(3);
  const {rows:[row]}=await db.query('SELECT checkout_id,stripe_checkout_session_id FROM organization_billing WHERE org_id=$1',[other]);
  expect(row.checkout_id).not.toBe(prior.checkout_id);
  expect(row.stripe_checkout_session_id).toBe('cs_test_recovered');
});

it('reconciles the old Stripe key before retrying with a shared replacement key',async()=>{
  const {rows:[prior]}=await db.query("UPDATE organization_billing SET checkout_id=gen_random_uuid(),checkout_expires_at=now()+interval '1 hour',checkout_url=NULL,stripe_checkout_session_id=NULL WHERE org_id=$1 RETURNING checkout_id",[other]);
  const original='worksphere-checkout-'+prior.checkout_id;
  let complete=true;
  const changedProvider=vi.fn(async(path,_params,key)=>{
    if(path.startsWith('/checkout/sessions?')) return {has_more:false,data:complete?[{
      id:'cs_test_completed',status:'complete',livemode:false,metadata:{orgId:other,checkoutId:prior.checkout_id}
    }]:[]};
    if(key===original) throw new StripeIdempotencyMismatch();
    expect(key).toBe(original+'-endive');
    return {id:'cs_test_retried',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_retried'};
  });
  const app=createApp({db,config,billingProvider:changedProvider,logger,rate:false});
  const account=await agent(app,'alex@haven.example');
  const endpoint='/api/v1/orgs/'+other+'/billing/checkout';
  expect((await mutation(account.post(endpoint))).status).toBe(409);
  expect(changedProvider).toHaveBeenCalledTimes(2);
  complete=false;
  const retried=await Promise.all(Array.from({length:4},()=>mutation(account.post(endpoint))));
  expect(retried.every(result=>result.status===201)).toBe(true);
  const keys=changedProvider.mock.calls.map(call=>call[2]).filter(key=>key&&key!==original);
  expect(new Set(keys)).toEqual(new Set([original+'-endive']));
});
