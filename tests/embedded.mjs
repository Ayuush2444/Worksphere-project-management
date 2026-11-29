import {PGlite} from '@electric-sql/pglite';
import {migration} from '../apps/api/db.mjs';
export async function embedded(location){
  const sql=new PGlite(location);
  await sql.exec(await migration());
  const wrap=client=>({query:async(...args)=>{const result=await client.query(...args);return {...result,rowCount:result.rows.length||result.affectedRows||0};}});
  return {...wrap(sql),tx:work=>sql.transaction(client=>work(wrap(client))),close:()=>sql.close()};
}
