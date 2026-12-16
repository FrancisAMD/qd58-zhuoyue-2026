/* Startup asset source policy.
   Every boot asset (the two self-hosted fonts, the boot crests, the curated
   emblem wall) used to come from one place: the same origin, i.e. Cloudflare
   Pages. When that origin stalls or errors, the boot barrier used to hang or
   fail outright. This script defines the second scheme: the same files served
   by jsDelivr straight from the GitHub repository, plus a small circuit
   breaker so a stalled origin is abandoned after two failures instead of
   being retried for every one of the 183 crests.

   Order of attempts per asset:
     1. same origin (Cloudflare Pages)
     2. https://cdn.jsdelivr.net/gh/FrancisAMD/qd58-zhuoyue-2026@main/...
   Once two consecutive same-origin attempts fail (error or timeout), every
   later asset of the session goes mirror-first for the rest of the visit.
   ?assets=jsdelivr forces mirror-first from the start, ?assets=origin keeps
   the old single-source behavior; both exist for testing from networks where
   Cloudflare is the slow one.

   jsDelivr notes: files are capped at 20MB (the largest font here is 7.7MB),
   CORS is open, and the @main branch cache refreshes on its own schedule, so
   a crest added moments ago may 404 on the mirror for a while. That is
   tolerable because the mirror is the fallback, not the primary. */
(() => {
  "use strict";
  const MIRROR_BASE="https://cdn.jsdelivr.net/gh/FrancisAMD/qd58-zhuoyue-2026@main/";
  const ORIGIN_BASE=location.origin+"/";
  const BREAKER_THRESHOLD=2;
  let originFailures=0,mirrorFirst=false;
  const preference=(()=>{
    try{
      const value=new URLSearchParams(location.search).get("assets");
      if(value==="jsdelivr"||value==="mirror")return "mirror";
      if(value==="origin"||value==="same-origin")return "origin";
    }catch{}
    return "auto";
  })();
  const encodePath=path=>path.split("/").map(part=>encodeURIComponent(part)).join("/");
  function originUrlFor(path){return ORIGIN_BASE+encodePath(path);}
  function mirrorUrlFor(path){return MIRROR_BASE+encodePath(path);}
  function pathOf(urlOrPath){
    let text=String(urlOrPath);
    const mark=text.indexOf("?");
    if(mark>=0)text=text.slice(0,mark);
    if(/^[a-z][a-z0-9+.-]*:\/\//i.test(text)){
      try{return new URL(text,location.href).pathname.replace(/^\//,"");}catch{}
    }
    return text.replace(/^\//,"");
  }
  // The manifest carries a ?v= cache buster for the origin; the mirror keys on
  // the path alone, so the query only rides along on the same-origin attempt.
  function queryOf(urlOrPath){
    const text=String(urlOrPath);
    const mark=text.indexOf("?");
    return mark<0?"":text.slice(mark);
  }
  function orderFor(urlOrPath){
    const path=pathOf(urlOrPath);
    const origin=originUrlFor(path)+queryOf(urlOrPath),mirror=mirrorUrlFor(path);
    if(preference==="mirror")return [mirror,origin];
    if(preference==="origin")return [origin];
    return mirrorFirst?[mirror,origin]:[origin,mirror];
  }
  function recordOriginFailure(url){
    if(!url.startsWith(ORIGIN_BASE))return;
    originFailures+=1;
    if(originFailures>=BREAKER_THRESHOLD)mirrorFirst=true;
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
      catch(error){lastError=error;recordOriginFailure(url);}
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
        recordOriginFailure(url);
      }
    }
    throw lastError||Error("asset_fetch_failed");
  }
  window.qd58AssetSources={
    originUrlFor,
    mirrorUrlFor,
    order:orderFor,
    loadImage,
    fetch:fetchAsset,
    state:()=>({mirrorFirst,originFailures,preference}),
  };
})();