const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const root = __dirname;
const s3Ready = Boolean(process.env.REC_STUDIO_WEB_ENDPOINT && process.env.REC_STUDIO_WEB_BUCKET && process.env.REC_STUDIO_WEB_ACCESS_KEY_ID && process.env.REC_STUDIO_WEB_SECRET_ACCESS_KEY);
const s3 = s3Ready ? new S3Client({region:process.env.REC_STUDIO_WEB_REGION || "ams",endpoint:process.env.REC_STUDIO_WEB_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:process.env.REC_STUDIO_WEB_ACCESS_KEY_ID,secretAccessKey:process.env.REC_STUDIO_WEB_SECRET_ACCESS_KEY}}) : null;
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp"};
if(s3Ready){(async()=>{try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:"website/hero"}));}catch{await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:"website/hero",Body:fs.readFileSync(path.join(root,"studio.svg")),ContentType:"image/svg+xml"}));}})().catch(e=>console.error("Default website image:",e.message));}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/health"){res.writeHead(200,{"content-type":"text/plain"});return res.end("ok");}
  if(url.pathname==="/media/hero"){
    if(!s3){res.writeHead(404);return res.end("Image not configured");}
    try{const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_WEB_BUCKET,Key:"website/hero"}));res.writeHead(200,{"content-type":obj.ContentType||"image/jpeg","cache-control":"public, max-age=300"});obj.Body.pipe(res);return;}catch(e){res.writeHead(404);return res.end("Hero image not uploaded");}
  }
  const rel=url.pathname==="/"?"index.html":decodeURIComponent(url.pathname.slice(1));
  const file=path.resolve(root,rel);
  if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end("Forbidden");}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found");}res.writeHead(200,{"content-type":types[path.extname(file)]||"application/octet-stream","cache-control":"public, max-age=300"});res.end(data);});
});
server.listen(process.env.PORT||3000,"0.0.0.0");