import {embedded} from './embedded.mjs';
import {database} from '../apps/api/db.mjs';
import {createApp} from '../apps/api/app.mjs';
import {seed} from '../apps/api/fixtures.mjs';

const config={JWT_SECRET:'local-test-secret-distinct-from-production-3812',
  WEB_ORIGIN:'http://localhost:3000',ANALYTICS_TOKEN:'local-analytics-secret-3812-distinct',
  ANALYTICS_URL:'http://127.0.0.1:8000'};
const db=process.env.TEST_DATABASE_URL?database(process.env.TEST_DATABASE_URL):await embedded();
if(process.env.TEST_DATABASE_URL) await db.migrate();
await seed(db);
const app=createApp({db,config,rate:false});
app.listen(4100,'127.0.0.1',()=>console.log('Synthetic preview API ready: 4100'));
