import next from 'eslint-config-next/core-web-vitals';
export default [
  ...next,
  {ignores:['**/.next/**','**/next-env.d.ts','.runtime/**','.venv/**']},
  {settings:{next:{rootDir:'apps/web'}},rules:{'@next/next/no-html-link-for-pages':'off'}}
];
