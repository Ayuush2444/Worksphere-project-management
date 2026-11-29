import {createApp} from './app.mjs';
import {database} from './db.mjs';
import {storage} from './integrations.mjs';

const config=process.env;
if(!config.DATABASE_URL || !config.WEB_ORIGIN) throw new Error('Configure DATABASE_URL and WEB_ORIGIN');
const db=database(config.DATABASE_URL);
await db.migrate();
const server=createApp({db,config,store:storage(config)}).listen(Number(config.PORT||4100),config.BIND_HOST||'127.0.0.1');
server.requestTimeout=20000;
server.headersTimeout=12000;
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{
  server.close(async()=>{await db.close();process.exit(0);});
  setTimeout(()=>process.exit(1),12000).unref();
});
