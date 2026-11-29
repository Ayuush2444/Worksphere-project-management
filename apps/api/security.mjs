import {createHash,createHmac,randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {SignJWT,jwtVerify} from 'jose';

const derive=promisify(scrypt);
const lifetime=30*24*3600;
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const token=()=>randomBytes(32).toString('base64url');
export const inviteToken=(id,config)=>createHmac('sha256',config.INVITATION_SECRET||config.JWT_SECRET).update('invite:'+id).digest('base64url');

export async function passwordHash(password){
  const salt=randomBytes(16).toString('hex');
  const value=await derive(password,salt,64);
  return salt+':'+value.toString('hex');
}
export async function passwordMatches(password,stored){
  const [salt,hex]=(stored ?? '0'.repeat(32)+':'+ '0'.repeat(128)).split(':');
  const value=await derive(password,salt,64);
  return timingSafeEqual(value,Buffer.from(hex,'hex')) && Boolean(stored);
}

export function sessions(db,secret){
  if(!secret || Buffer.byteLength(secret)<32) throw new Error('JWT_SECRET requires 32 bytes');
  const key=Buffer.from(secret);
  async function issue(id,user,refresh){
    const access=await new SignJWT({sid:id}).setProtectedHeader({alg:'HS256'})
      .setIssuer('worksphere').setAudience('worksphere-api').setSubject(user).setIssuedAt().setExpirationTime('10m').sign(key);
    return {access,refresh};
  }
  return {
    async login(email,password){
      const {rows:[user]}=await db.query('SELECT id,password_hash FROM users WHERE email=$1',[email]);
      if(!await passwordMatches(password,user?.password_hash)) return null;
      const id=randomUUID(), refresh=token();
      await db.query("INSERT INTO sessions VALUES ($1,$2,$3,now()+$4*interval '1 second',NULL)",[id,user.id,digest(refresh),lifetime]);
      return issue(id,user.id,refresh);
    },
    async rotate(refresh){
      const hash=digest(refresh);
      const result=await db.tx(async client=>{
        const {rows:[row]}=await client.query(`SELECT s.* FROM sessions s LEFT JOIN refresh_history h
          ON h.session_id=s.id AND h.token_hash=$1 WHERE (s.refresh_hash=$1 OR h.token_hash=$1)
          AND s.revoked_at IS NULL AND s.expires_at>now() FOR UPDATE OF s`,[hash]);
        if(!row) {
          await client.query('UPDATE sessions SET revoked_at=now() WHERE revoked_at IS NULL AND id=(SELECT session_id FROM refresh_history WHERE token_hash=$1)',[hash]);
          return null;
        }
        if(row.refresh_hash!==hash){
          await client.query('UPDATE sessions SET revoked_at=now() WHERE id=$1',[row.id]);
          return null;
        }
        const next=token();
        await client.query('INSERT INTO refresh_history VALUES ($1,$2)',[hash,row.id]);
        await client.query('UPDATE sessions SET refresh_hash=$1 WHERE id=$2',[digest(next),row.id]);
        return {id:row.id,user:row.user_id,next};
      });
      return result && issue(result.id,result.user,result.next);
    },
    async authenticate(access){
      if(!access) return null;
      let payload;
      try{
        ({payload}=await jwtVerify(access,key,{issuer:'worksphere',audience:'worksphere-api',algorithms:['HS256']}));
      }catch{ return null; }
      if(typeof payload.sid!=='string' || !payload.sub) return null;
      const {rows:[user]}=await db.query(`SELECT u.id,u.name,u.email,u.platform_admin,s.id AS session_id FROM sessions s
        JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND u.id=$2 AND s.revoked_at IS NULL AND s.expires_at>now()`,[payload.sid,payload.sub]);
      return user;
    },
    revoke: id=>db.query('UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[id])
  };
}
