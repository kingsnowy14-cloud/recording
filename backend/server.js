const http=require("node:http");
const fs=require("node:fs");const path=require("node:path");const {S3Client,GetObjectCommand,HeadObjectCommand,PutObjectCommand}=require("@aws-sdk/client-s3");
const ready=Boolean(process.env.REC_STUDIO_APP_ENDPOINT&&process.env.REC_STUDIO_APP_BUCKET&&process.env.REC_STUDIO_APP_ACCESS_KEY_ID&&process.env.REC_STUDIO_APP_SECRET_ACCESS_KEY);
const s3=ready?new S3Client({region:process.env.REC_STUDIO_APP_REGION||"ams",endpoint:process.env.REC_STUDIO_APP_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:process.env.REC_STUDIO_APP_ACCESS_KEY_ID,secretAccessKey:process.env.REC_STUDIO_APP_SECRET_ACCESS_KEY}}):null;
if(ready){(async()=>{try{await s3.send(new HeadObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/background"}));}catch{await s3.send(new PutObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/background",Body:fs.readFileSync(path.join(__dirname,"background.svg")),ContentType:"image/svg+xml"}));}})().catch(e=>console.error("Default app background:",e.message));}
const uploadWindow=new Map();
const server=http.createServer(async(req,res)=>{
 const cors={"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"content-type"};
 if(req.method==="OPTIONS"){res.writeHead(204,cors);return res.end();}
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/health"){res.writeHead(200,{"content-type":"text/plain"});return res.end("ok");}

 if(url.pathname==="/api/watermark"&&req.method!=="GET"){res.writeHead(405,{...cors,"allow":"GET, OPTIONS"});return res.end("Watermark is read-only");}
 if(url.pathname==="/api/watermark"&&req.method==="GET"){
  if(!s3){res.writeHead(503,cors);return res.end("Image storage unavailable");}
  for(const key of ["desktop/Made by KingSnowy.jpg","desktop/made by kingsnowy.jpg","desktop/watermark.png","desktop/watermark.webp","desktop/watermark.jpg","desktop/watermark.jpeg","desktop/watermark"]){try{const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:key}));const ext=key.split(".").pop().toLowerCase();const type=obj.ContentType||({png:"image/png",webp:"image/webp",jpg:"image/jpeg",jpeg:"image/jpeg"}[ext]||"image/png");res.writeHead(200,{...cors,"content-type":type,"cache-control":"no-store"});obj.Body.pipe(res);return;}catch{}}res.writeHead(404,cors);return res.end("No watermark uploaded");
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