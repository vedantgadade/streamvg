const corsHeaders = (request) => {
  const origin = request.headers.get("Origin") || "";
  const allowed = origin === "https://streamvg.pages.dev" || /^https:\/\/[a-z0-9-]+\.streamvg\.pages\.dev$/i.test(origin);
  return {"Access-Control-Allow-Origin":allowed?origin:"https://streamvg.pages.dev","Vary":"Origin","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type","Cache-Control":"no-store"};
};
export async function onRequestOptions({request}) { return new Response(null,{status:204,headers:corsHeaders(request)}); }
export async function onRequestGet({request,env,params}) {
 const headers=corsHeaders(request),code=String(params.code||"");
 if(!/^[a-f0-9]{32}$/.test(code))return Response.json({error:"Invalid TV connection."},{status:400,headers});
 const store=env.REMOTE_SESSIONS;
 if(!store)return Response.json({error:"Remote storage is not configured yet. Add the REMOTE_SESSIONS KV binding in Cloudflare Pages."},{status:503,headers});
 const raw=await store.get(code);if(!raw)return Response.json({error:"This TV connection has expired. Create a new QR code."},{status:410,headers});
 const value=JSON.parse(raw),remaining=Math.floor((value.expiresAt-Date.now())/1000);
 if(remaining<=0){await store.delete(code);return Response.json({error:"This TV connection has expired. Create a new QR code."},{status:410,headers})}
 const url=value.url||value.pendingUrl||null;
 if(url){value.url=null;value.pendingUrl=null;value.status="received";value.received=true;value.receivedAt=Date.now();await store.put(code,JSON.stringify(value),{expirationTtl:remaining})}
 return Response.json({url,expiresIn:remaining},{headers});
}
