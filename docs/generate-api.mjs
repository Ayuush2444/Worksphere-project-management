import {writeFile} from 'node:fs/promises';

const ref=name=>({$ref:'#/components/schemas/'+name});
const string={type:'string'}, uuid={type:'string',format:'uuid'}, date={type:['string','null'],format:'date-time'};
const integer={type:'integer'};
const stage={type:'string',enum:['backlog','active','review','done']};
const role={type:'string',enum:['manager','member','auditor']};
const object=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const anyObject={type:'object',additionalProperties:true};
const list=items=>({type:'array',items});
const schemas={
  Error:object({error:object({code:string,message:string,requestId:uuid},['code','message','requestId'])},['error']),
  Login:object({email:{...string,format:'email'},password:{...string,format:'password',minLength:12,maxLength:128}},['email','password']),
  Named:object({name:{...string,minLength:1,maxLength:140}},['name']),
  Project:object({name:string,description:string},['name']),
  Organization:object({name:string,ownerEmail:{...string,format:'email'}},['name','ownerEmail']),
  Invite:object({email:{...string,format:'email'},role},['email','role']),
  Claim:object({name:string,password:{...string,format:'password',minLength:12,maxLength:128},token:string},['name','password','token']),
  AddMember:object({userId:uuid},['userId']),
  Milestone:object({name:string,projectId:uuid,dueAt:date},['name','projectId']),
  Rule:object({name:string,status:stage,message:string},['name','status','message']),
  RuleUpdate:object({enabled:{type:'boolean'}},['enabled']),
  Comment:object({body:{...string,minLength:1,maxLength:4000}},['body']),
  Calendar:object({eventId:string,orgId:uuid,type:{const:'calendar.synced'}},['eventId','orgId','type']),
  Task:object({id:uuid,org_id:uuid,project_id:uuid,title:string,description:string,status:stage,priority:{type:'string',enum:['low','normal','high']},version:integer,due_at:date,created_at:date,updated_at:date,assignee_id:{type:['string','null'],format:'uuid'},parent_id:{type:['string','null'],format:'uuid'},milestone_id:{type:['string','null'],format:'uuid'},started_at:date,completed_at:date,project_name:string,assignee:{type:['string','null']}},['id','title','status','version'])
};
schemas.StripeEvent=object({id:string,type:string,livemode:{const:false},data:object({object:anyObject},['object'])},['id','type','livemode','data']);
const fields={title:{...string,minLength:1,maxLength:140},description:{...string,maxLength:8000},priority:schemas.Task.properties.priority,dueAt:date,assigneeId:{type:['string','null'],format:'uuid'}};
schemas.TaskCreate=object({...fields,projectId:uuid,parentId:uuid,milestoneId:uuid},['title','projectId']);
schemas.TaskUpdate={...object({...fields,status:stage,version:{...integer,minimum:1}},['version']),minProperties:2};
const paths={}, exposed=[];
const base='/orgs/{orgId}';
const params=(name,location,schema,required=false)=>({name,in:location,required,schema});
const examples={
  Login:{email:'maya@orchard.example',password:'your-local-demo-password'},
  TaskCreate:{title:'Prepare launch checklist',projectId:'b54ea6a1-791c-4bb8-8d8f-98289a633eac',priority:'high'},
  TaskUpdate:{version:1,status:'active'},
  Organization:{name:'New workspace',ownerEmail:'maya@orchard.example'},
  Named:{name:'Delivery'},
  Project:{name:'Atlas Launch',description:'Prepare the Atlas release.'},
  Invite:{email:'new-member@orchard.example',role:'member'},
  Claim:{name:'New member',password:'your-local-demo-password',token:'paste-invitation-token'},
  AddMember:{userId:'b54ea6a1-791c-4bb8-8d8f-98289a633eac'},
  Milestone:{name:'Launch readiness',projectId:'b54ea6a1-791c-4bb8-8d8f-98289a633eac',dueAt:null},
  Rule:{name:'Review handoff',status:'review',message:'Ready for review.'},
  RuleUpdate:{enabled:false},
  Comment:{body:'Confirm the release owner.'},
  StripeEvent:{id:'evt_sandbox',type:'checkout.session.completed',livemode:false,data:{object:{}}},
  Calendar:{eventId:'example-01',orgId:'b54ea6a1-791c-4bb8-8d8f-98289a633eac',type:'calendar.synced'}
};
const error=(description,code)=>({description,content:{'application/json':{schema:ref('Error'),example:{error:{code,message:description,requestId:'03453fc0-558d-484b-aede-8e2d6576b377'}}}}});
function add(method,path,summary,{request,example,success=200,response=anyObject,publicRoute=false,page=false,filter=false,file=false,event=false,stream=false}={}){
  const parameters=[...path.matchAll(/\{(\w+)\}/g)].map(match=>params(match[1],'path',uuid,true));
  if(page) parameters.push(params('limit','query',{...integer,minimum:1,maximum:100,default:50}),params('offset','query',{...integer,minimum:0,maximum:100000,default:0}));
  if(filter) parameters.push(params('projectId','query',uuid),params('status','query',stage));
  if(method!=='get'&&!event) parameters.push({...params('Origin','header',string,true),description:'Must exactly match WEB_ORIGIN.'});
  if(file&&method==='post') parameters.push(params('x-file-name','header',string,true));
  if(event==='stripe') parameters.push(params('Stripe-Signature','header',string,true));
  if(event===true) parameters.push(params('x-event-time','header',string,true),params('x-event-signature','header',string,true));
  const ok={description:success===204?'No content':'Successful request'};
  const envelope=object({data:response,...(page?{meta:anyObject}:{})},['data']);
  if(success!==204) ok.content=stream?{'text/event-stream':{schema:string}}:file&&method==='get'?{'application/octet-stream':{schema:{type:'string',format:'binary'}}}:{'application/json':{schema:envelope}};
  if(path.endsWith('/tasks/{id}')&&method==='patch') ok.content['application/json'].example={data:{id:'03453fc0-558d-484b-aede-8e2d6576b377',title:'Prepare launch checklist',status:'active',version:2}};
  const op={summary,parameters,security:publicRoute?[]:[{accessCookie:[]}],responses:{
    [success]:ok,400:error('Malformed input','INVALID_JSON'),401:error('Authentication required','UNAUTHENTICATED'),403:error('Action denied','FORBIDDEN'),404:error('Resource unavailable','NOT_FOUND'),409:error('Conflicting state','STALE_TASK'),413:error('Payload too large','TOO_LARGE'),422:error('Validation failed','VALIDATION'),429:error('Rate limit reached','RATE_LIMIT'),503:error('Dependency unavailable','SERVICE_UNAVAILABLE')
  }};
  if(request || (file&&method==='post')){
    const type=file?'application/octet-stream':'application/json';
    op.requestBody={required:true,content:{[type]:{schema:request?ref(request):{type:'string',format:'binary'},...((example??examples[request])?{example:example??examples[request]}:{})}}};
  }
  (paths[path]??={})[method]=op;
  exposed.push({method,path,summary,example:example??examples[request],event,file});
}
const publicRoute=true;
add('post','/login','Create a session',{request:'Login',publicRoute});
add('post','/refresh','Rotate the refresh cookie',{publicRoute});
add('post','/logout','Revoke the session',{publicRoute,success:204});
add('post','/invitations/accept','Claim an invitation',{request:'Claim',publicRoute});
add('post','/webhooks/calendar','Accept a timestamped, HMAC-signed calendar event',{request:'Calendar',publicRoute,event:true});
add('post','/webhooks/stripe','Verify a Stripe sandbox billing event',{request:'StripeEvent',publicRoute,event:'stripe'});
add('get','/me','Read the current identity and memberships');
add('get','/organizations','List organizations as platform administrator',{page:true,response:list(anyObject)});
add('post','/organizations','Create an organization and assign its owner',{request:'Organization',success:201});
for(const [resource,schema] of [['projects','Project'],['teams','Named'],['milestones','Milestone'],['rules','Rule'],['tasks','TaskCreate']]){
  add('get',base+'/'+resource,'List '+resource,{page:true,filter:resource==='tasks',response:list(resource==='tasks'?ref('Task'):anyObject)});
  add('post',base+'/'+resource,'Create '+resource,{request:schema,success:201,response:resource==='tasks'?ref('Task'):anyObject});
}
for(const resource of ['members','activity','audit','notifications']) add('get',base+'/'+resource,'List '+resource,{page:true,response:list(anyObject)});
add('patch',base+'/projects/{id}','Update a project',{request:'Project'});
add('post',base+'/teams/{id}/members','Add a team member',{request:'AddMember',success:201});
add('post',base+'/invitations','Create an invitation',{request:'Invite',success:201});
add('patch',base+'/rules/{id}','Enable or disable an automation',{request:'RuleUpdate'});
add('get',base+'/tasks/{id}','Read a task',{response:ref('Task')});
add('patch',base+'/tasks/{id}','Update the supplied task version',{request:'TaskUpdate',response:ref('Task')});
add('get',base+'/tasks/{id}/comments','List task comments',{page:true,response:list(anyObject)});
add('post',base+'/tasks/{id}/comments','Post a comment',{request:'Comment',success:201});
add('get',base+'/tasks/{id}/attachments','List task attachments',{response:list(anyObject)});
add('post',base+'/tasks/{id}/attachments','Attach a file of up to 5 MiB',{file:true,success:201});
add('get',base+'/attachments/{id}','Download an authorized attachment',{file:true});
add('patch',base+'/notifications/{id}','Mark an inbox item as read');
add('get',base+'/analytics','Read workspace analytics');
add('post',base+'/analytics','Queue an analytics refresh',{success:202});
add('get',base+'/jobs','Inspect failed jobs as the owner',{response:list(anyObject)});
add('post',base+'/jobs/{id}/retry','Recover a failed job as the owner',{success:202});
add('get',base+'/billing','Read the organization subscription as owner');
add('post',base+'/billing/checkout','Create or resume an owner-only Stripe sandbox checkout',{success:201});
add('post',base+'/billing/portal','Open the owner-only Stripe sandbox customer portal',{success:201});
add('get',base+'/events','Subscribe to workspace change signals',{stream:true});
const spec={openapi:'3.1.0',info:{title:'WorkSphere Core API',version:'1.0.0',
  description:'Versioned workspace API. Login sets HttpOnly cookies. Operations that change state require the exact configured Origin. General limits are 300 API requests per minute per IP and 20 authentication requests per minute per IP. The calendar signature is lowercase hex HMAC-SHA256 of the Unix timestamp, a dot, and the raw JSON bytes. Timestamps are accepted within five minutes.'},
  servers:[{url:'/api/v1'}],paths,components:{securitySchemes:{accessCookie:{type:'apiKey',in:'cookie',name:'ws_access'}},schemas}};
