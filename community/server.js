"use strict";
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || "/data";
const DATA_FILE = path.join(DATA_DIR, "community.json");
const BOT_API = process.env.BOT_API_URL || "https://kingsnowy-bot.up.railway.app";
const COMMUNITY_SECRET = process.env.COMMUNITY_AUTH_SECRET || "";
const COMMUNITY_REDIRECT_URI = process.env.COMMUNITY_REDIRECT_URI || "";
const SESSION_SECRET = process.env.SESSION_SECRET || COMMUNITY_SECRET;
const COOKIE = "__Host-ksc_session";
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const ADMIN_DISCORD_ID = "1493110334280564807";
const MAX_TITLE = 90;
const MAX_DESCRIPTION = 1200;
const MAX_COMMENT = 500;
const allowedTypes = new Set(["video/mp4", "video/webm", "video/quicktime", "image/jpeg", "image/png", "image/webp", "image/gif"]);
const bucketReady = Boolean(process.env.COMMUNITY_S3_ENDPOINT && process.env.COMMUNITY_S3_BUCKET && process.env.COMMUNITY_S3_ACCESS_KEY_ID && process.env.COMMUNITY_S3_SECRET_ACCESS_KEY);
const s3 = bucketReady ? new S3Client({
  region: process.env.COMMUNITY_S3_REGION || "auto",
  endpoint: process.env.COMMUNITY_S3_ENDPOINT,
  forcePathStyle: false,
  credentials: { accessKeyId: process.env.COMMUNITY_S3_ACCESS_KEY_ID, secretAccessKey: process.env.COMMUNITY_S3_SECRET_ACCESS_KEY }
}) : null;
let writeQueue = Promise.resolve();
const rate = new Map();

