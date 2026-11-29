import {expect,it} from 'vitest';
import {createServer as http} from 'node:http';
import {createServer as tcp} from 'node:net';
import {once} from 'node:events';
import {mailer,storage} from '../apps/api/integrations.mjs';

async function withServer(server,work){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{return await work(server.address().port);}
  finally{await new Promise(resolve=>server.close(resolve));}
}
it('round-trips a private attachment through the S3 network adapter',async()=>{
  let object;
  const observed=[];
  const endpoint=http(async(req,res)=>{
    const path=new URL(req.url,'http://fixture').pathname;
    observed.push({method:req.method,path,authorization:req.headers.authorization});
    if(path!=='/worksphere/tenant/file') return res.writeHead(404).end();
    if(req.method==='PUT'){
      const chunks=[];
      for await(const chunk of req) chunks.push(chunk);
      object=Buffer.concat(chunks);
      return res.writeHead(200).end();
    }
    if(req.method==='GET'&&object) return res.writeHead(200,{'content-type':'application/octet-stream'}).end(object);
    if(req.method==='DELETE'){
      object=undefined;
      return res.writeHead(204).end();
    }
    res.writeHead(404).end();
  });
  await withServer(endpoint,async port=>{
    const s3=storage({S3_BUCKET:'worksphere',S3_ENDPOINT:'http://127.0.0.1:'+port,S3_ACCESS_KEY:'fixture',S3_SECRET_KEY:'fixture-secret'});
    await s3.put('tenant/file',Buffer.from('report'));
    const file=await s3.get('tenant/file');
    expect(await file.Body.transformToString()).toBe('report');
    await s3.delete('tenant/file');
    expect(object).toBeUndefined();
    expect(observed.map(x=>x.method)).toEqual(['PUT','GET','DELETE']);
    expect(observed.every(x=>x.authorization?.startsWith('AWS4-HMAC-SHA256 '))).toBe(true);
  });
});

it('sends a uniquely identified invitation through the SMTP network adapter',async()=>{
  let message='';
  const smtp=tcp(socket=>{
    socket.setEncoding('utf8');
    socket.write('220 test.example ready\r\n');
    let buffer='', inData=false;
    socket.on('data',chunk=>{
      buffer+=chunk;
      let next;
      while((next=buffer.indexOf('\r\n'))>=0){
        const line=buffer.slice(0,next);
        buffer=buffer.slice(next+2);
        if(inData){
          if(line==='.') {inData=false;socket.write('250 queued\r\n');}
          else message+=line+'\n';
        }else if(line.startsWith('EHLO')) socket.write('250 test.example\r\n');
        else if(line==='DATA') {inData=true;socket.write('354 send mail\r\n');}
        else if(line==='QUIT') socket.end('221 goodbye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await withServer(smtp,async port=>{
    const send=mailer({SMTP_URL:'smtp://127.0.0.1:'+port,SMTP_FROM:'work@orchard.example'});
    const result=await send({to:'new@orchard.example',subject:'Workspace invitation',text:'Open your invitation.',messageId:'<sample@worksphere.example>'});
    expect(result.accepted).toEqual(['new@orchard.example']);
    expect(message).toContain('Message-ID: <sample@worksphere.example>');
    expect(message).toContain('Open your invitation.');
  });
});
