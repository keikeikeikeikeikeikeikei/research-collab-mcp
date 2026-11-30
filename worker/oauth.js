const enc = new TextEncoder();
const resourcePath = "/external/mcp";
const metadataPath = "/.well-known/oauth-protected-resource" + resourcePath;
const researchScope = "research.access";
const scopes = [researchScope, "offline_access"];
const chatgptRedirect = "https://chatgpt.com/connector_platform_oauth_redirect";
const chatgptScopedRedirect = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{8,120}$/;
const keyPattern = /^[a-zA-Z0-9_-]{43}$/;
const verifierPattern = /^[a-zA-Z0-9._~-]{43,128}$/;
const noStore = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options":"nosniff"};
const seconds = () => Math.floor(Date.now() / 1000);
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const un64 = value => Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")), c=>c.charCodeAt(0));
const hash = async value => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value))));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
async function macKey(env) {
  return crypto.subtle.importKey("raw",un64(env.RESEARCH_OAUTH_MAC_KEY),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}
async function seal(env, purpose, payload) {
  const sig = await crypto.subtle.sign("HMAC",await macKey(env),enc.encode(purpose + "." + payload));
  return payload + "." + b64(new Uint8Array(sig));
}
async function unseal(env, purpose, ticket, maxLength = 90) {
  if (!ticket || ticket.length > maxLength) return null;
  const split = ticket.lastIndexOf(".");
  const payload = ticket.slice(0,split), sig = ticket.slice(split+1);
  if (split < 1 || !keyPattern.test(sig) || !/^[a-zA-Z0-9_-]+$/.test(payload)) return null;
  return await crypto.subtle.verify("HMAC",await macKey(env),un64(sig),enc.encode(purpose + "." + payload)) ? payload : null;
}
const json = (data, status = 200, headers = {}) => Response.json(data,{status, headers:{...noStore, ...headers}});
const deny = (error, status = 400) => json({error}, status);
function html(content, status = 200) {
  return new Response("<!doctype html><title>ABC Joint Research</title>" + content, {status, headers:{
    ...noStore, "Content-Type":"text/html; charset=utf-8", "Referrer-Policy":"same-origin",
    "Content-Security-Policy":"default-src 'none'; form-action 'self' https://chatgpt.com/connector_platform_oauth_redirect https://chatgpt.com/connector/oauth/; frame-ancestors 'none'; base-uri 'none'",
  }});
}
function redirect(location, cookie) {
  const headers = {...noStore, Location: location};
  if (cookie) headers["Set-Cookie"] = cookie;
  return new Response(null, {status:303, headers});
}
function permittedRedirect(uri) {
  return uri === chatgptRedirect || chatgptScopedRedirect.test(uri);
}
async function registeredClient(env,id,issuer) {
  const payload = await unseal(env,"client",id,1500);
  if (!payload) return null;
  const data = JSON.parse(new TextDecoder().decode(un64(payload)));
  return data.issuer === issuer && Array.isArray(data.redirects)
    && data.redirects.every(uri=>permittedRedirect(uri)) ? data.redirects : null;
}
async function register(req,env,issuer) {
  if (req.method !== "POST") return deny("invalid_request",405);
  const text = await readLimited(req,4096);
  let body;
  try { body = JSON.parse(text); } catch { return deny("invalid_client_metadata"); }
  if (!body || !Array.isArray(body.redirect_uris) || body.redirect_uris.length < 1 || body.redirect_uris.length > 3
      || body.redirect_uris.some(uri=>typeof uri !== "string" || !permittedRedirect(uri))) return deny("invalid_redirect_uri");
  if (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== "none"
      || body.response_types && (!Array.isArray(body.response_types) || body.response_types.length !== 1 || body.response_types[0] !== "code")
      || body.grant_types && (!Array.isArray(body.grant_types) || !body.grant_types.includes("authorization_code")
          || body.grant_types.some(gt=>gt!=="authorization_code" && gt!=="refresh_token"))) return deny("invalid_client_metadata");
  const redirect_uris = [...new Set(body.redirect_uris)];
  const client_id = await seal(env,"client",b64(enc.encode(JSON.stringify({issuer,redirects:redirect_uris,id:random()}))));
  return json({client_id,client_id_issued_at:seconds(),redirect_uris,token_endpoint_auth_method:"none",
    response_types:["code"],grant_types:["authorization_code","refresh_token"]},201);
}
function isMember(env, digest) {
  if (!keyPattern.test(digest)) return false;
  try {
    const allowed = JSON.parse(env.RESEARCH_OAUTH_MEMBERS ?? "[]");
    return Array.isArray(allowed) && allowed.includes(digest);
  } catch {
    return false;
  }
}
function validScopes(wants) {
  return wants.includes(researchScope) && wants.every(s=>scopes.includes(s));
}
async function siteMemberKey(env,req) {
  const email = req.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  return email ? (await seal(env,"member",b64(enc.encode(email)))).split(".")[1] : "";
}
async function siteSubject(env, req) {
  if (!req.headers.get("oai-authenticated-user-id")) return "";
  const digest = await siteMemberKey(env,req);
  return isMember(env,digest) ? digest : "";
}
const cookieName = id => "__Host-research-oauth-" + id;
const cookie = (id,value,ttl) => cookieName(id) + "=" + value + "; Path=/; Max-Age=" + ttl + "; Secure; HttpOnly; SameSite=Lax";
function cookieValue(req,id) {
  const prefix = cookieName(id) + "=";
  const values = (req.headers.get("Cookie") ?? "").split(";").map(x=>x.trim()).filter(x=>x.startsWith(prefix));
  return values.length === 1 ? values[0].slice(prefix.length) : "";
}
async function form(req) {
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get("Content-Type") ?? "")) return null;
  const raw = await readLimited(req,4096);
  if (raw === null) return null;
  const params = new URLSearchParams(raw);
  return [...params.keys()].every(k => params.getAll(k).length === 1) ? params : null;
}
async function readLimited(req, max) {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "", size = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value,{stream:true});
  }
}
const single = (query,key) => query.getAll(key).length === 1 ? query.get(key) : "";
function complete(tx, issuer, pairs, sessionCookie) {
  const location = new URL(tx.redirect_uri);
  for (const [key,value] of Object.entries({...pairs,state:tx.client_state,iss:issuer})) location.searchParams.set(key,value);
  return redirect(location.toString(), sessionCookie);
}
async function authorize(req, env, issuer) {
  const q = new URL(req.url).searchParams;
  if (req.method === "GET" && !q.has("tx")) {
    const client = single(q,"client_id"), redirectUri = single(q,"redirect_uri");
    const redirects = await registeredClient(env,client,issuer);
    if (!redirects?.includes(redirectUri)) return deny("invalid_client");
    const target = {redirect_uri:redirectUri, client_state:single(q,"state")};
    const resource = single(q,"resource");
    if (resource !== issuer + resourcePath) return complete(target,issuer,{error:"invalid_target"});
    if (single(q,"response_type") !== "code") return complete(target,issuer,{error:"unsupported_response_type"});
    const challenge = single(q,"code_challenge");
    if (!target.client_state || target.client_state.length > 512 || !keyPattern.test(challenge)
       || single(q,"code_challenge_method") !== "S256") return complete(target,issuer,{error:"invalid_request"});
    const scope = single(q,"scope") || researchScope;
    if (!validScopes(scope.split(" "))) return complete(target,issuer,{error:"invalid_scope"});
    const id = random();
    const payload = b64(enc.encode(JSON.stringify({
      ...target,id,client_id:client,challenge,resource,scope,expires:seconds()+600,
    })));
    const session = await seal(env,"consent",payload);
    return redirect("/oauth/authorize?tx=" + id,cookie(id,session,600));
  }
  const id = single(q,"tx");
  if (!keyPattern.test(id)) return deny("invalid_request");
  const session = await unseal(env,"consent",cookieValue(req,id),2048);
  if (!session) return deny("invalid_request");
  const tx = JSON.parse(new TextDecoder().decode(un64(session)));
  if (tx.id !== id || tx.expires <= seconds()) return deny("invalid_request");
  const visitor = req.headers.get("oai-authenticated-user-id");
  if (req.method === "GET") {
    const path = "/oauth/authorize?tx=" + id;
    const signIn = "/signin-with-chatgpt?return_to=" + encodeURIComponent(path);
    return html('<p>ABC Joint Research. Authorized collaboration only.</p>'
      + (visitor ? '<form method="post"><button name="decision" value="accept">Authorize ' + tx.scope + '</button><button name="decision" value="deny">Decline</button></form>'
        : '<p><a href="' + signIn + '" target="_top">Sign in to this Site with ChatGPT</a></p>'));
  }
  if (req.method !== "POST") return deny("invalid_request",405);
  if (req.headers.get("Origin") !== issuer) return deny("invalid_request",403);
  const body = await form(req);
  if (!body) return deny("invalid_request");
  const decision = body.get("decision");
  let subject = "";
  if (decision === "accept" && visitor) subject = await siteSubject(env,req);
  const clear = cookie(id,"",0);
  if (!subject || !validScopes(tx.scope.split(" "))) {
    return complete(tx,issuer,{error:"access_denied"},clear);
  }
  const code = await seal(env,"code",random()), codeHash = await hash(code);
  const batch = await env.DB.batch([
    env.DB.prepare("INSERT INTO oauth_code_receipts(id,code_hash,expires) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING")
      .bind(id,codeHash,tx.expires),
    env.DB.prepare("INSERT INTO oauth_codes(code_hash,client_id,redirect_uri,challenge,resource,scope,subject,expires) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM oauth_code_receipts WHERE id=? AND code_hash=?)")
      .bind(codeHash,tx.client_id,tx.redirect_uri,tx.challenge,tx.resource,tx.scope,subject,seconds()+120,id,codeHash),
  ]);
  return batch[0].meta.changes === 1
    ? complete(tx,issuer,{code},clear)
    : complete(tx,issuer,{error:"invalid_request"},clear);
}
async function exchange(req,env,issuer) {
  if (req.method !== "POST") return deny("invalid_request",405);
  const q = await form(req);
  if (!q) return deny("invalid_request");
  const kind = q.get("grant_type");
  if (!["authorization_code","refresh_token"].includes(kind)) return deny("unsupported_grant_type");
  if (req.headers.has("Authorization") || q.has("client_secret") || q.has("client_assertion")) return deny("invalid_client",401);
  const refreshing = kind === "refresh_token", client = q.get("client_id");
  const redirects = await registeredClient(env,client,issuer);
  const uri = q.get("redirect_uri");
  if (!redirects || !refreshing && !redirects.includes(uri)) return deny("invalid_client",401);
  const target = issuer+resourcePath, resource = q.get("resource") ?? (refreshing ? target : "");
  if (resource !== target) return deny("invalid_target");
  const old = refreshing ? q.get("refresh_token") : q.get("code");
  if (!await unseal(env,refreshing ? "refresh" : "code",old)) return deny("invalid_grant");
  const verifier = q.get("code_verifier") ?? "";
  if (!refreshing && !verifierPattern.test(verifier)) return deny("invalid_grant");
  const token = await seal(env,"access",random()), tokenHash = await hash(token), oldHash = await hash(old);
  const now = seconds();
  const table = refreshing ? "oauth_refresh" : "oauth_codes";
  const match = refreshing
    ? ["refresh_hash=? AND client_id=? AND resource=? AND expires>? AND used_at IS NULL AND grant_id IN (SELECT id FROM oauth_grants WHERE revoked=0)",[oldHash,client,resource,now]]
    : ["code_hash=? AND client_id=? AND redirect_uri=? AND challenge=? AND resource=? AND expires>?",
       [oldHash,client,uri,await hash(verifier),resource,now]];
  const grant = await env.DB.prepare("SELECT subject,scope,expires" + (refreshing ? ",grant_id" : "") + " FROM "+ table + " WHERE " + match[0])
    .bind(...match[1]).first();
  if (!grant || !isMember(env,grant.subject) || !validScopes(grant.scope.split(" "))) {
    if (refreshing && !grant) await revokeReplayedRefresh(env,client,resource,oldHash);
    return deny("invalid_grant");
  }
  const ttl = 600;
  const grantedScopes = grant.scope.split(" ");
  const wanted = q.get("scope");
  if (wanted && (!refreshing || wanted.split(" ").some(s=>!grantedScopes.includes(s)))) return deny("invalid_scope");
  const accessScope = wanted ?? grant.scope;
  if (!validScopes(accessScope.split(" "))) return deny("invalid_scope");
  const refresh = grantedScopes.includes("offline_access") ? await seal(env,"refresh",random()) : null;
  const grantId = refreshing ? grant.grant_id : random();
  const createGrant = refreshing ? [] : [
    env.DB.prepare("INSERT INTO oauth_grants(id,client_id) SELECT ?,? WHERE EXISTS (SELECT 1 FROM oauth_codes WHERE "+match[0]+")")
      .bind(grantId,client,...match[1]),
  ];
  const next = refresh ? [
    env.DB.prepare("INSERT INTO oauth_refresh(refresh_hash,client_id,resource,scope,subject,expires,grant_id) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM oauth_tokens WHERE token_hash=?)")
      .bind(await hash(refresh),client,resource,grant.scope,grant.subject,refreshing ? grant.expires : now+30*86400,grantId,tokenHash),
  ] : [];
  const stored = await env.DB.batch([
    ...createGrant,
    env.DB.prepare("INSERT INTO oauth_tokens(token_hash,resource,scope,subject,expires,grant_id) SELECT ?,resource,?,subject,?,? FROM "+table+" WHERE "+match[0]+" RETURNING scope")
      .bind(tokenHash,accessScope,now+ttl,grantId,...match[1]),
    ...next,
    refreshing
      ? env.DB.prepare("UPDATE oauth_refresh SET used_at=? WHERE refresh_hash=? AND EXISTS(SELECT 1 FROM oauth_tokens WHERE token_hash=?)").bind(now,oldHash,tokenHash)
      : env.DB.prepare("DELETE FROM oauth_codes WHERE code_hash=? AND EXISTS(SELECT 1 FROM oauth_tokens WHERE token_hash=?)").bind(oldHash,tokenHash),
  ]);
  if (stored[createGrant.length].results.length !== 1) {
    if (refreshing) await revokeReplayedRefresh(env,client,resource,oldHash);
    return deny("invalid_grant");
  }
  return json({access_token:token,token_type:"Bearer",expires_in:ttl,
    scope:accessScope,...(refresh ? {refresh_token:refresh} : {})});
}
async function revokeReplayedRefresh(env,client,resource,hashValue) {
  await env.DB.prepare(`UPDATE oauth_grants SET revoked=1 WHERE client_id=? AND id=(
    SELECT grant_id FROM oauth_refresh WHERE refresh_hash=? AND client_id=? AND resource=? AND used_at IS NOT NULL
  )`).bind(client,hashValue,client,resource).run();
}
async function revoke(req,env,issuer) {
  if (req.method !== "POST") return deny("invalid_request",405);
  const formData = await form(req);
  if (!formData?.get("token")) return deny("invalid_request");
  const client = formData.get("client_id");
  if (req.headers.has("Authorization") || formData.has("client_secret") || formData.has("client_assertion")) return deny("invalid_client",401);
  if (!await registeredClient(env,client,issuer)) return deny("invalid_client",401);
  const token = formData.get("token");
  const table = await unseal(env,"access",token) ? ["oauth_tokens","token_hash"]
    : await unseal(env,"refresh",token) ? ["oauth_refresh","refresh_hash"] : null;
  if (table) {
    await env.DB.prepare("UPDATE oauth_grants SET revoked=1 WHERE client_id=? AND id=(SELECT grant_id FROM "+table[0]+" WHERE "+table[1]+"=? AND resource=?)")
      .bind(client,await hash(token),issuer+resourcePath).run();
  }
  return new Response(null,{status:200,headers:noStore});
}
const legacyVersion = "2025-11-25";