function b64(value) { return Buffer.from(value).toString("base64url"); }
function sign(value, secret = SESSION_SECRET) {
  const body = b64(JSON.stringify(value));
  const signature = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + signature;
}
function verify(token, secret = SESSION_SECRET) {
  if (!secret || !token) return null;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", secret).update(body).digest();
  let actual;
  try { actual = Buffer.from(sig, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return data.exp > Math.floor(Date.now() / 1000) ? data : null;
  } catch { return null; }
}
function cookie(req, name) {
  const item = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}
function setCookie(res, token) {
  res.setHeader("Set-Cookie", COOKIE + "=" + encodeURIComponent(token) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000");
}
function clearCookie(res) {
  res.setHeader("Set-Cookie", COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
}
function currentUser(req) {
  const authorization=String(req.headers.authorization||"");
  const bearer=authorization.match(/^Bearer\\s+(.+)$/i);
  return (bearer?verify(bearer[1],COMMUNITY_SECRET):null)||verify(cookie(req,COOKIE));
}
function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": type, "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    ...extra
  });
  res.end(payload);
}
function safeText(value, max) { return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max); }
async function readJson(req, limit = 32 * 1024) {
  let data = "";
  for await (const chunk of req) {
    data += chunk;
    if (Buffer.byteLength(data) > limit) throw Object.assign(new Error("Request too large"), { status: 413 });
  }
  try { return JSON.parse(data || "{}"); } catch { throw Object.assign(new Error("Invalid JSON"), { status: 400 }); }
}
async function loadData() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const parsed = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
    return { users: parsed.users || {}, videos: parsed.videos || [], comments: parsed.comments || [], reports: parsed.reports || [] };
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Community data read:", error.message);
    return { users: {}, videos: [], comments: [], reports: [] };
  }
}
async function mutate(fn) {
  const operation = writeQueue.then(async () => {
    const data = await loadData();
    const result = await fn(data);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const temp = DATA_FILE + ".tmp";
    await fs.writeFile(temp, JSON.stringify(data), { mode: 0o600 });
    await fs.rename(temp, DATA_FILE);
    return result;
  });
  writeQueue = operation.then(() => undefined, () => undefined);
  return operation;
}
function rateLimit(key, max = 30, windowMs = 60000) {
  const now = Date.now();
  const item = rate.get(key);
  if (!item || now - item.start > windowMs) { rate.set(key, { start: now, count: 1 }); return true; }
  item.count++;
  return item.count <= max;
}
function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) { send(res, 401, { error: "Bitte zuerst mit Discord anmelden." }); return null; }
  return user;
}
async function notifyAdminAppeal(appeal) {
  try {
    const response=await fetch(BOT_API+"/api/community/appeal",{method:"POST",headers:{"content-type":"application/json","x-community-secret":COMMUNITY_SECRET},body:JSON.stringify(appeal)});
    if(!response.ok)console.error("Admin appeal notification failed:",response.status,await response.text().catch(()=> ""));
  } catch(error) { console.error("Admin appeal notification failed:",error.message); }
}
async function notifyAdminReport(report) {
  if(!COMMUNITY_SECRET)return;
  try {
    const response=await fetch(BOT_API+"/api/community/report",{method:"POST",headers:{"content-type":"application/json","x-community-secret":COMMUNITY_SECRET},body:JSON.stringify(report)});
    if(!response.ok)console.error("Admin report notification failed:",response.status,await response.text().catch(()=> ""));
  } catch(error) { console.error("Admin report notification failed:",error.message); }
}
function validOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (origin === "null" && currentUser(req)) return true;
  try { return new URL(origin).host === new URL(COMMUNITY_REDIRECT_URI).host; } catch { return false; }
}
function userView(user) {
  return { id:user.id, username:user.handle || user.username || "discord-user", displayName:user.displayName || user.handle || user.username || "Discord user",
    avatar:user.avatarKey ? "/api/profile/"+user.id+"/avatar" : (user.avatar ? "https://cdn.discordapp.com/avatars/"+user.id+"/"+user.avatar+".png?size=128" : null), preferences:user.preferences||{uiLanguage:"de",contentLanguages:["de","en"],interests:[],personalized:true}, isAdmin:user.id===ADMIN_DISCORD_ID };
}
async function communityStart(res) {
  if (!COMMUNITY_SECRET || !COMMUNITY_REDIRECT_URI) return send(res, 503, { error: "Discord-Anmeldung ist noch nicht konfiguriert." });
  const response = await fetch(BOT_API + "/api/community/auth/start");
  const data = await response.json();
  if (!response.ok || !data.authorizeUrl) return send(res, 502, { error: data.error || "Discord-Anmeldung konnte nicht gestartet werden." });
  const state = new URL(data.authorizeUrl).searchParams.get("state");
  if (!state) return send(res, 502, { error: "Discord-Anmeldung konnte nicht sicher gestartet werden." });
  const stateCookie = sign({ state, exp: Math.floor(Date.now() / 1000) + 600 });
  res.writeHead(302, {
    location: data.authorizeUrl,
    "set-cookie": "__Host-ksc_oauth_state=" + encodeURIComponent(stateCookie) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600",
    "cache-control": "no-store"
  });
  res.end();
}
async function publishDueVideos() {
  const now=Date.now();
  await mutate(data=>{for(const video of data.videos){if(video.status==="scheduled"&&Number(video.scheduledAt)<=now){video.status="ready";video.publishedAt=now;}}});
}
async function handleApi(req, res, url) {
  const sessionUser=currentUser(req);
  if(url.pathname==="/api/appeal/me"&&req.method==="GET"){
    if(!sessionUser)return send(res,401,{error:"Bitte melde dich zuerst über Discord an."});
    const data=await loadData(),ban=data.bannedUsers?.[sessionUser.id];
    if(!ban)return send(res,404,{error:"Für dieses Konto liegt keine Sperre vor."});
    return send(res,200,{banned:true,user:{id:sessionUser.id,username:sessionUser.username||data.users[sessionUser.id]?.username||"",displayName:data.users[sessionUser.id]?.displayName||sessionUser.username||""},reason:ban.reason||"Kein Grund hinterlegt.",bannedAt:ban.bannedAt||null});
  }
  if(url.pathname==="/api/appeal"&&req.method==="POST"){
    if(!sessionUser)return send(res,401,{error:"Discord-Anmeldung erforderlich."});
    const data=await loadData(),ban=data.bannedUsers?.[sessionUser.id];
    if(!ban)return send(res,403,{error:"Nur gesperrte Konten können Einspruch einreichen."});
    if(!rateLimit("appeal:"+sessionUser.id,3,86400000))return send(res,429,{error:"Du hast bereits zu viele Einsprüche eingereicht. Bitte warte 24 Stunden."});
    const body=await readJson(req),discordId=safeText(body.discordId,20),discordName=safeText(body.discordName,80),whyBanned=safeText(body.whyBanned,1200),whyUnban=safeText(body.whyUnban,1200);
    if(discordId!==sessionUser.id||!/^\d{17,20}$/.test(discordId)||!discordName||whyBanned.length<20||whyUnban.length<20)return send(res,400,{error:"Bitte Discord-ID, Namen und beide Begründungen vollständig ausfüllen (je mindestens 20 Zeichen)."});
    const appeal={id:crypto.randomUUID(),discordId,discordName,banReason:ban.reason||"Nicht hinterlegt",whyBanned,whyUnban,createdAt:Date.now()};
    await mutate(db=>{db.appeals||=[];db.appeals.push(appeal);});
    await notifyAdminAppeal(appeal);
    return send(res,201,{ok:true,message:"Dein Einspruch wurde an den Admin gesendet."});
  }
  if(sessionUser){const state=await loadData();if(state.bannedUsers?.[sessionUser.id])return send(res,403,{error:"Dein Discord-Konto wurde für KSR Videos gesperrt."});}
  if(req.method==="POST"&&url.pathname==="/api/internal/moderation"){
    if(req.headers["x-community-secret"]!==COMMUNITY_SECRET||!COMMUNITY_SECRET)return send(res,403,{error:"Forbidden"});
    const body=await readJson(req),action=body.action,id=String(body.userId||"");
    if(action==="list"){const data=await loadData();return send(res,200,{banned:Object.entries(data.bannedUsers||{}).map(([userId,info])=>({userId,...info}))});}
    if(!/^\d{17,20}$/.test(id))return send(res,400,{error:"Ungültige Discord-ID."});
    if(action==="ban"){const reason=safeText(body.reason,300)||"Admin-Sperre";await mutate(data=>{data.bannedUsers||={};data.bannedUsers[id]={reason,bannedAt:Date.now(),bannedBy:ADMIN_DISCORD_ID};});return send(res,200,{ok:true,userId:id});}
    if(action==="unban"){await mutate(data=>{if(data.bannedUsers)delete data.bannedUsers[id];});return send(res,200,{ok:true,userId:id});}
    return send(res,400,{error:"Unbekannte Aktion."});
  }
  if (req.method === "GET" && url.pathname === "/api/me") {
    const user = currentUser(req);
    const stored = user ? (await loadData()).users[user.id] : null;
    return send(res, 200, { authenticated: Boolean(user), user: user ? userView({ ...user, ...(stored||{}) }) : null, uploadLimitBytes: MAX_VIDEO_BYTES });
  }
  if (req.method === "GET" && url.pathname === "/api/feed") {
    await publishDueVideos();
    const data = await loadData();
    const sort = url.searchParams.get("sort") === "popular" ? "popular" : (url.searchParams.get("sort")==="recent"?"recent":"for-you");
    const query=safeText(url.searchParams.get("q"),100).toLocaleLowerCase("de");
    const viewer = currentUser(req);
    const prefs=viewer?(data.users[viewer.id]?.preferences||{}):{};
    const langs=Array.isArray(prefs.contentLanguages)?prefs.contentLanguages:[];
    const interests=Array.isArray(prefs.interests)?prefs.interests:[];
    const videos = data.videos.filter(v => { const u=data.users[v.userId]||{}; const text=(v.title+" "+v.description+" "+(u.displayName||"")+" "+(u.handle||"")+" "+(u.username||"")).toLocaleLowerCase("de"); return v.status === "ready" && !data.bannedUsers?.[v.userId] && (!query || text.includes(query)) && (!langs.length || langs.includes(v.language||"other")); });
    const score=v=>{const ageHours=Math.max(0,(Date.now()-v.createdAt)/3600000);const freshness=Math.exp(-ageHours/72);const likes=v.likes?.length||0;const engagement=Math.log1p(likes)*0.35;const interest=interests.includes(v.category)?1.8:0;return freshness+engagement+interest;};
    videos.sort(sort==="popular"?(a,b)=>(b.likes?.length||0)-(a.likes?.length||0)||b.createdAt-a.createdAt:sort==="recent"||prefs.personalized===false?(a,b)=>b.createdAt-a.createdAt:(a,b)=>score(b)-score(a)||b.createdAt-a.createdAt);
    return send(res, 200, { videos: videos.slice(0, 100).map(v => ({
      id:v.id,title:v.title,description:v.description,mediaType:v.mediaType||"video",createdAt:v.createdAt,language:v.language||"other",category:v.category||"other",
      likes:v.likes?.length||0,liked:Boolean(viewer&&v.likes?.includes(viewer.id)),
      comments:data.comments.filter(c=>c.videoId===v.id).length,
      user:userView(data.users[v.userId]||{id:v.userId,username:"Discord user"}),
      streamUrl:"/api/videos/"+v.id+"/stream"
    })) });
  }
  if (req.method === "GET" && url.pathname.startsWith("/api/videos/") && url.pathname.endsWith("/stream")) {
    const id = url.pathname.split("/")[3];
    const data = await loadData();
    const video = data.videos.find(v => v.id === id && v.status === "ready");
    if (!video) return send(res, 404, { error:"Video nicht gefunden." });
    const range=req.headers.range;
    const object=await s3.send(new GetObjectCommand({Bucket:process.env.COMMUNITY_S3_BUCKET,Key:video.key,...(range?{Range:range}:{})}));
    const headers={"content-type":video.mimeType||object.ContentType||"application/octet-stream","accept-ranges":"bytes","cache-control":"private, no-store","x-content-type-options":"nosniff"};
    if(object.ContentLength!==undefined)headers["content-length"]=String(object.ContentLength);
    if(object.ContentRange)headers["content-range"]=object.ContentRange;
    res.writeHead(object.ContentRange?206:200,headers);object.Body.pipe(res);return;
  }
  if (req.method === "GET" && url.pathname.startsWith("/api/videos/") && url.pathname.endsWith("/comments")) {
    const id=url.pathname.split("/")[3], data=await loadData();
    const comments=data.comments.filter(c=>c.videoId===id).sort((a,b)=>a.createdAt-b.createdAt).slice(-100);
    return send(res,200,{comments:comments.map(c=>({id:c.id,text:c.text,createdAt:c.createdAt,user:userView(data.users[c.userId]||{id:c.userId})}))});
  }
  if (req.method === "GET" && url.pathname.match(/^\/api\/profile\/[0-9]+\/avatar$/)) {
    const id=url.pathname.split("/")[3],data=await loadData(),profile=data.users[id];
    if(!profile?.avatarKey)return send(res,404,{error:"Profilbild nicht gefunden."});
    const signed=await getSignedUrl(s3,new GetObjectCommand({Bucket:process.env.COMMUNITY_S3_BUCKET,Key:profile.avatarKey}),{expiresIn:900});
    res.writeHead(302,{location:signed,"cache-control":"private, no-store"});return res.end();
  }
  if (req.method === "GET" && (url.pathname === "/api/profile/me" || url.pathname.startsWith("/api/profile/"))) {
    await publishDueVideos();
    const own=url.pathname==="/api/profile/me";
    const viewer=own?requireUser(req,res):null;if(own&&!viewer)return;
    const id=own?viewer.id:url.pathname.split("/")[3],data=await loadData(),profile=data.users[id];
    if(!profile)return send(res,404,{error:"Profil nicht gefunden."});
    const posts=data.videos.filter(v=>v.userId===id&&(own||v.status==="ready")&&(own||!data.bannedUsers?.[id])).sort((a,b)=>b.createdAt-a.createdAt);
    return send(res,200,{user:{...userView(profile),isBanned:Boolean(viewer?.id===ADMIN_DISCORD_ID&&data.bannedUsers?.[id])},videos:posts.map(v=>({id:v.id,title:v.title,description:v.description,createdAt:v.createdAt,scheduledAt:v.scheduledAt||null,status:v.status,likes:v.likes?.length||0,mediaType:v.mediaType||"video",userId:v.userId,streamUrl:v.status==="ready"?"/api/videos/"+v.id+"/stream":null}))});
  }
  if (req.method === "POST" && url.pathname.match(/^\/api\/admin\/users\/[0-9]{17,20}\/ban$/)) {
    const admin=requireUser(req,res);if(!admin)return;
    if(admin.id!==ADMIN_DISCORD_ID)return send(res,403,{error:"Keine Berechtigung."});
    const id=url.pathname.split("/")[4],body=await readJson(req),action=body.action;
    if(id===ADMIN_DISCORD_ID)return send(res,400,{error:"Der Admin-Account kann nicht gesperrt werden."});
    if(action==="ban"){const reason=safeText(body.reason,300)||"Durch Admin gesperrt";await mutate(data=>{data.bannedUsers||={};data.bannedUsers[id]={reason,bannedAt:Date.now(),bannedBy:admin.id};});return send(res,200,{ok:true,banned:true});}
    if(action==="unban"){await mutate(data=>{if(data.bannedUsers)delete data.bannedUsers[id];});return send(res,200,{ok:true,banned:false});}
    return send(res,400,{error:"Unbekannte Aktion."});
  }
  if (req.method === "GET" && url.pathname === "/api/admin/users/bans") {
    const user=requireUser(req,res);if(!user)return;
    if(user.id!==ADMIN_DISCORD_ID)return send(res,403,{error:"Keine Berechtigung."});
    const data=await loadData();
    const banned=Object.entries(data.bannedUsers||{}).map(([userId,info])=>({
      userId,reason:info.reason||"Kein Grund hinterlegt",bannedAt:info.bannedAt||null,
      user:data.users[userId]?userView(data.users[userId]):{id:userId,username:"Unbekannter Discord-Nutzer",displayName:"Unbekannter Discord-Nutzer",avatar:null}
    })).sort((a,b)=>(b.bannedAt||0)-(a.bannedAt||0));
    return send(res,200,{banned});
  }
  if (req.method === "GET" && url.pathname === "/api/admin/reports") {
    const user=requireUser(req,res);if(!user)return;
    if(user.id!==ADMIN_DISCORD_ID)return send(res,403,{error:"Keine Berechtigung."});
    const data=await loadData();
    const reports=data.reports.filter(r=>r.status!=="resolved").slice().sort((a,b)=>b.createdAt-a.createdAt).map(r=>{
      const video=data.videos.find(v=>v.id===r.videoId);
      return {...r,reporter:userView(data.users[r.userId]||{id:r.userId}),video:video?{id:video.id,title:video.title,description:video.description,mediaType:video.mediaType||"video",user:userView(data.users[video.userId]||{id:video.userId})}:null};
    });
    return send(res,200,{reports});
  }
  if (!validOrigin(req)) return send(res,403,{error:"Ungültige Anfragequelle."});
  if (req.method === "POST" && url.pathname === "/api/videos/init") {
    const user=requireUser(req,res); if(!user)return;
    if(!rateLimit("upload:"+user.id,8,3600000))return send(res,429,{error:"Upload-Limit erreicht. Bitte später erneut versuchen."});
    if(!bucketReady)return send(res,503,{error:"Videospeicher ist noch nicht bereit."});
    const body=await readJson(req);
    const title=safeText(body.title,MAX_TITLE),description=safeText(body.description,MAX_DESCRIPTION);
    const mimeType=String(body.mimeType||"");
    const size=Number(body.size),language=safeText(body.language,8)||"other",category=safeText(body.category,24)||"other";
    const statusIntent=["ready","draft","scheduled"].includes(body.statusIntent)?body.statusIntent:"ready";
    const scheduledAt=Number(body.scheduledAt);
    if(!title)return send(res,400,{error:"Bitte einen Titel eingeben."});
    if(statusIntent==="scheduled"&&(!Number.isFinite(scheduledAt)||scheduledAt<Date.now()+60000||scheduledAt>Date.now()+365*86400000))return send(res,400,{error:"Bitte einen gültigen Veröffentlichungszeitpunkt in der Zukunft wählen (maximal ein Jahr)."});
    if(!allowedTypes.has(mimeType))return send(res,415,{error:"Erlaubt sind MP4, WebM, MOV sowie JPG, PNG, WebP und GIF."});
    const isImage=mimeType.startsWith("image/"),limit=isImage?MAX_IMAGE_BYTES:MAX_VIDEO_BYTES;
    if(!Number.isSafeInteger(size)||size<1||size>limit)return send(res,413,{error:isImage?"Bilder dürfen höchstens 25 MB groß sein.":"Videos dürfen höchstens 500 MB groß sein."});
    const id=crypto.randomUUID(), ext=({"video/webm":"webm","video/quicktime":"mov","image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"})[mimeType]||"mp4";
    const key="videos/"+id+"."+ext;
    await mutate(data=>{data.users[user.id]={...userView(user),...(data.users[user.id]||{}),id:user.id,username:user.username,avatar:user.avatar};data.videos.push({id,userId:user.id,key,title,description,mimeType,mediaType:isImage?"image":"video",language,category,size,status:"uploading",statusIntent,scheduledAt:statusIntent==="scheduled"?scheduledAt:null,likes:[],createdAt:Date.now()});});
    return send(res,200,{id,uploadUrl:"/api/videos/"+id+"/upload"});
  }
  if (req.method === "PUT" && url.pathname.match(/^\/api\/videos\/[a-f0-9-]+\/upload$/i)) {
    const user=requireUser(req,res); if(!user)return;
    const id=url.pathname.split("/")[3],data=await loadData(),video=data.videos.find(v=>v.id===id&&v.userId===user.id&&v.status==="uploading");
    if(!video)return send(res,404,{error:"Upload nicht gefunden."});
    const contentLength=Number(req.headers["content-length"]);
    if(!Number.isSafeInteger(contentLength)||contentLength!==video.size||contentLength>(video.mediaType==="image"?MAX_IMAGE_BYTES:MAX_VIDEO_BYTES))return send(res,413,{error:"Dateigröße stimmt nicht oder ist zu groß."});
    try{
      await s3.send(new PutObjectCommand({Bucket:process.env.COMMUNITY_S3_BUCKET,Key:video.key,Body:req,ContentLength:contentLength,ContentType:video.mimeType}));
      await mutate(d=>{const item=d.videos.find(v=>v.id===id&&v.userId===user.id);if(item){item.status=item.statusIntent||"ready";delete item.statusIntent;if(item.status==="ready")item.publishedAt=Date.now();}});
      return send(res,201,{ok:true,id});
    }catch(error){console.error("Community upload:",error.message);return send(res,502,{error:"Upload fehlgeschlagen. Bitte erneut versuchen."});}
  }
  if (req.method === "POST" && url.pathname.match(/^\/api\/videos\/[a-f0-9-]+\/publish$/i)) {
    const user=requireUser(req,res);if(!user)return;
    const id=url.pathname.split("/")[3],updated=await mutate(data=>{const video=data.videos.find(v=>v.id===id&&v.userId===user.id);if(!video||video.status!=="draft")return null;video.status="ready";video.publishedAt=Date.now();return true;});
    if(!updated)return send(res,404,{error:"Entwurf nicht gefunden."});
    return send(res,200,{ok:true});
  }
  if (req.method === "POST" && url.pathname.match(/^\/api\/videos\/[a-f0-9-]+\/like$/i)) {
    const user=requireUser(req,res);if(!user)return;
    const id=url.pathname.split("/")[3];
    const liked=await mutate(data=>{const video=data.videos.find(v=>v.id===id&&v.status==="ready");if(!video)return null;video.likes||=[];const i=video.likes.indexOf(user.id);if(i>=0)video.likes.splice(i,1);else video.likes.push(user.id);return i<0;});
    if(liked===null)return send(res,404,{error:"Video nicht gefunden."});
    return send(res,200,{liked});
  }
  if (req.method === "POST" && url.pathname.match(/^\/api\/videos\/[a-f0-9-]+\/comments$/i)) {
    const user=requireUser(req,res);if(!user)return;
    if(!rateLimit("comment:"+user.id,20,60000))return send(res,429,{error:"Bitte langsamer kommentieren."});
    const id=url.pathname.split("/")[3],body=await readJson(req),comment=safeText(body.text,MAX_COMMENT);
    if(!comment)return send(res,400,{error:"Kommentar darf nicht leer sein."});
    const created=await mutate(data=>{if(!data.videos.some(v=>v.id===id&&v.status==="ready"))return null;data.users[user.id]={...userView(user),...(data.users[user.id]||{}),id:user.id,username:user.username,avatar:user.avatar};const c={id:crypto.randomUUID(),videoId:id,userId:user.id,text:comment,createdAt:Date.now()};data.comments.push(c);return c;});
    if(!created)return send(res,404,{error:"Video nicht gefunden."});
    return send(res,201,{comment:{id:created.id,text:created.text,createdAt:created.createdAt,user:userView(user)}});
  }
  if (req.method === "POST" && url.pathname === "/api/preferences") {
    const user=requireUser(req,res);if(!user)return;
    const body=await readJson(req);
    const validLangs=new Set(["de","en","fr","es","it","pt","nl","pl","tr","ru","other"]);
    const validInterests=new Set(["gaming","funny","tutorial","music","tech","sports","art","other"]);
    const uiLanguage=validLangs.has(body.uiLanguage)?body.uiLanguage:"de";
    const contentLanguages=Array.isArray(body.contentLanguages)?[...new Set(body.contentLanguages.filter(x=>validLangs.has(x)))].slice(0,11):["de","en"];
    const interests=Array.isArray(body.interests)?[...new Set(body.interests.filter(x=>validInterests.has(x)))].slice(0,8):[];
    const preferences={uiLanguage,contentLanguages,interests,personalized:body.personalized!==false};
    await mutate(data=>{const old=data.users[user.id]||{id:user.id,username:user.username,avatar:user.avatar};data.users[user.id]={...old,preferences};});
    return send(res,200,{preferences});
  }
  if (req.method === "POST" && url.pathname === "/api/profile/avatar") {
    const user=requireUser(req,res);if(!user)return;
    if(!bucketReady)return send(res,503,{error:"Profilbild-Speicher ist nicht bereit."});
    const mimeType=String(req.headers["content-type"]||"").split(";")[0];
    if(!["image/jpeg","image/png","image/webp"].includes(mimeType))return send(res,415,{error:"Erlaubt sind JPG, PNG und WebP."});
    const size=Number(req.headers["content-length"]);
    if(!Number.isSafeInteger(size)||size<1||size>5*1024*1024)return send(res,413,{error:"Profilbilder dürfen maximal 5 MB groß sein."});
    const chunks=[];let total=0;for await(const chunk of req){total+=chunk.length;if(total>5*1024*1024)return send(res,413,{error:"Profilbild zu groß."});chunks.push(chunk);}
    if(total!==size)return send(res,400,{error:"Dateigröße stimmt nicht."});
    const key="avatars/"+user.id+"/"+crypto.randomUUID();
    await s3.send(new PutObjectCommand({Bucket:process.env.COMMUNITY_S3_BUCKET,Key:key,Body:Buffer.concat(chunks),ContentLength:size,ContentType:mimeType}));
    let oldKey=null;await mutate(data=>{const old=data.users[user.id]||{id:user.id,username:user.username,avatar:user.avatar};oldKey=old.avatarKey||null;data.users[user.id]={...old,avatarKey:key};});
    if(oldKey)await s3.send(new DeleteObjectCommand({Bucket:process.env.COMMUNITY_S3_BUCKET,Key:oldKey})).catch(()=>{});
    return send(res,200,{ok:true,avatar:"/api/profile/"+user.id+"/avatar"});
  }
  if (req.method === "POST" && url.pathname === "/api/profile/me") {
    const user=requireUser(req,res);if(!user)return;
    const body=await readJson(req),handle=safeText(body.username,24).toLowerCase().replace(/[^a-z0-9_]/g,""),displayName=safeText(body.displayName,32);
    if(handle.length<3||!displayName)return send(res,400,{error:"Benutzername (3–24 Zeichen) und Anzeigename sind erforderlich."});
    const result=await mutate(data=>{
      const conflict=Object.values(data.users).some(u=>u.id!==user.id&&(u.handle||"").toLowerCase()===handle);
      if(conflict)return false;
      const previous=data.users[user.id]||{};
      data.users[user.id]={...previous,id:user.id,username:user.username,avatar:user.avatar,handle,displayName};
      return true;
    });
    if(!result)return send(res,409,{error:"Dieser Benutzername ist bereits vergeben."});
    return send(res,200,{ok:true,user:{...userView({id:user.id,username:user.username,avatar:user.avatar,handle,displayName}),handle}});
  }
  if (req.method === "POST" && url.pathname.match(/^\/api\/admin\/reports\/[a-f0-9-]+\/resolve$/i)) {
    const user=requireUser(req,res);if(!user)return;
    if(user.id!==ADMIN_DISCORD_ID)return send(res,403,{error:"Keine Berechtigung."});
    const id=url.pathname.split("/")[4];
    const updated=await mutate(data=>{const report=data.reports.find(r=>r.id===id);if(!report)return false;report.status="resolved";report.resolvedAt=Date.now();return true;});
    return updated?send(res,200,{ok:true}):send(res,404,{error:"Meldung nicht gefunden."});
  }
  if (req.method === "POST" && url.pathname === "/api/reports") {
    const user=requireUser(req,res);if(!user)return;
    if(!rateLimit("report:"+user.id,10,3600000))return send(res,429,{error:"Zu viele Meldungen. Bitte später erneut versuchen."});
    const body=await readJson(req),targetType=["video","comment","user","message"].includes(body.targetType)?body.targetType:"video",targetId=String(body.targetId||body.videoId||""),reason=safeText(body.reason,300);
    if(!targetId||!reason)return send(res,400,{error:"Bitte einen Meldegrund angeben."});
    const result=await mutate(data=>{
      let target=null,ownerId=null,videoId=null;
      if(targetType==="video"){target=data.videos.find(v=>v.id===targetId&&v.status==="ready");ownerId=target?.userId;videoId=target?.id;}
      else if(targetType==="comment"||targetType==="message"){target=data.comments.find(c=>c.id===targetId);ownerId=target?.userId;videoId=target?.videoId;}
      else {target=data.users[targetId];ownerId=target?targetId:null;}
      if(!target)return "missing";
      if(data.reports.some(r=>r.targetType===targetType&&r.targetId===targetId&&r.userId===user.id&&r.status!=="resolved"))return "duplicate";
      const report={id:crypto.randomUUID(),targetType,targetId,videoId,userId:user.id,reportedUserId:ownerId||null,reason,status:"open",createdAt:Date.now()};
      data.reports.push(report);
      return {report,owner:ownerId?userView(data.users[ownerId]||{id:ownerId,username:"Discord-Nutzer"}):null,targetTitle:target.title||target.text||target.displayName||target.username||targetType};
    });
    if(result==="missing")return send(res,404,{error:"Gemeldeter Inhalt wurde nicht gefunden."});
    if(result==="duplicate")return send(res,409,{error:"Du hast dieses Ziel bereits gemeldet."});
    await notifyAdminReport({reportId:result.report.id,targetType,targetId,reason,reporterId:user.id,reporterName:user.username||"Discord-Nutzer",reportedUserId:result.report.reportedUserId,targetTitle:result.targetTitle,videoId:result.report.videoId,createdAt:result.report.createdAt});
    return send(res,201,{ok:true});
  }
  if (req.method === "DELETE" && url.pathname.startsWith("/api/videos/")) {
    const user=requireUser(req,res);if(!user)return;
    const id=url.pathname.split("/")[3],data=await loadData(),video=data.videos.find(v=>v.id===id&&(v.userId===user.id||user.id===ADMIN_DISCORD_ID));
    if(!video)return send(res,404,{error:"Beitrag nicht gefunden."});
    if(video.key)await s3.send(new DeleteObjectCommand({Bucket:process.env.COMMUNITY_S3_BUCKET,Key:video.key})).catch(e=>console.error("Delete media:",e.message));
    await mutate(d=>{d.videos=d.videos.filter(v=>v.id!==id);d.comments=d.comments.filter(c=>c.videoId!==id);});
    return send(res,200,{ok:true});
  }
  return send(res,404,{error:"API-Route nicht gefunden."});
}

