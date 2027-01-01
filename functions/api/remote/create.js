const corsHeaders = (request) => {
  const origin = request.headers.get("Origin") || "";
  const allowed = origin === "https://streamvg.pages.dev" || /^https:\/\/[a-z0-9-]+\.streamvg\.pages\.dev$/i.test(origin);
  return {"Access-Control-Allow-Origin":allowed?origin:"https://streamvg.pages.dev","Vary":"Origin","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type","Cache-Control":"no-store"};
};
export async function onRequestOptions({request}) { return new Response(null,{status:204,headers:corsHeaders(request)}); }
export async function onRequestPost({request,env}) {
 const headers=corsHeaders(request),store=env.REMOTE_SESSIONS;
 if(!store)return Response.json({error:"Remote storage is not configured yet. Add the REMOTE_SESSIONS KV binding in Cloudflare Pages."},{status:503,headers});
 const code=crypto.randomUUID().replace(/-/g,""),expiresAt=Date.now()+15*60*1000;
 await store.put(code,JSON.stringify({expiresAt,url:null,pendingUrl:null,status:"waiting",received:false,receivedAt:null}),{expirationTtl:900});
 return Response.json({code,expiresIn:900},{headers});
}