async function mcp(req,env,ctx,config,interfaceSpec) {
  const {issuer,owner} = config;
  const origin = req.headers.get("Origin");
  if (origin && origin !== issuer && origin !== "https://chatgpt.com") return deny("origin_denied",403);
  const auth = req.headers.get("Authorization") ?? "";
  const bearer = /^Bearer /i.test(auth) ? auth.slice(7) : "";
  const metadata = 'Bearer resource_metadata="' + issuer + metadataPath + '"';
  const grant = await unseal(env,"access",bearer) ? await env.DB.prepare(
    "SELECT subject,scope FROM oauth_tokens WHERE token_hash=? AND resource=? AND expires>? AND grant_id IN (SELECT id FROM oauth_grants WHERE revoked=0)"
  ).bind(await hash(bearer),issuer+resourcePath,seconds()).first() : null;
  if (!grant || !isMember(env,grant.subject) || !validScopes(grant.scope.split(" "))) return json({error:"invalid_token"},401,
    {"WWW-Authenticate":metadata + ', scope="' + researchScope + '"' + (auth ? ', error="invalid_token"' : "")});
  if (req.method !== "POST") return new Response(null,{status:405,headers:{...noStore,Allow:"POST"}});
  const text = await readLimited(req,262144);
  if (text === null) return deny("payload_too_large",413);
  let message;
  try { message = JSON.parse(text); } catch { return deny("parse_error"); }
  if (!message || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return json({jsonrpc:"2.0",id:null,error:{code:-32600,message:"Invalid request"}},400);
  }
  const {version,release,toolSpecs,toolCall} = interfaceSpec;
  const serverInfo = {name:"research-mcp",version:release};
  const versions = [version,legacyVersion];
  const modern = message.method === "server/discover" || message.method !== "initialize" &&
    (req.headers.get("Mcp-Protocol-Version") ?? message.params?._meta?.["io.modelcontextprotocol/protocolVersion"]) === version;
  const reply = result => json({jsonrpc:"2.0",id:message.id,result:modern ? {
    resultType:"complete", ...result,
    _meta:{...result._meta,"io.modelcontextprotocol/serverInfo":serverInfo},
  } : result});
  const error = (code,messageText) => json({jsonrpc:"2.0",id:message.id??null,error:{code,message:messageText}});
  if (!Object.hasOwn(message,"id")) return new Response(null,{status:202,headers:noStore});
  if (message.method === "initialize") return reply({protocolVersion:legacyVersion,capabilities:{tools:{}},serverInfo});
  if (message.method === "server/discover") return reply({
    supportedVersions:versions,capabilities:{tools:{}},ttlMs:0,cacheScope:"private",
  });
  if (message.method === "tools/list") {
    const tools = toolSpecs.map(t=>({
      ...t, _meta:{securitySchemes:[{type:"oauth2",scopes:[researchScope]}]},
    }));
    return reply({tools,...(modern&&{ttlMs:0,cacheScope:"private"})});
  }
  if (message.method === "ping") return reply({});
  if (message.method !== "tools/call") return error(-32601,"Method not found");
  const trace = req.headers.get("traceparent")?.match(/^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i)?.[1] ?? null;
  return reply(await toolCall(env,owner,message.params,ctx,{id:message.id,trace,bytes:enc.encode(text).length}));
}

