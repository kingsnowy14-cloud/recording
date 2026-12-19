const http=require("node:http");
const fs=require("node:fs");const path=require("node:path");const {S3Client,GetObjectCommand,HeadObjectCommand,PutObjectCommand}=require("@aws-sdk/client-s3");
const ready=Boolean(process.env.REC_STUDIO_APP_ENDPOINT&&process.env.REC_STUDIO_APP_BUCKET&&process.env.REC_STUDIO_APP_ACCESS_KEY_ID&&process.env.REC_STUDIO_APP_SECRET_ACCESS_KEY);
const s3=ready?new S3Client({region:process.env.REC_STUDIO_APP_REGION||"ams",endpoint:process.env.REC_STUDIO_APP_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:process.env.REC_STUDIO_APP_ACCESS_KEY_ID,secretAccessKey:process.env.REC_STUDIO_APP_SECRET_ACCESS_KEY}}):null;
if(ready){(async()=>{try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/background"}));}catch{await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/background",Body:fs.readFileSync(path.join(__dirname,"background.svg")),ContentType:"image/svg+xml"}));}})().catch(e=>console.error("Default app background:",e.message));}
const uploadWindow=new Map();
const server=http.createServer(async(req,res)=>{
 const cors={"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"content-type"};
 if(req.method==="OPTIONS"){res.writeHead(204,cors);return res.end();}
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/health"){res.writeHead(200,{"content-type":"text/plain"});return res.end("ok");}

 if(url.pathname==="/api/watermark"&&req.method==="GET"){
  if(!s3){res.writeHead(503,cors);return res.end("Image storage unavailable");}
  try{const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/watermark"}));res.writeHead(200,{...cors,"content-type":obj.ContentType||"image/png","cache-control":"no-store"});obj.Body.pipe(res);return;}catch(e){res.writeHead(404,cors);return res.end("No watermark uploaded");}
 }
 if(url.pathname==="/api/watermark"&&req.method==="POST"){
  if(!s3){res.writeHead(503,cors);return res.end("Image storage unavailable");}
  const ip=(req.headers["x-forwarded-for"]||req.socket.remoteAddress||"unknown").split(",")[0].trim();
  const now=Date.now(),recent=(uploadWindow.get(ip)||[]).filter(t=>now-t<3600000);
  if(recent.length>=10){res.writeHead(429,cors);return res.end("Upload limit reached");}
  const type=String(req.headers["content-type"]||"").toLowerCase();
  if(!["image/png","image/jpeg","image/webp"].includes(type)){res.writeHead(415,cors);return res.end("Only PNG, JPG and WebP images are supported");}
  const chunks=[];let size=0,failed=false;
  for await(const chunk of req){size+=chunk.length;if(size>5*1024*1024){failed=true;break;}chunks.push(chunk);}
  if(failed||!size){res.writeHead(failed?413:400,cors);return res.end(failed?"Maximum image size is 5 MB":"Empty image");}
  try{await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/watermark",Body:Buffer.concat(chunks),ContentType:type,CacheControl:"no-store"}));recent.push(now);uploadWindow.set(ip,recent);res.writeHead(200,{...cors,"content-type":"application/json"});return res.end(JSON.stringify({ok:true,key:"desktop/watermark"}));}catch(e){console.error("Watermark upload:",e.message);res.writeHead(500,cors);return res.end("Watermark upload failed");}
 }

 if(url.pathname==="/api/icon"){
  if(!s3){res.writeHead(503);return res.end("Image storage unavailable");}
  try{let obj;try{obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/KIngsnowy dc porfil.png"}));}catch{obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"KIngsnowy dc porfil.png"}));}res.writeHead(200,{"content-type":obj.ContentType||"image/png","cache-control":"public, max-age=300","access-control-allow-origin":"*"});obj.Body.pipe(res);return;}catch(e){console.error("App icon missing from bucket:",e.message);res.writeHead(404);return res.end("App icon not uploaded");}
 }
 if(url.pathname==="/api/background"){
  if(!s3){res.writeHead(503);return res.end("Image storage unavailable");}
  try{let obj;try{obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"KIngsnowy dc porfil.png"}));}catch{obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/background"}));}res.writeHead(200,{"content-type":obj.ContentType||"image/png","cache-control":"public, max-age=300","access-control-allow-origin":"*"});obj.Body.pipe(res);return;}catch(e){res.writeHead(404);return res.end("Background image not uploaded");}
 }
 res.writeHead(404,{"content-type":"text/plain"});res.end("Not found");
});
server.listen(process.env.PORT||3000,"0.0.0.0");