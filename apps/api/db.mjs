import {Pool} from 'pg';
import {readFile} from 'node:fs/promises';

export const migration = () => readFile(new URL('../../db/001_initial.sql',import.meta.url),'utf8');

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
        const {rowCount}=await client.query('SELECT version FROM schema_migrations WHERE version=1');
        if(!rowCount){
          await client.query(await migration());
          await client.query('INSERT INTO schema_migrations(version) VALUES(1)');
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
