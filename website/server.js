const http = require("node:http");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const root = __dirname;
const heroKey = "website/KIngsnowy dc porfil.png";
const fallbackHeroKey = "website/hero";
const s3Ready = Boolean(process.env.REC_STUDIO_WEB_ENDPOINT && process.env.REC_STUDIO_WEB_BUCKET && process.env.REC_STUDIO_WEB_ACCESS_KEY_ID && process.env.REC_STUDIO_WEB_SECRET_ACCESS_KEY);
const s3 = s3Ready ? new S3Client({region:process.env.REC_STUDIO_WEB_REGION || "ams",endpoint:process.env.REC_STUDIO_WEB_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:process.env.REC_STUDIO_WEB_ACCESS_KEY_ID,secretAccessKey:process.env.REC_STUDIO_WEB_SECRET_ACCESS_KEY}}) : null;
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp"};
const staticFiles=new Set(["index.html","styles.css","uninstall.html","studio.svg","download.html"]);
let latestReleaseCache={value:null,expiresAt:0};
const heroVariantCache = new Map();
async function getHeroWebp(key,width){
  const cacheKey=key+":"+width;
  if(heroVariantCache.has(cacheKey))return heroVariantCache.get(cacheKey);
  const pending=(async()=>{
    const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key}));
    const source=Buffer.from(await obj.Body.transformToByteArray());
    return sharp(source).rotate().resize({width,withoutEnlargement:true}).webp({quality:80,effort:2}).toBuffer();
  })();
  heroVariantCache.set(cacheKey,pending);
  try{
    const output=await pending;
    heroVariantCache.set(cacheKey,output);
    while(heroVariantCache.size>6)heroVariantCache.delete(heroVariantCache.keys().next().value);
    return output;
  }catch(error){heroVariantCache.delete(cacheKey);throw error;}
}
async function getLatestRelease(){if(latestReleaseCache.value&&latestReleaseCache.expiresAt>Date.now())return latestReleaseCache.value;const response=await fetch("https://api.github.com/repos/kingsnowy14-cloud/recording/releases/latest",{headers:{"accept":"application/vnd.github+json","user-agent":"KingSnowy-Recording-Website"}});if(!response.ok)throw new Error("GitHub release lookup returned "+response.status);const release=await response.json();latestReleaseCache={value:release,expiresAt:Date.now()+60000};return release;}
const securityHeaders={"x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin","x-frame-options":"DENY","permissions-policy":"camera=(), microphone=(), geolocation=()"};
if(s3Ready){
  (async()=>{
    try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:heroKey}));}
    catch{
      try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:fallbackHeroKey}));}
      catch{await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:fallbackHeroKey,Body:fs.readFileSync(path.join(root,"studio.svg")),ContentType:"image/svg+xml"}));}
    }
  })().catch(e=>console.error("Default website image:",e.message));
}
const send=(res,status,headers,body)=>{res.writeHead(status,{...securityHeaders,...headers});res.end(body);};

