import {Pool} from 'pg';
import {readFile} from 'node:fs/promises';

const migrations=['001_initial.sql','002_billing.sql'];
export const migration=(version=1)=>readFile(new URL('../../db/'+migrations[version-1],import.meta.url),'utf8');
export const migrationCount=migrations.length;

export function database(url) {
  const pool=new Pool({connectionString:url,connectionTimeoutMillis:2500,statement_timeout:4500,max:16});
  pool.on('error', e=>console.error(JSON.stringify({event:'idle_database_error',code:e.code})));
  return {
    query:(...args)=>pool.query(...args),
    close:()=>pool.end(),
    async migrate(){
      await this.tx(async client=>{
        await client.query('SELECT pg_advisory_xact_lock(728114)');
        await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
        for(let version=1;version<=migrationCount;version++){
          const {rowCount}=await client.query('SELECT version FROM schema_migrations WHERE version=$1',[version]);
          if(rowCount) continue;
          await client.query(await migration(version));
          await client.query('INSERT INTO schema_migrations(version) VALUES($1)',[version]);
        }
      });
    },
    async tx(work){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const result=await work(client);
        await client.query('COMMIT');
        return result;
      }catch(error){
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{ client.release(); }
    }
  };
}
