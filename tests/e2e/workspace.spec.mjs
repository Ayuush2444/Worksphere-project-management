import {test,expect} from '@playwright/test';
import {fixturePassword} from '../../apps/api/fixtures.mjs';
import {mkdir} from 'node:fs/promises';

const evidence=process.env.SAVE_EVIDENCE==='1';
async function shot(page,name,testInfo){
  if(!evidence || testInfo.project.name==='Firefox')return;
  await mkdir('evidence/screenshots',{recursive:true});
  await page.screenshot({path:'evidence/screenshots/'+testInfo.project.name+'-'+name+'.png',fullPage:true,animations:'disabled'});
}
async function login(page,email='maya@orchard.example'){
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(fixturePassword);
  await page.getByRole('button',{name:'Sign in'}).click();
}
async function navigate(page,name){
  const toggle=page.getByRole('button',{name:'Toggle navigation'});
  if(await toggle.isVisible()) await toggle.click();
  await page.getByRole('navigation').getByRole('button',{name,exact:true}).click();
}
test('owner signs in, navigates, creates a task, comments, and signs out',async({page},testInfo)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Welcome back.'})).toBeVisible();
  await shot(page,'01-sign-in',testInfo);
  await login(page);
  await expect(page.getByRole('heading',{name:'Delivery board'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Finalize launch checklist/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await shot(page,'02-delivery-board',testInfo);
  await page.getByRole('button',{name:/Finalize launch checklist/}).click();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Finalize launch checklist'})).toBeVisible();
  await expect(page.getByText('Please confirm the release owner before the review.')).toBeVisible();
  await shot(page,'03-task-details',testInfo);
  await page.getByRole('button',{name:'Close dialog'}).click();
  await navigate(page,'Analytics');
  await expect(page.getByRole('heading',{name:'Project health'})).toBeVisible();
  await shot(page,'04-analytics',testInfo);
  await navigate(page,'Automations');
  await expect(page.getByRole('heading',{name:'Review handoff'})).toBeVisible();
  await shot(page,'05-automations',testInfo);
  await navigate(page,'Audit log');
  await expect(page.getByRole('heading',{name:'project created'}).first()).toBeVisible();
  await shot(page,'06-audit-log',testInfo);
  await navigate(page,'Board');
  await page.getByRole('button',{name:/New task/}).click();
  const title='Browser check '+testInfo.project.name+' '+Date.now();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('dialog').getByRole('combobox',{name:'Project',exact:true}).selectOption({label:'Atlas Launch'});
  await shot(page,'08-new-task',testInfo);
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:new RegExp(title)}).click();
  await page.getByLabel('Add comment').fill('Synthetic browser verification');
  await page.getByRole('button',{name:'Post comment'}).click();
  await expect(page.getByText('Synthetic browser verification',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Close dialog'}).click();
  const toggle=page.getByRole('button',{name:'Toggle navigation'});
  if(await toggle.isVisible()) await toggle.click();
  await page.getByRole('button',{name:'Sign out'}).click();
  await expect(page.getByRole('heading',{name:'Welcome back.'})).toBeVisible();
  expect(errors).toEqual([]);
});
test('two browser sessions show a stale edit conflict and preserve the saved version',async({page,browser},testInfo)=>{
  const email='maya@orchard.example';
  const second=await browser.newPage({viewport:page.viewportSize()??undefined});
  const title='Version check '+testInfo.project.name+' '+Date.now();
  try{
    await page.goto('/');
    await login(page,email);
    await page.getByRole('button',{name:/New task/}).click();
    await page.getByLabel('Title').fill(title);
    await page.getByRole('dialog').getByRole('combobox',{name:'Project',exact:true}).selectOption({label:'Atlas Launch'});
    await page.getByRole('button',{name:'Create',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await second.goto(new URL('/',page.url()).toString());
    await login(second,email);
    for(const tab of [page,second]){
      await tab.getByRole('button',{name:new RegExp(title)}).click();
      await expect(tab.getByText('Version 1',{exact:true})).toBeVisible();
    }
    await page.getByLabel('Description').fill('First editor saved this update.');
    await second.getByLabel('Description').fill('Second editor still has a draft.');
    await page.getByRole('button',{name:'Save changes'}).click();
    await expect(page.getByText('Version 2',{exact:true})).toBeVisible();
    await second.getByRole('button',{name:'Save changes'}).click();
    await expect(second.getByRole('dialog').getByRole('alert')).toContainText('This task changed');
    await expect(second.getByLabel('Description')).toHaveValue('Second editor still has a draft.');
    await shot(second,'14-stale-edit',testInfo);
    await second.getByRole('button',{name:'Reload task'}).click();
    await expect(second.getByLabel('Description')).toHaveValue('First editor saved this update.');
  }finally{await second.close();}
});
test('auditor is read-only and a separate organization sees its own tasks',async({page},testInfo)=>{
  await page.goto('/');
  await login(page,'nina@orchard.example');
  await expect(page.getByRole('button',{name:/Finalize launch checklist/})).toBeVisible();
  await expect(page.getByRole('button',{name:/New task/})).toHaveCount(0);
  await page.getByRole('button',{name:/Finalize launch checklist/}).click();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Finalize launch checklist'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Save changes'})).toHaveCount(0);
  await expect(page.getByLabel('Add comment')).toHaveCount(0);
  await shot(page,'07-auditor',testInfo);
  await page.context().clearCookies();
  await page.goto('/');
  await login(page,'alex@haven.example');
  await expect(page.getByRole('button',{name:/Harbor budget review/})).toBeVisible();
  await expect(page.getByRole('button',{name:/Finalize launch checklist/})).toHaveCount(0);
});

test('the main page selects sample accounts while the server enforces the signed-in role',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Choose a workspace role.'})).toBeVisible();
  const accounts=page.getByRole('group',{name:'Demo accounts'});
  await expect(accounts.getByRole('button')).toHaveCount(6);
  const owner=accounts.getByRole('button',{name:'Organization owner, Maya Chen',exact:true});
  const auditor=accounts.getByRole('button',{name:'Auditor, Nina Brooks',exact:true});
  await owner.click();
  await expect(owner).toHaveAttribute('aria-pressed','true');
  await expect(page.getByLabel('Work email')).toHaveValue('maya@orchard.example');
  await expect(page.getByLabel('Password')).toBeFocused();
  await page.getByLabel('Password').fill('Old test password');
  await auditor.click();
  await expect(owner).toHaveAttribute('aria-pressed','false');
  await expect(auditor).toHaveAttribute('aria-pressed','true');
  await expect(page.getByLabel('Password')).toHaveValue('');
  await page.getByRole('button',{name:'Use a different account'}).click();
  await expect(page.getByLabel('Work email')).toHaveValue('');
  await auditor.click();
  await page.getByLabel('Password').fill(fixturePassword);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Delivery board'})).toBeVisible();
  await expect(page.getByRole('button',{name:/New task/})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('an owner can view billing and the free plan',async({page})=>{
  await page.goto('/');
  await login(page);
  await expect(page.getByRole('heading',{name:'Delivery board'})).toBeVisible();
  await navigate(page,'Billing');
  await expect(page.getByRole('heading',{name:'Billing',exact:true})).toBeVisible();
  const plans=page.getByRole('region',{name:'Subscription plans'});
  await expect(plans.getByRole('heading',{name:'Team',exact:true})).toBeVisible();
  await expect(plans.getByRole('status')).toContainText('Current plan: Free');
});