const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || "";
const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || "";
const DISCORD_REDIRECT_URI = process.env.DISCORD_REDIRECT_URI || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const AUTH_READY = Boolean(DISCORD_CLIENT_ID && DISCORD_CLIENT_SECRET && DISCORD_REDIRECT_URI && SESSION_SECRET);
const SESSION_COOKIE = "__Host-ksr_session";
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
function b64url(value) { return Buffer.from(value).toString("base64url"); }
function signValue(value) {
  const body = b64url(JSON.stringify(value));
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return body + "." + sig;
}
function verifyValue(token) {
  if (!SESSION_SECRET || !token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest();
  let actual;
  try { actual = Buffer.from(signature, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return value.exp > Math.floor(Date.now() / 1000) ? value : null;
  } catch { return null; }
}
function cookieValue(req, name) {
  const part = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
}
function setAuthCookie(res, name, value, maxAge) {
  res.setHeader("Set-Cookie", name + "=" + encodeURIComponent(value) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge);
}
function clearAuthCookie(res, name) {
  res.setHeader("Set-Cookie", name + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
}
function loginPage() {
  return '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Discord-Anmeldung</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#10131c;color:#f5f6fa;font:16px system-ui}.panel{max-width:420px;margin:24px;padding:36px;border:1px solid #34394b;border-radius:20px;background:#1a1f2d;text-align:center}a{display:inline-block;margin-top:18px;padding:13px 22px;border-radius:10px;background:#5865f2;color:white;text-decoration:none;font-weight:700}</style><main class="panel"><h1>Mit Discord anmelden</h1><p>Bitte verbinde deinen Discord-Account, um diese Website zu sehen.</p><a href="/auth/discord">Mit Discord fortfahren</a></main></html>';
}
async function discordCallback(req, res, code, state) {
  const expectedState = verifyValue(cookieValue(req, "discord_oauth_state"));
  clearAuthCookie(res, "discord_oauth_state");
  if (!expectedState || expectedState.state !== state) return res.status(400).send("Ungültige Anmeldung. Bitte erneut versuchen.");
  try {
    const tokenResponse = await fetch("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: DISCORD_CLIENT_ID, client_secret: DISCORD_CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: DISCORD_REDIRECT_URI })
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error("Discord token exchange failed");
    const userResponse = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: "Bearer " + tokenData.access_token } });
    const user = await userResponse.json();
    if (!userResponse.ok || !user.id) throw new Error("Discord user lookup failed");
    const session = { id: user.id, username: user.global_name || user.username, avatar: user.avatar || null, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE };
    setAuthCookie(res, SESSION_COOKIE, signValue(session), SESSION_MAX_AGE);
    res.redirect("/");
  } catch (error) {
    console.error("Discord OAuth callback:", error.message);
    res.status(502).send("Discord-Anmeldung fehlgeschlagen. Bitte versuche es erneut.");
  }
}


const server=http.createServer(async(req,res)=>{
  try{
    if(req.method!=="GET"&&req.method!=="HEAD") return send(res,405,{"content-type":"text/plain; charset=utf-8","allow":"GET, HEAD","cache-control":"no-store"},"Method not allowed");
    const url=new URL(req.url,"http://localhost");
    const localeMatch=url.pathname.match(/^\/(en|de)(?=\/|$)/);
    const locale=localeMatch?localeMatch[1]:"en";
    const routePath=localeMatch?(url.pathname.slice(localeMatch[0].length)||"/"):url.pathname;
    if(url.pathname==="/health") return send(res,200,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"ok");
    if(url.pathname==="/login") {
      if(!AUTH_READY) return send(res,503,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Discord login is not configured yet.");
      return send(res,200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"},loginPage());
    }
    if(url.pathname==="/auth/discord") {
      if(!AUTH_READY) return send(res,503,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Discord login is not configured yet.");
      const state=crypto.randomBytes(24).toString("hex");
      const stateCookie=signValue({state,exp:Math.floor(Date.now()/1000)+600});
      const target=new URL("https://discord.com/oauth2/authorize");
      target.search=new URLSearchParams({client_id:DISCORD_CLIENT_ID,response_type:"code",redirect_uri:DISCORD_REDIRECT_URI,scope:"identify guilds",state}).toString();
      return send(res,302,{"location":target.toString(),"set-cookie":"discord_oauth_state="+encodeURIComponent(stateCookie)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600","cache-control":"no-store"},"");
    }
    if(url.pathname==="/auth/discord/callback") {
      if(!AUTH_READY) return send(res,503,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Discord login is not configured yet.");
      const stateCookie=(req.headers.cookie||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("discord_oauth_state="));
      const stateToken=stateCookie?decodeURIComponent(stateCookie.slice("discord_oauth_state=".length)):"";
      const expected=verifyValue(stateToken);
      const clearState="discord_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
      if(!expected||expected.state!==url.searchParams.get("state")||!url.searchParams.get("code")) return send(res,400,{"content-type":"text/plain; charset=utf-8","set-cookie":clearState,"cache-control":"no-store"},"Invalid Discord login. Please try again.");
      try {
        const tokenResponse=await fetch("https://discord.com/api/v10/oauth2/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:DISCORD_CLIENT_ID,client_secret:DISCORD_CLIENT_SECRET,grant_type:"authorization_code",code:url.searchParams.get("code"),redirect_uri:DISCORD_REDIRECT_URI})});
        const tokenData=await tokenResponse.json();
        if(!tokenResponse.ok||!tokenData.access_token) throw new Error("Token exchange failed");
        const userResponse=await fetch("https://discord.com/api/v10/users/@me",{headers:{authorization:"Bearer "+tokenData.access_token}});
        const user=await userResponse.json();
        if(!userResponse.ok||!user.id) throw new Error("User lookup failed");
        const [guildsResponse,inviteResponse]=await Promise.all([
          fetch("https://discord.com/api/v10/users/@me/guilds",{headers:{authorization:"Bearer "+tokenData.access_token}}),
          fetch("https://discord.com/api/v10/invites/fHVxUbWX94")
        ]);
        const guilds=await guildsResponse.json();
        const invite=await inviteResponse.json();
        if(!guildsResponse.ok||!Array.isArray(guilds)||!inviteResponse.ok||!invite.guild?.id) throw new Error("Discord server membership check failed");
        if(!guilds.some(guild=>guild.id===invite.guild.id)) {
          const denied='<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Discord server required</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#10131c;color:#f5f6fa;font:16px system-ui}.panel{max-width:440px;margin:24px;padding:36px;border:1px solid #34394b;border-radius:20px;background:#1a1f2d;text-align:center}a{display:inline-block;margin:10px;padding:13px 22px;border-radius:10px;background:#5865f2;color:white;text-decoration:none;font-weight:700}</style><main class="panel"><h1>Discord server membership required</h1><p>You must join the Discord server where KingSnowy Bot is installed before you can access this website.</p><a href="https://discord.gg/fHVxUbWX94">Join the Discord server</a><p><a href="/auth/discord">Check again</a></p></main></html>';
          return send(res,403,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"},denied);
        }
        const session=signValue({id:user.id,username:user.global_name||user.username,avatar:user.avatar||null,exp:Math.floor(Date.now()/1000)+SESSION_MAX_AGE});
        return send(res,302,{"location":"/","set-cookie":[clearState,SESSION_COOKIE+"="+encodeURIComponent(session)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+SESSION_MAX_AGE],"cache-control":"no-store"},"");
      } catch(error) {
        console.error("Discord OAuth callback:",error.message);
        return send(res,502,{"content-type":"text/plain; charset=utf-8","set-cookie":clearState,"cache-control":"no-store"},"Discord login failed. Please try again.");
      }
    }
    if(url.pathname==="/auth/logout") return send(res,302,{"location":"/login","set-cookie":SESSION_COOKIE+"=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0","cache-control":"no-store"},"");
    if(AUTH_READY) {
      const sessionCookie=(req.headers.cookie||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(SESSION_COOKIE+"="));
      const sessionToken=sessionCookie?decodeURIComponent(sessionCookie.slice(SESSION_COOKIE.length+1)):"";
      if(!verifyValue(sessionToken)) return send(res,302,{"location":"/login","cache-control":"no-store"},"");
    }
    if(routePath==="/tutorial") return res.writeHead(302,{...securityHeaders,location:"/", "cache-control":"no-store"}).end();
    if(routePath==="/uninstall"){
      const file=path.join(root,"uninstall.html");
      return fs.readFile(file,(err,data)=>{if(err)return send(res,404,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Not found");send(res,200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"},req.method==="HEAD"?undefined:data);});
    }
    if(routePath==="/latest-version"){
      try{
        const release=await getLatestRelease();
        const assets=release.assets||[];
        const windows=assets.find(asset=>/^KSR-Setup-.*\.exe$/i.test(asset.name));
        const mac=assets.find(asset=>/^KSR-macOS-.*\.dmg$/i.test(asset.name));
        return send(res,200,{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=60, stale-while-revalidate=300"},JSON.stringify({version:release.tag_name||release.name||null,name:release.name||null,publishedAt:release.published_at||null,releaseUrl:release.html_url||null,windowsAvailable:Boolean(windows),windowsUrl:windows?.browser_download_url||null,macAvailable:Boolean(mac),macUrl:mac?.browser_download_url||null}));
      }catch(e){
        console.error("Latest version lookup:",e.message);
        return send(res,503,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"},JSON.stringify({error:"Version gerade nicht verfügbar"}));
      }
    }
    if(routePath==="/download"){
      const file=path.join(root,"download.html");
      return fs.readFile(file,(err,data)=>{if(err)return send(res,404,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Download page not found");send(res,200,{"content-type":"text/html; charset=utf-8","cache-control":"no-cache"},req.method==="HEAD"?undefined:data);});
    }
    if(routePath==="/download/windows"||routePath==="/download/macos"){
      try{
        const release=await getLatestRelease();
        const assets=release.assets||[];
        const isMac=routePath==="/download/macos";
        const asset=isMac?assets.find(item=>/^KSR-macOS-.*\.dmg$/i.test(item.name)):assets.find(item=>/^KSR-Setup-.*\.exe$/i.test(item.name));
        if(!asset) return send(res,404,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},isMac?"Die macOS-Version ist noch nicht veröffentlicht. Bitte schau später wieder vorbei.":"Der Windows-Installer ist in der aktuellen Veröffentlichung noch nicht verfügbar.");
        return send(res,302,{"location":asset.browser_download_url,"cache-control":"no-store"},"");
      }catch(e){
        console.error("Download redirect:",e.message);
        return send(res,503,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Der aktuelle Download ist gerade nicht erreichbar. Bitte versuche es gleich erneut.");
      }
    }
    if(routePath==="/media/hero"){
      if(!s3) return send(res,404,{"content-type":"text/plain; charset=utf-8"},"Image not configured");
      const wantsWebp=url.searchParams.get("format")==="webp";
      const width=Math.max(320,Math.min(1920,Number.parseInt(url.searchParams.get("w")||"1400",10)||1400));
      for(const key of [heroKey,fallbackHeroKey]){
        try{
          if(wantsWebp){
            const output=await getHeroWebp(key,width);
            const etag='"'+crypto.createHash("sha1").update(output).digest("hex")+'"';
            const headers={"content-type":"image/webp","cache-control":"public, max-age=31536000, s-maxage=31536000, immutable","content-length":output.length,"etag":etag};
            if(req.headers["if-none-match"]===etag)return send(res,304,headers,"");
            return send(res,200,headers,req.method==="HEAD"?"":output);
          }
          const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key}));
          const ext=path.extname(key).toLowerCase();
          const contentType=obj.ContentType||({".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".svg":"image/svg+xml"}[ext]||"application/octet-stream");
          const cacheControl="public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800";
          if(req.method==="HEAD"){res.writeHead(200,{...securityHeaders,"content-type":contentType,"cache-control":cacheControl});obj.Body.destroy();return res.end();}
          res.writeHead(200,{...securityHeaders,"content-type":contentType,"cache-control":cacheControl});
          obj.Body.on("error",e=>{console.error("Hero image stream:",e.message);res.destroy(e);});
          return obj.Body.pipe(res);
        }catch(e){if(key===fallbackHeroKey)console.error("Hero image unavailable:",e.message);}
      }
      return send(res,404,{"content-type":"text/plain; charset=utf-8"},"Hero image not uploaded");
    }
    let rel;
    try{rel=routePath==="/"?"index.html":decodeURIComponent(routePath.slice(1));}
    catch{return send(res,400,{"content-type":"text/plain; charset=utf-8"},"Bad request");}
    if(!staticFiles.has(rel)) return send(res,404,{"content-type":"text/plain; charset=utf-8"},"Not found");
    const file=path.join(root,rel);
    fs.readFile(file,(err,data)=>{
      if(err)return send(res,404,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Not found");
      const stat=fs.statSync(file);
      const versioned=rel==="styles.css"&&url.searchParams.has("v");
      const cacheControl=rel.endsWith(".html")?"no-cache":versioned?"public, max-age=31536000, immutable":"public, max-age=3600, stale-while-revalidate=86400";
      const ext=path.extname(file).toLowerCase();
      const compressible=[".html",".css",".js",".svg"].includes(ext);
      const useGzip=compressible&&(req.headers["accept-encoding"]||"").includes("gzip");
      const body=useGzip?zlib.gzipSync(data,{level:6}):data;
      const etag=String.fromCharCode(34)+crypto.createHash("sha1").update(body).digest("hex")+String.fromCharCode(34);
      const lastModified=stat.mtime.toUTCString();
      const headers={"content-type":types[ext]||"application/octet-stream","cache-control":cacheControl,"etag":etag,"last-modified":lastModified,"vary":"Accept-Encoding"};
      if(useGzip)headers["content-encoding"]="gzip";
      if(req.headers["if-none-match"]===etag||(!req.headers["if-none-match"]&&req.headers["if-modified-since"]&&new Date(req.headers["if-modified-since"])>=stat.mtime)){res.writeHead(304,{...securityHeaders,...headers});return res.end();}
      headers["content-length"]=body.length;
      send(res,200,headers,req.method==="HEAD"?undefined:body);
    });
  }catch(e){
    console.error("Website request failed:",e.stack||e.message);
    if(!res.headersSent) send(res,500,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Interner Fehler. Bitte versuche es erneut.");
    else res.destroy(e);
  }
});
server.listen(process.env.PORT||3000,"0.0.0.0",()=>{if(s3Ready)getHeroWebp(heroKey,960).catch(()=>getHeroWebp(fallbackHeroKey,960)).catch(error=>console.error("Hero image warmup:",error.message));});
