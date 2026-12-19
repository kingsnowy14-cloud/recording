const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const root = __dirname;
const heroKey = "website/KIngsnowy dc porfil.png";
const fallbackHeroKey = "website/hero";
const s3Ready = Boolean(process.env.REC_STUDIO_WEB_ENDPOINT && process.env.REC_STUDIO_WEB_BUCKET && process.env.REC_STUDIO_WEB_ACCESS_KEY_ID && process.env.REC_STUDIO_WEB_SECRET_ACCESS_KEY);
const s3 = s3Ready ? new S3Client({region:process.env.REC_STUDIO_WEB_REGION || "ams",endpoint:process.env.REC_STUDIO_WEB_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:process.env.REC_STUDIO_WEB_ACCESS_KEY_ID,secretAccessKey:process.env.REC_STUDIO_WEB_SECRET_ACCESS_KEY}}) : null;
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp"};
const staticFiles=new Set(["index.html","styles.css","uninstall.html","studio.svg","download.html","tutorial.html"]);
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
const server=http.createServer(async(req,res)=>{
  try{
    if(req.method!=="GET"&&req.method!=="HEAD") return send(res,405,{"content-type":"text/plain; charset=utf-8","allow":"GET, HEAD","cache-control":"no-store"},"Method not allowed");
    const url=new URL(req.url,"http://localhost");
    const localeMatch=url.pathname.match(/^\/(en|de)(?=\/|$)/);
    const locale=localeMatch?localeMatch[1]:"en";
    const routePath=localeMatch?(url.pathname.slice(localeMatch[0].length)||"/"):url.pathname;
    if(url.pathname==="/health") return send(res,200,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"ok");
    if(routePath==="/tutorial"){
      const file=path.join(root,"tutorial.html");
      return fs.readFile(file,(err,data)=>{if(err)return send(res,404,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Tutorial not found");send(res,200,{"content-type":"text/html; charset=utf-8","cache-control":"no-cache"},req.method==="HEAD"?undefined:data);});
    }
    if(routePath==="/uninstall"){
      const file=path.join(root,"uninstall.html");
      return fs.readFile(file,(err,data)=>{if(err)return send(res,404,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Not found");send(res,200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"},req.method==="HEAD"?undefined:data);});
    }
    if(routePath==="/latest-version"){
      try{
        const response=await fetch("https://api.github.com/repos/kingsnowy14-cloud/recording/releases/latest",{headers:{"accept":"application/vnd.github+json","user-agent":"KingSnowy-Recording-Website"}});
        if(!response.ok) throw new Error("GitHub release lookup returned "+response.status);
        const release=await response.json();
        const assets=release.assets||[];
        const windows=assets.find(asset=>/^KSR-Setup-.*\.exe$/i.test(asset.name));
        const mac=assets.find(asset=>/^KSR-macOS-.*\.dmg$/i.test(asset.name));
        return send(res,200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"},JSON.stringify({version:release.tag_name||release.name||null,name:release.name||null,publishedAt:release.published_at||null,releaseUrl:release.html_url||null,windowsAvailable:Boolean(windows),windowsUrl:windows?.browser_download_url||null,macAvailable:Boolean(mac),macUrl:mac?.browser_download_url||null}));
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
        const response=await fetch("https://api.github.com/repos/kingsnowy14-cloud/recording/releases/latest",{headers:{"accept":"application/vnd.github+json","user-agent":"KingSnowy-Recording-Website"}});
        if(!response.ok) throw new Error("GitHub release lookup returned "+response.status);
        const release=await response.json();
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
      for(const key of [heroKey,fallbackHeroKey]){
        try{
          const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key}));
          const ext=path.extname(key).toLowerCase();
          const contentType=obj.ContentType||({".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".svg":"image/svg+xml"}[ext]||"application/octet-stream");
          res.writeHead(200,{...securityHeaders,"content-type":contentType,"cache-control":"public, max-age=300"});
          if(req.method==="HEAD"){obj.Body.destroy();return res.end();}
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
      send(res,200,{"content-type":types[path.extname(file)]||"application/octet-stream","cache-control":rel.endsWith(".html")?"no-cache":"public, max-age=300"},req.method==="HEAD"?undefined:data);
    });
  }catch(e){
    console.error("Website request failed:",e.stack||e.message);
    if(!res.headersSent) send(res,500,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"},"Interner Fehler. Bitte versuche es erneut.");
    else res.destroy(e);
  }
});
server.listen(process.env.PORT||3000,"0.0.0.0");
