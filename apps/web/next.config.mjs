const api=process.env.CORE_API_URL||'http://127.0.0.1:4100';
const config={agentRules:false,output:process.env.STANDALONE==='1'?'standalone':undefined,poweredByHeader:false,
  async rewrites(){return [{source:'/api/:path*',destination:api+'/api/:path*'}];}
};
export default config;
