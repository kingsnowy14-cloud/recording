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
if(s3Ready){
  (async()=>{
    try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:heroKey}));}
    catch{
      try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:fallbackHeroKey}));}
      catch{await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:fallbackHeroKey,Body:fs.readFileSync(path.join(root,"studio.svg")),ContentType:"image/svg+xml"}));}
    }
  })().catch(e=>console.error("Default website image:",e.message));
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/health"){res.writeHead(200,{"content-type":"text/plain"});return res.end("ok");}
  if(url.pathname==="/uninstall"){
    const file=path.join(root,"uninstall.html");
    fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found");}res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end(data);});
    return;
  }
  if(url.pathname==="/download"){
    try{
      const response=await fetch("https://api.github.com/repos/kingsnowy14-cloud/recording/releases/latest",{headers:{"accept":"application/vnd.github+json","user-agent":"KingSnowy-Recording-Website"}});
      if(!response.ok) throw new Error("GitHub release lookup returned "+response.status);
      const release=await response.json();
      const installer=(release.assets||[]).find(asset=>/^KSR-Setup-.*\\.exe$/i.test(asset.name));
      if(!installer) throw new Error("No Windows installer asset found in latest release");
      res.writeHead(302,{"location":installer.browser_download_url,"cache-control":"no-store"});
      return res.end();
    }catch(e){
      console.error("Installer redirect:",e.message);
      res.writeHead(503,{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"});
      return res.end("Der aktuelle Windows-Installer ist gerade nicht erreichbar. Bitte versuche es gleich erneut.");
    }
  }
  if(url.pathname==="/media/hero"){
    if(!s3){res.writeHead(404);return res.end("Image not configured");}
    for(const key of [heroKey,fallbackHeroKey]){
      try{
        const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key}));
        const ext=path.extname(key).toLowerCase();
        const contentType=obj.ContentType||({".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".svg":"image/svg+xml"}[ext]||"application/octet-stream");
        res.writeHead(200,{"content-type":contentType,"cache-control":"public, max-age=300"});
        obj.Body.pipe(res);return;
      }catch{}
    }
    res.writeHead(404);return res.end("Hero image not uploaded");
  }
  const rel=url.pathname==="/"?"index.html":decodeURIComponent(url.pathname.slice(1));
  const file=path.resolve(root,rel);
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end("Forbidden");}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found");}res.writeHead(200,{"content-type":types[path.extname(file)]||"application/octet-stream","cache-control":"public, max-age=300"});res.end(data);});
});
server.listen(process.env.PORT||3000,"0.0.0.0");