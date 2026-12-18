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
    if(!s3){res.writeHead(503);return res.end("Download storage unavailable");}
    const key="downloads/KSR-Setup-1.0.4.exe";
    try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key}));}
    catch{
      try{
        const upstream=await fetch("https://github.com/kingsnowy14-cloud/recording/releases/latest/download/KSR-Setup-1.0.4.exe");
        if(!upstream.ok){res.writeHead(503);return res.end("Installer is being published. Please try again shortly.");}
        const bytes=Buffer.from(await upstream.arrayBuffer());
        await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key,Body:bytes,ContentType:"application/vnd.microsoft.portable-executable"}));
      }catch(e){console.error("Installer sync:",e.message);res.writeHead(503);return res.end("Installer temporarily unavailable");}
    }
    try{
      const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:key}));
      res.writeHead(200,{"content-type":"application/vnd.microsoft.portable-executable","content-length":obj.ContentLength,"content-disposition":'attachment; filename="KSR-Setup-1.0.4.exe"',"cache-control":"private, no-store"});
      obj.Body.pipe(res);return;
    }catch(e){res.writeHead(503);return res.end("Installer temporarily unavailable");}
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