/* Preloaded AVIF university crest marquee. All selected crests are decoded before first entry. */
(() => {
  "use strict";
  const ROW_COUNT=5,ITEM_WIDTH=58,ITEM_GAP=10,PIXELS_PER_SECOND=17.5,IMAGE_PRELOAD_CONCURRENCY=8;
  const wall=document.getElementById("universityLogoWall");
  const rowsHost=document.getElementById("universityLogoWallRows");
  const status=document.getElementById("universityLogoWallStatus");
  const countLabel=document.getElementById("universityLogoWallCount");
  if(!wall||!rowsHost||!status||!countLabel)return;

  const reducedMotion=window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const useReducedMotion=()=>!!reducedMotion?.matches;
  const authStage=document.getElementById("authStage");
  const appStage=document.getElementById("appStage");
  const universityPanel=document.getElementById("registrationUniversityPanel");
  const profilePanel=document.getElementById("registrationDetailsPanel");
  const homeSlot=document.getElementById("homeUniversityLogoWallSlot");
  const profileSlot=document.getElementById("profileUniversityLogoWallSlot");

  let preloadPromise=null,preloadedImages=null,failedImages=null,catalogReady=false;
  let bootReady=false,homeFaqRevealComplete=false,wallInViewport=false,wallRevealed=false,revealTask=null;

  const assetUrl=path=>"/"+path.split("/").map(part=>encodeURIComponent(part)).join("/");
  const currentContext=()=>{
    if(authStage&&!authStage.hidden&&appStage?.hidden)return "home";
    if(appStage&&!appStage.hidden&&universityPanel&&!universityPanel.hidden&&profilePanel?.hidden)return "university";
    return null;
  };

  function startMarquee(){
    if(!wallRevealed||!wallInViewport||!currentContext()||useReducedMotion())return;
    wall.classList.add("is-marquee-running");
  }

  function syncWallPlacement(){
    if(!authStage||!appStage||!universityPanel||!homeSlot||!profileSlot)return;
    const context=currentContext();
    if(context==="home"){
      if(wall.parentElement!==homeSlot)homeSlot.append(wall);
      wall.hidden=false;
    }else if(context==="university"){
      if(wall.parentElement!==profileSlot)profileSlot.append(wall);
      wall.hidden=false;
    }else{
      wall.hidden=true;
      wall.classList.remove("is-marquee-running");
      return;
    }
    startMarquee();
    maybeRevealWall();
  }
  syncWallPlacement();
  const placementObserver=new MutationObserver(syncWallPlacement);
  [authStage,appStage,universityPanel,profilePanel].forEach(stage=>{
    if(stage)placementObserver.observe(stage,{attributes:true,attributeFilter:["hidden"]});
  });

  async function decodeImage(source){
    const image=new Image();
    image.decoding="async";
    image.loading="eager";
    image.src=assetUrl(source);
    if(typeof image.decode==="function"){
      await image.decode();
    }else if(!image.complete){
      await new Promise((resolve,reject)=>{
        image.addEventListener("load",resolve,{once:true});
        image.addEventListener("error",()=>reject(Error("logo_load_failed")),{once:true});
      });
    }
    if(!image.naturalWidth)throw Error("logo_decode_failed");
    return image;
  }

  async function preloadImages(items){
    const images=new Map();
    const failures=new Set();
    let nextIndex=0;
    const worker=async()=>{
      while(true){
        const index=nextIndex++;
        if(index>=items.length)return;
        const item=items[index];
        try{
          images.set(item.src,await decodeImage(item.src));
        }catch(error){
          failures.add(item.src);
          console.warn("University emblem preload failed",item.name,error?.message||"decode_failed");
        }
      }
    };
    await Promise.all(
      Array.from(
        {length:Math.min(IMAGE_PRELOAD_CONCURRENCY,items.length)},
        ()=>worker()
      )
    );
    return {images,failures};
  }

  function createTile(item,imageSource,duplicate=false){
    const tile=document.createElement("span");
    tile.className="university-logo-wall-tile";
    tile.title=item.label;
    tile.setAttribute("role","img");
    tile.setAttribute("aria-label",item.label);
    if(imageSource){
      // The first sequence receives the already-decoded image node itself.
      // The seamless clone reuses its URL from the browser's decoded image cache.
      const image=duplicate?imageSource.cloneNode(false):imageSource;
      image.alt="";
      image.loading="eager";
      image.decoding="async";
      image.draggable=false;
      tile.append(image);
    }else{
      tile.classList.add("is-missing");
      tile.textContent=(item.name||"高校").slice(0,2);
    }
    return tile;
  }

  function createSequence(items,images,duplicate=false){
    const sequence=document.createElement("div");
    sequence.className="university-logo-wall-sequence";
    if(duplicate){
      sequence.setAttribute("aria-hidden","true");
      sequence.inert=true;
    }
    const fragment=document.createDocumentFragment();
    items.forEach(item=>fragment.append(createTile(item,images.get(item.src),duplicate)));
    sequence.append(fragment);
    return sequence;
  }

  function render(items,images,failures){
    const rows=Array.from({length:ROW_COUNT},()=>[]);
    items.forEach((item,index)=>rows[index%ROW_COUNT].push(item));
    const fragment=document.createDocumentFragment();
    rows.forEach((rowItems,index)=>{
      const row=document.createElement("div");
      row.className="university-logo-wall-row";
      row.dataset.direction=index%2===0?"left":"right";
      row.tabIndex=0;
      row.setAttribute("role","group");
      row.setAttribute("aria-label",`第${index+1}行高校校徽。悬停或聚焦可暂停滚动。`);

      const track=document.createElement("div");
      track.className="university-logo-wall-track";
      const estimatedDistance=rowItems.length*(ITEM_WIDTH+ITEM_GAP);
      track.style.setProperty("--logo-wall-duration",Math.max(120,estimatedDistance/PIXELS_PER_SECOND)+"s");
      track.style.setProperty("--logo-wall-delay","-"+(index*11)+"s");
      track.append(
        createSequence(rowItems,images,false),
        createSequence(rowItems,images,true)
      );
      row.append(track);
      fragment.append(row);
    });

    rowsHost.replaceChildren(fragment);
    rowsHost.addEventListener("click",event=>{
      const target=event.target instanceof Element?event.target:null;
      const tile=target?.closest(".university-logo-wall-tile");
      const row=target?.closest(".university-logo-wall-row");
      if(row&&document.activeElement!==row)row.focus({preventScroll:true});
      if(!tile||useReducedMotion()||typeof tile.animate!=="function")return;
      tile.animate(
        [
          {transform:"scale(1) rotate(0deg)"},
          {transform:"scale(.9) rotate(-2deg)",offset:.36},
          {transform:"scale(1.045) rotate(1deg)",offset:.72},
          {transform:"scale(1) rotate(0deg)"}
        ],
        {duration:360,easing:"cubic-bezier(.2,.75,.25,1)",fill:"none"}
      );
    });

    preloadedImages=images;
    failedImages=failures;
    countLabel.textContent=new Intl.NumberFormat("zh-CN").format(items.length)+" 枚精选校徽";
    if(failures.size){
      status.hidden=false;
      status.textContent=failures.size+" 枚校徽暂时无法解码，其余校徽已准备完成。";
    }else{
      status.hidden=true;
    }
    catalogReady=true;
    maybeRevealWall();
    return {total:items.length,loaded:images.size,failed:failures.size};
  }

  function preloadUniversityLogoWall(){
    if(preloadPromise)return preloadPromise;
    preloadPromise=(async()=>{
      try{
        status.hidden=false;
        status.textContent="正在与字体一起准备精选校徽…";
        const response=await fetch(
          "data/university-logo-wall.json?v=20261129-985-211-curated-v1",
          {cache:"force-cache"}
        );
        if(!response.ok)throw Error("logo_catalog_unavailable");
        const items=await response.json();
        if(!Array.isArray(items)||items.length===0||!items.every(item=>/\.avif$/i.test(item.src||""))){
          throw Error("avif_logo_catalog_invalid");
        }
        const {images,failures}=await preloadImages(items);
        return render(items,images,failures);
      }catch(error){
        console.warn("University emblem wall preload failed",error?.message||"unknown");
        countLabel.textContent="校徽暂不可用";
        status.hidden=false;
        status.textContent="校徽资源暂时无法全部载入，页面其他功能仍可正常使用。";
        catalogReady=true;
        maybeRevealWall();
        return {total:0,loaded:0,failed:0,error:true};
      }
    })();
    return preloadPromise;
  }

  window.preloadUniversityLogoWall=preloadUniversityLogoWall;

  function maybeRevealWall(){
    const context=currentContext();
    if(!bootReady||!catalogReady||!wallInViewport||wall.hidden||!context)return;
    if(context==="home"&&!homeFaqRevealComplete)return;
    if(wallRevealed){startMarquee();return;}
    if(revealTask)return;
    revealTask=(async()=>{
      if(useReducedMotion()||typeof wall.animate!=="function"){
        wallRevealed=true;
        wall.classList.remove("is-pending-reveal");
        wall.classList.add("is-revealed","is-static");
        return;
      }
      const animation=wall.animate(
        [
          {opacity:0,transform:"translateY(17px) scale(.99)",filter:"blur(3px)"},
          {opacity:1,transform:"translateY(0) scale(1)",filter:"blur(0)"}
        ],
        {duration:760,easing:"cubic-bezier(.2,.75,.25,1)",fill:"both"}
      );
      try{await animation.finished}catch{return}
      wallRevealed=true;
      wall.classList.remove("is-pending-reveal");
      wall.classList.add("is-revealed");
      animation.cancel();
      startMarquee();
    })().finally(()=>{
      revealTask=null;
      if(wallRevealed)startMarquee();
    });
  }

  function initWallVisibilityObserver(){
    if(typeof IntersectionObserver!=="function"){
      wallInViewport=!wall.hidden&&wall.getClientRects().length>0;
      maybeRevealWall();
      return;
    }
    const observer=new IntersectionObserver(entries=>{
      const entry=entries.find(item=>item.target===wall);
      if(!entry)return;
      wallInViewport=entry.isIntersecting;
      if(!wallInViewport)wall.classList.remove("is-marquee-running");
      else{maybeRevealWall();startMarquee();}
    },{threshold:.06,rootMargin:"0px"});
    observer.observe(wall);
  }

  function onBootComplete(){
    if(bootReady)return;
    bootReady=true;
    initWallVisibilityObserver();
    maybeRevealWall();
  }
  document.addEventListener("qd58:initial-boot-complete",onBootComplete,{once:true});
  document.addEventListener("qd58:home-faq-reveal-complete",()=>{
    homeFaqRevealComplete=true;
    maybeRevealWall();
  },{once:true});
  if(document.body.classList.contains("session-checking"))return;
  if(document.readyState==="complete"&&document.body.classList.contains("session-checking")===false){
    // The app startup still calls preloadUniversityLogoWall before releasing this event.
  }
})();
