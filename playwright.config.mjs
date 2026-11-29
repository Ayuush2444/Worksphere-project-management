import {defineConfig,devices} from '@playwright/test';
const localPath=process.env.BROWSER_EXE;
export default defineConfig({
  testDir:'tests/e2e',fullyParallel:false,workers:1,retries:0,timeout:45000,
  reporter:[['list'],['html',{open:'never'}]],
  use:{baseURL:process.env.PLAYWRIGHT_BASE_URL||'http://localhost:3000',trace:'retain-on-failure',
    launchOptions:{args:['--disable-crash-reporter','--disable-breakpad']}},
  projects:[{name:'desktop',use:{...devices['Desktop Chrome'],...(localPath?{launchOptions:{executablePath:localPath}}:{})}},{name:'mobile',use:{...devices['Pixel 7'],...(localPath?{launchOptions:{executablePath:localPath}}:{})}},{name:'Firefox',use:{...devices['Desktop Firefox'],launchOptions:{args:[]}}},...(process.env.EDGE_EXE?[{name:'Edge',use:{...devices['Desktop Chrome'],launchOptions:{executablePath:process.env.EDGE_EXE,args:['--disable-crash-reporter','--disable-breakpad']}}}]:[])]
});
