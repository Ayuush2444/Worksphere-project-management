// @vitest-environment jsdom
import {fireEvent,render,screen,cleanup} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {TaskCard} from '../apps/web/app/ui';
import type {Task} from '../apps/web/app/model';

afterEach(cleanup);
it('renders user text as text, associates the assignee, and opens with its semantic control',()=>{
  const task:Task={id:'1',title:'Review <caption>',description:'<img src=x>',project_id:'2',project_name:'Atlas',status:'review',priority:'high',assignee:'Maya Chen',version:1};
  const open=vi.fn();
  const {container}=render(<TaskCard task={task} open={open}/>);
  expect(screen.getByText('Review <caption>')).toBeTruthy();
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByTitle('Maya Chen').textContent).toBe('MC');
  fireEvent.click(screen.getByRole('button'));
  expect(open).toHaveBeenCalledOnce();
});
