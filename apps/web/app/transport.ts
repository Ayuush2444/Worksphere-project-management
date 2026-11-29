export class ApiError extends Error {constructor(public status:number,message:string){super(message);}}
let refresh:Promise<boolean>|undefined;
export async function request<T=unknown>(path:string,init:RequestInit={},retry=true):Promise<T>{
  const headers=new Headers(init.headers);
  if(typeof init.body==='string') headers.set('content-type','application/json');
  const res=await fetch('/api/v1'+path,{...init,headers});
  if(res.status===401&&retry){
    const rotate=async()=> (await fetch('/api/v1/me',{cache:'no-store'})).ok||(await fetch('/api/v1/refresh',{method:'POST'})).ok;
    refresh??=(async()=>navigator.locks?await navigator.locks.request('worksphere-session-refresh',rotate):await rotate())().finally(()=>{refresh=undefined;});
    if(await refresh) return request<T>(path,init,false);
  }
  if(res.status===204) return undefined as T;
  const json=await res.json().catch(()=>null);
  if(!res.ok) throw new ApiError(res.status,json?.error?.message||'The service is unavailable. Try again.');
  return json.data as T;
}
export const submit=<T=unknown>(path:string,data?:unknown,method='POST',retry=true)=>request<T>(path,{method,body:data===undefined?undefined:JSON.stringify(data)},retry);
