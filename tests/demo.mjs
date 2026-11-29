import {chromium} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {fixturePassword} from '../apps/api/fixtures.mjs';

await mkdir('evidence/screenshots',{recursive:true});
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE,slowMo:330});
const recording=await browser.newContext({viewport:{width:1280,height:800},recordVideo:{dir:'.runtime/demo',size:{width:1280,height:800}}});
const page=await recording.newPage();
const base=process.env.PLAYWRIGHT_BASE_URL||'http://localhost:3000';
const video=page.video();
const screenshot=(name)=>page.screenshot({path:'evidence/screenshots/desktop-'+name+'.png',fullPage:true,animations:'disabled'});
async function login(email){
  await page.goto(base);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(fixturePassword);
  await page.getByRole('button',{name:'Sign in'}).click();
}
async function nav(name){
  await page.getByRole('navigation').getByRole('button',{name,exact:true}).click();
}
try{
  await login('maya@orchard.example');
  await page.getByRole('button',{name:/Finalize launch checklist/}).click();
  await page.getByRole('dialog').getByRole('heading',{name:'Finalize launch checklist'}).waitFor();
  await page.getByRole('button',{name:'Close dialog'}).click();
  await nav('Projects');
  await page.getByRole('heading',{name:'Atlas Launch'}).waitFor();
  await screenshot('09-projects');
  await nav('Teams');
  await page.getByRole('heading',{name:'Delivery'}).waitFor();
  await screenshot('10-teams');
  await nav('Milestones');
  await page.getByRole('heading',{name:'Launch readiness'}).waitFor();
  await screenshot('11-milestones');
  await nav('Analytics');
  await page.getByRole('heading',{name:'Project health'}).waitFor();
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
  await login('admin@worksphere.example');
  await page.getByRole('heading',{name:'Haven Works'}).waitFor();
  await screenshot('12-platform-admin');
  await page.goto(base+'/api/docs');
  await page.getByRole('heading',{name:/WorkSphere Core API/}).waitFor();
  await page.screenshot({path:'evidence/screenshots/desktop-13-swagger.png',animations:'disabled'});
  await recording.close();
  await video.saveAs('evidence/worksphere-demo.webm');
}finally{
  await browser.close();
}
