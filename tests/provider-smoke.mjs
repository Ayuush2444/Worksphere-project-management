import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const origin=process.env.PLAYWRIGHT_BASE_URL||'http://localhost:3000';
const api=origin+'/api/v1';
const email='sandbox-delivery@orchard.example';
const credentials={email:'maya@orchard.example',password:'Orchard-demo-2026!'};
const login=await fetch(api+'/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(credentials)});
assert.equal(login.status,200);
const cookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
const call=(path,options={})=>fetch(api+path,{...options,headers:{origin,cookie,...options.headers}});
const {data:{organizations:[workspace]}}=await (await call('/me')).json();
const base='/orgs/'+workspace.id;
const {data:[task]}=await (await call(base+'/tasks')).json();
assert.ok(task);
const contents='Synthetic storage verification';
const upload=await call(base+'/tasks/'+task.id+'/attachments',{method:'POST',headers:{
  'content-type':'application/octet-stream','x-file-name':'verification.txt'
},body:contents});
assert.equal(upload.status,201);
const {data:file}=await upload.json();
const download=await call(base+'/attachments/'+file.id);
assert.equal(download.status,200);
assert.match(download.headers.get('content-disposition'),/^attachment/);
assert.equal(await download.text(),contents);
const invitation=await call(base+'/invitations',{method:'POST',headers:{
  'content-type':'application/json'
},body:JSON.stringify({email,role:'member'})});
assert.equal(invitation.status,201);
const {data:invite}=await invitation.json();
const mailpit=process.env.MAILPIT_URL||'http://localhost:8025';
for(let i=0;i<30;i++){
  const mail=await (await fetch(mailpit+'/api/v1/messages')).json();
  const matches=mail.messages.filter(message=>message.To.some(recipient=>recipient.Address===email));
  assert.ok(matches.length<=1);
  if(matches.length===1){
    const message=await (await fetch(mailpit+'/api/v1/message/'+matches[0].ID)).json();
    assert.ok(message.Text.includes(invite.inviteUrl));
    console.log('S3 round-trip and SMTP sandbox delivery passed.');
    process.exit(0);
  }
  await delay(750);
}
throw Error('SMTP sandbox delivery did not arrive.');
