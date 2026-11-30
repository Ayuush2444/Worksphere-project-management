import {PGlite} from '@electric-sql/pglite';
import {migration,migrationCount} from '../apps/api/db.mjs';
export async function embedded(location){
  const sql=new PGlite(location);
  for(let version=1;version<=migrationCount;version++) await sql.exec(await migration(version));
  const wrap=client=>({query:async(...args)=>{const result=await client.query(...args);return {...result,rowCount:result.rows.length||result.affectedRows||0};}});
  return {...wrap(sql),tx:work=>sql.transaction(client=>work(wrap(client))),close:()=>sql.close()};
}
