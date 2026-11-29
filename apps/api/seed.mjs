import {database} from './db.mjs';
import {seed} from './fixtures.mjs';
if(process.env.ALLOW_DEMO_SEED!=='1') throw Error('Demo seed requires ALLOW_DEMO_SEED=1');
const db=database(process.env.DATABASE_URL);
try{await db.migrate();await seed(db);console.log('Synthetic WorkSphere workspace seeded.');}
finally{await db.close();}