const oauthMethods = {
  "/oauth/authorize":authorize,"/oauth/token":exchange,"/oauth/register":register,"/oauth/revoke":revoke,
};
export async function researchOAuth(req,env,ctx,interfaceSpec) {
  const url = new URL(req.url);
  const config = sharedConfig(req,env);
  if (!config) return null;
  const {issuer} = config;
  const path = url.pathname;
  try {
    if (path === resourcePath) return await mcp(req,env,ctx,config,interfaceSpec);
    if (Object.hasOwn(oauthMethods,path)) return await oauthMethods[path](req,env,issuer);
    if (path === metadataPath && req.method === "GET") {
      return json({resource:issuer+resourcePath,authorization_servers:[issuer],
        bearer_methods_supported:["header"],scopes_supported:scopes});
    }
    if (path === "/.well-known/oauth-authorization-server" && req.method === "GET") {
      return json({issuer,authorization_endpoint:issuer+"/oauth/authorize",token_endpoint:issuer+"/oauth/token",
        registration_endpoint:issuer+"/oauth/register",revocation_endpoint:issuer+"/oauth/revoke",
        revocation_endpoint_auth_methods_supported:["none"],token_endpoint_auth_methods_supported:["none"],
        response_types_supported:["code"],grant_types_supported:["authorization_code","refresh_token"],
        code_challenge_methods_supported:["S256"],authorization_response_iss_parameter_supported:true,scopes_supported:scopes});
    }
    return null;
  } catch {
    return deny("server_error",500);
  }
}

function sharedConfig(req,env) {
  const url = new URL(req.url);
  const issuer = env.RESEARCH_OAUTH_ISSUER, owner = env.RESEARCH_OWNER_ID;
  if (!issuer || url.origin !== issuer || url.protocol !== "https:" ||
      !owner || !keyPattern.test(env.RESEARCH_OAUTH_MAC_KEY ?? "")) return null;
  return {issuer,owner};
}

export async function nativeResearchOwner(req,env) {
  if (!env.RESEARCH_OAUTH_ISSUER) return req.headers.get("oai-authenticated-user-id");
  const config = sharedConfig(req,env);
  if (!config || !await siteSubject(env,req)) return null;
  return config.owner;
}
