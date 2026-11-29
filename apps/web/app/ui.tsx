'use client';
import {useEffect,useRef} from 'react';
import type {ReactNode} from 'react';
import {date,initials} from './model';
import type {Task} from './model';

export function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close();},[]);
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={e=>{e.preventDefault();close();}}><div className="dialog-head"><h2 id="dialog-title">{title}</h2><button className="icon" onClick={close} aria-label="Close dialog">×</button></div>{children}</dialog>;
}
export function TaskCard({task,open}:{task:Task;open:()=>void}){
  return <button className="task" onClick={open}><span className="task-top"><span className="tag">{task.project_name||'Project'}</span><span className={'priority '+task.priority}><i/>{task.priority}</span></span><span className="task-title">{task.title}</span>{task.description&&<span className="task-desc">{task.description}</span>}<span className="task-footer"><span>{task.due_at?'◷ '+date(task.due_at):'No due date'}</span><span className="avatar tiny" title={task.assignee||'Unassigned'}>{task.assignee?initials(task.assignee):'–'}</span></span></button>;
}
