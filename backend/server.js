const http=require("node:http");
const {S3Client,GetObjectCommand}=require("@aws-sdk/client-s3");
const ready=Boolean(process.env.REC_STUDIO_APP_ENDPOINT&&process.env.REC_STUDIO_APP_BUCKET&&process.env.REC_STUDIO_APP_ACCESS_KEY_ID&&process.env.REC_STUDIO_APP_SECRET_ACCESS_KEY);
const s3=ready?new S3Client({region:process.env.REC_STUDIO_APP_REGION||"ams",endpoint:process.env.REC_STUDIO_APP_ENDPOINT,forcePathStyle:false,credentials:{accessKeyId:process.env.REC_STUDIO_APP_ACCESS_KEY_ID,secretAccessKey:process.env.REC_STUDIO_APP_SECRET_ACCESS_KEY}}):null;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname==="/health"){res.writeHead(200,{"content-type":"text/plain"});return res.end("ok");}
 if(url.pathname==="/api/background"){
  if(!s3){res.writeHead(503);return res.end("Image storage unavailable");}
  try{const obj=await s3.send(new GetObjectCommand({Bucket:process.env.REC_STUDIO_APP_BUCKET,Key:"desktop/background"}));res.writeHead(200,{"content-type":obj.ContentType||"image/png","cache-control":"public, max-age=300","access-control-allow-origin":"*"});obj.Body.pipe(res);return;}catch(e){res.writeHead(404);return res.end("Background image not uploaded");}
 }
 res.writeHead(404,{"content-type":"text/plain"});res.end("Not found");
});
server.listen(process.env.PORT||3000,"0.0.0.0");