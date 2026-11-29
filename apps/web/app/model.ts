export type Org={id:string;name:string;role:string};
export type Identity={id:string;name:string;email:string;platform_admin:boolean;organizations:Org[]};
export type Entry={id:string;sequence?:string;name?:string;description?:string;message?:string;action?:string;actor?:string;role?:string;due_at?:string;created_at?:string;read_at?:string;failed_at?:string;kind?:string;enabled?:boolean;trigger_status?:string;project_id?:string};
export type Status='backlog'|'active'|'review'|'done';
export type Task={id:string;title:string;description:string;project_id:string;project_name?:string;status:Status;priority:string;assignee?:string;assignee_id?:string;due_at?:string;version:number};
export type Report={report:{total:number;overdue:number;cycle_time_hours:number|null;on_time_percent:number|null;workload:Record<string,number>;project_health:Record<string,{total:number;done:number;overdue:number}>}};
export const stages:{key:Status;label:string;symbol:string}[]=[
  {key:'backlog',label:'Backlog',symbol:'◌'},{key:'active',label:'In progress',symbol:'◐'},
  {key:'review',label:'In review',symbol:'◈'},{key:'done',label:'Done',symbol:'✓'}
];
export const transitions:Record<Status,Status[]>={backlog:['active'],active:['backlog','review'],review:['active','done'],done:['active']};
export const date=(value?:string)=>value?new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
export const initials=(value:string)=>value.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
export const dueDate=(value:FormDataEntryValue|null)=>value?new Date(String(value)+'T23:59:59').toISOString():null;
