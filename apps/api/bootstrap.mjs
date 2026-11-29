import {database} from './db.mjs';
import {email,name,password} from './schema.mjs';
import {passwordHash} from './security.mjs';

const config=process.env;
const address=email.parse(config.BOOTSTRAP_EMAIL);
const label=name.parse(config.BOOTSTRAP_NAME);
const secret=await passwordHash(password.parse(config.BOOTSTRAP_PASSWORD));
const db=database(config.DATABASE_URL);
try{
  await db.migrate();
  await db.tx(async client=>{
    await client.query('SELECT pg_advisory_xact_lock(728115)');
    const {rowCount}=await client.query('SELECT id FROM users LIMIT 1');
    if(rowCount) throw Error('Bootstrap requires a new database. Use invitations for subsequent changes.');
    const {rows:[user]}=await client.query('INSERT INTO users(email,name,password_hash,platform_admin) VALUES($1,$2,$3,true) RETURNING id',[address,label,secret]);
    const {rows:[org]}=await client.query('INSERT INTO organizations(name) VALUES($1) RETURNING id',[name.parse(config.BOOTSTRAP_ORG)]);
    await client.query("INSERT INTO memberships VALUES($1,$2,'owner')",[org.id,user.id]);
  });
  console.log('Initial workspace and administrator created.');
}finally{await db.close();}