const collection={info:{name:'WorkSphere Core API',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
  variable:[{key:'base',value:'http://localhost:3000/api/v1'},{key:'origin',value:'http://localhost:3000'},{key:'orgId',value:''},{key:'id',value:''},{key:'eventTime',value:''},{key:'eventSignature',value:''},{key:'stripeSignature',value:''}],
  item:exposed.map(({method,path,summary,example,event,file})=>({name:summary,request:{method:method.toUpperCase(),
    header:[...(method==='get'||event?[]:[{key:'Origin',value:'{{origin}}'}]),...(example?[{key:'Content-Type',value:'application/json'}]:[]),...(event==='stripe'?[{key:'Stripe-Signature',value:'{{stripeSignature}}'}]:[]),...(event===true?[{key:'x-event-time',value:'{{eventTime}}'},{key:'x-event-signature',value:'{{eventSignature}}'}]:[]),...(file&&method==='post'?[{key:'content-type',value:'application/octet-stream'},{key:'x-file-name',value:'checklist.txt'}]:[])],
    url:'{{base}}'+path.replaceAll(/\{(\w+)\}/g,'{{$1}}'),...(example?{body:{mode:'raw',raw:JSON.stringify(example,null,2)}}:{})}}))};
for(const [file,value] of [['openapi.json',spec],['WorkSphere.postman_collection.json',collection]]){
  await writeFile(new URL('./'+file,import.meta.url),JSON.stringify(value,null,2)+'\n');
}
