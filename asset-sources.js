/* Startup asset source policy.
   The boot barrier (two self-hosted fonts, the boot crests, the curated
   emblem wall) used to know one source only: the same origin, i.e. Cloudflare
   Pages, which is slow or unreachable from the mainland. The primary source is
   now the OSS mirror bucket in cn-qingdao, synced by scripts/sync_oss.py, with
   the same origin kept as the fallback. Once two consecutive OSS attempts fail
   (error or timeout), the session flips to origin-first for the rest of the
   visit so a dead bucket is not retried for every one of the 183 crests.
   ?assets=origin forces the old single-source behavior for testing.

   OSS notes: the bucket is public-read with a CORS rule for GET/HEAD, objects
   carry a 7-day Cache-Control, and the sync script deletes remote objects that
   no longer exist locally. Fonts additionally list the bucket first in their
   @font-face src chain, because CSS-declared faces bypass this policy. */
(() => {
  "use strict";
  const OSS_BASE="https://qd58-zhuoyue-assets.oss-cn-qingdao.aliyuncs.com/";
  const ORIGIN_BASE=location.origin+"/";
  const BREAKER_THRESHOLD=2;
  let ossFailures=0,originFirst=false;
  const preference=(()=>{
    try{
      const value=new URLSearchParams(location.search).get("assets");
      if(value==="origin"||value==="same-origin")return "origin";
    }catch{}
    return "auto";
  })();
  const encodePath=path=>path.split("/").map(part=>encodeURIComponent(part)).join("/");
  function originUrlFor(path){return ORIGIN_BASE+encodePath(path);}
  function ossUrlFor(path){return OSS_BASE+encodePath(path);}
  function pathOf(urlOrPath){
    let text=String(urlOrPath);
    const mark=text.indexOf("?");
    if(mark>=0)text=text.slice(0,mark);
    if(/^[a-z][a-z0-9+.-]*:\/\//i.test(text)){
      try{return new URL(text,location.href).pathname.replace(/^\//,"");}catch{}
    }
    return text.replace(/^\//,"");
  }
  // The manifest carries a ?v= cache buster; it rides along on both sources so
  // a new manifest version is a new cache key everywhere.
  function queryOf(urlOrPath){
    const text=String(urlOrPath);
    const mark=text.indexOf("?");
    return mark<0?"":text.slice(mark);
  }
  function orderFor(urlOrPath){
    const path=pathOf(urlOrPath);
    const query=queryOf(urlOrPath);
    const oss=ossUrlFor(path)+query,origin=originUrlFor(path)+query;
    if(preference==="origin")return [origin];
    return originFirst?[origin,oss]:[oss,origin];
  }
  function recordOssFailure(url){
    if(!url.startsWith(OSS_BASE))return;
    ossFailures+=1;
    if(ossFailures>=BREAKER_THRESHOLD)originFirst=true;
  }
  function withTimeout(promise,timeoutMs){
    if(!(timeoutMs>0))return promise;
    let timer=null;
    const guard=new Promise((resolve,reject)=>{
      timer=window.setTimeout(()=>reject(Error("asset_source_timeout")),timeoutMs);
    });
    return Promise.race([promise,guard]).finally(()=>{if(timer!==null)window.clearTimeout(timer);});
  }
  function loadFromUrl(url){
    return new Promise((resolve,reject)=>{
      const image=new Image();
      image.decoding="async";
      image.loading="eager";
      image.addEventListener("load",async()=>{
        try{
          if(typeof image.decode==="function")await image.decode();
          if(!image.naturalWidth)throw Error("asset_decode_failed");
          resolve(image);
        }catch(error){reject(error);}
      },{once:true});
      image.addEventListener("error",()=>reject(Error("asset_load_failed")),{once:true});
      image.src=url;
    });
  }
  async function loadImage(urlOrPath,{timeoutMs=5000}={}){
    let lastError=null;
    for(const url of orderFor(urlOrPath)){
      try{return {image:await withTimeout(loadFromUrl(url),timeoutMs),url};}
      catch(error){lastError=error;recordOssFailure(url);}
    }
    throw lastError||Error("asset_load_failed");
  }
  async function fetchAsset(urlOrPath,{timeoutMs=5000,cache="default"}={}){
    let lastError=null;
    for(const url of orderFor(urlOrPath)){
      const controller=typeof AbortController==="function"?new AbortController():null;
      try{
        const response=await withTimeout(fetch(url,controller?{cache,signal:controller.signal}:{cache}),timeoutMs);
        if(!response.ok)throw Error("asset_http_"+response.status);
        return {response,url};
      }catch(error){
        if(error?.message==="asset_source_timeout"&&controller)controller.abort();
        lastError=error;
        recordOssFailure(url);
      }
    }
    throw lastError||Error("asset_fetch_failed");
  }
  window.qd58AssetSources={
    originUrlFor,
    ossUrlFor,
    order:orderFor,
    loadImage,
    fetch:fetchAsset,
    state:()=>({originFirst,ossFailures,preference}),
  };
})();