const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");
    if(req.method==="OPTIONS"){res.writeHead(204,{"access-control-allow-origin":"*","access-control-allow-methods":"GET, POST, PUT, DELETE, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","access-control-max-age":"86400"});return res.end();}
    if(url.pathname==="/health")return send(res,200,{ok:true,authReady:Boolean(COMMUNITY_SECRET&&COMMUNITY_REDIRECT_URI),storageReady:bucketReady});
    if(url.pathname==="/auth/discord")return communityStart(res);
    if(url.pathname==="/auth/discord/finish"){
      const ticket=url.searchParams.get("ticket");
      const data=verify(ticket,COMMUNITY_SECRET);
      const expectedState=verify(cookie(req,"__Host-ksc_oauth_state"));
      const clearState="__Host-ksc_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
      if(!data||!data.id||!expectedState||data.state!==expectedState.state)return send(res,400,"Discord-Anmeldung ungültig oder abgelaufen. Bitte erneut versuchen.","text/plain; charset=utf-8",{"set-cookie":clearState});
      const existing=await loadData();
      const session=sign({id:data.id,username:data.username,avatar:data.avatar||null,exp:Math.floor(Date.now()/1000)+315360000});
      if(existing.bannedUsers?.[data.id]){
        res.setHeader("Set-Cookie",[clearState,COOKIE+"="+encodeURIComponent(session)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=315360000"]);
        res.writeHead(302,{location:"/community/?appeal=1","cache-control":"no-store"});return res.end();
      }
      await mutate(db=>{const previous=db.users[data.id]||{};db.users[data.id]={...previous,id:data.id,username:data.username,avatar:data.avatar||null};});
      res.setHeader("Set-Cookie",[clearState,COOKIE+"="+encodeURIComponent(session)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=315360000"]);
      res.writeHead(302,{location:"/community/","cache-control":"no-store"});return res.end();
    }
    if(url.pathname==="/auth/logout"){clearCookie(res);res.writeHead(302,{location:"/community/"});return res.end();}
    if(url.pathname.startsWith("/api/"))return await handleApi(req,res,url);
    if(req.method!=="GET"&&req.method!=="HEAD")return send(res,405,"Method not allowed","text/plain; charset=utf-8");
    if(url.pathname==="/"||url.pathname==="/community"||url.pathname==="/community/"){
      const html=await fs.readFile(path.join(__dirname,"index.html"));
      return send(res,200,req.method==="HEAD"?"":html,"text/html; charset=utf-8",{"cache-control":"no-cache"});
    }
    return send(res,404,"Not found","text/plain; charset=utf-8");
  }catch(error){
    console.error("Community request:",error.stack||error.message);
    if(!res.headersSent)return send(res,error.status||500,{error:error.status?error.message:"Interner Fehler."});
    res.destroy(error);
  }
});
setInterval(()=>publishDueVideos().catch(error=>console.error("Scheduled publishing:",error.message)),60000).unref();
server.listen(PORT,"0.0.0.0",()=>console.log("KingSnowy Community listening on "+PORT));