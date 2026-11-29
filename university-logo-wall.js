/* Progressive AVIF university crest marquee with sequenced reveal and row-level pause. */
(() => {
  "use strict";
  const ROW_COUNT=5,ITEM_WIDTH=58,ITEM_GAP=10,PIXELS_PER_SECOND=17.5;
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
  const homeSlot=document.getElementById("homeUniversityLogoWallSlot");
  const profileSlot=document.getElementById("profileUniversityLogoWallSlot");
  let bootReady=false,homeFaqRevealComplete=false,catalogRequested=false,catalogReady=false;
  let wallInViewport=false,wallRevealed=false,revealTask=null,loadObserver=null,revealObserver=null;
  let imageObserver=null;

  const assetUrl=path=>"/"+path.split("/").map(part=>encodeURIComponent(part)).join("/");
  const currentContext=()=>{
    if(authStage&&!authStage.hidden&&appStage?.hidden)return "home";
    if(appStage&&!appStage.hidden&&universityPanel&&!universityPanel.hidden)return "university";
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
  [authStage,appStage,universityPanel].forEach(stage=>{
    if(stage)placementObserver.observe(stage,{attributes:true,attributeFilter:["hidden"]});
  });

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

  function activateImage(image){
    const source=image?.dataset.src;
    if(!source||image.dataset.requested==="true")return;
    image.dataset.requested="true";
    image.loading="eager";
    image.src=source;
    delete image.dataset.src;
  }
  function createTile(item){
    const tile=document.createElement("span");
    tile.className="university-logo-wall-tile";
    tile.title=item.label;
    tile.setAttribute("role","img");
    tile.setAttribute("aria-label",item.label);
    const image=document.createElement("img");
    image.dataset.src=assetUrl(item.src);
    image.alt="";
    image.loading="lazy";
    image.decoding="async";
    image.draggable=false;
    image.addEventListener("error",()=>{
      image.remove();
      tile.classList.add("is-missing");
      tile.textContent=(item.name||"高校").slice(0,2);
      console.warn("University emblem could not be loaded",item.name,image.currentSrc||image.src);
    },{once:true});
    tile.append(image);
    return tile;
  }
  function createSequence(items,duplicate=false){
    const sequence=document.createElement("div");
    sequence.className="university-logo-wall-sequence";
    if(duplicate){
      sequence.setAttribute("aria-hidden","true");
      sequence.inert=true;
    }
    const fragment=document.createDocumentFragment();
    items.forEach(item=>fragment.append(createTile(item)));
    sequence.append(fragment);
    return sequence;
  }
  function observeRowImages(row){
    const tiles=[...row.querySelectorAll(".university-logo-wall-tile")];
    if(!("IntersectionObserver" in window)){
      tiles.forEach(tile=>activateImage(tile.querySelector("img")));
      return;
    }
    if(!imageObserver){
      // Use the browser viewport as the root. Each tile is requested shortly
      // before it enters the visible strip, independent of the row's clipping box.
      imageObserver=new IntersectionObserver(entries=>{
        entries.forEach(entry=>{
          if(!entry.isIntersecting)return;
          activateImage(entry.target.querySelector("img"));
          imageObserver.unobserve(entry.target);
        });
      },{rootMargin:"480px 480px"});
    }
    tiles.forEach(tile=>imageObserver.observe(tile));
  }
  function render(items){
    const rows=Array.from({length:ROW_COUNT},()=>[]);
    items.forEach((item,index)=>rows[index%ROW_COUNT].push(item));
    const fragment=document.createDocumentFragment(),rowElements=[];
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
      track.append(createSequence(rowItems),createSequence(rowItems,true));
      row.append(track);
      rowElements.push(row);
      fragment.append(row);
    });
    rowsHost.replaceChildren(fragment);
    rowElements.forEach(observeRowImages);
    rowsHost.addEventListener("click",event=>{
      const tile=event.target instanceof Element?event.target.closest(".university-logo-wall-tile"):null;
      const row=event.target instanceof Element?event.target.closest(".university-logo-wall-row"):null;
      if(row&&document.activeElement!==row)row.focus({preventScroll:true});
      if(!tile||useReducedMotion()||typeof tile.animate!=="function")return;
      tile.animate(
        [{transform:"scale(1) rotate(0deg)"},{transform:"scale(.9) rotate(-2deg)",offset:.36},
         {transform:"scale(1.045) rotate(1deg)",offset:.72},{transform:"scale(1) rotate(0deg)"}],
        {duration:360,easing:"cubic-bezier(.2,.75,.25,1)",fill:"none"}
      );
    });
    countLabel.textContent=new Intl.NumberFormat("zh-CN").format(items.length)+" 枚 AVIF 校徽";
    status.hidden=true;
    catalogReady=true;
    maybeRevealWall();
  }
  async function loadCatalog(){
    if(catalogRequested)return;
    catalogRequested=true;
    status.hidden=false;
    status.textContent="校徽清单已就绪，图案将随滚动逐步载入…";
    try{
      const response=await fetch("data/university-logo-wall.json?v=20261129-avif-progressive-v3",{cache:"force-cache"});
      if(!response.ok)throw new Error("logo_catalog_unavailable");
      const items=await response.json();
      if(!Array.isArray(items)||items.length===0||!items.every(item=>/\.avif$/i.test(item.src||""))){
        throw new Error("avif_logo_catalog_invalid");
      }
      render(items);
    }catch(error){
      console.warn("University emblem wall could not be loaded",error?.message||"unknown");
      countLabel.textContent="校徽暂不可用";
      status.textContent="校徽资源尚未上传或暂时无法加载，请稍后刷新页面。";
      catalogReady=true;
      maybeRevealWall();
    }
  }
  function beginLazyLoading(){
    if(!bootReady)return;
    if(!("IntersectionObserver" in window)){
      wallInViewport=true;
      loadCatalog();
      return;
    }
    loadObserver=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      loadObserver.disconnect();
      loadCatalog();
    },{rootMargin:"850px 0px"});
    revealObserver=new IntersectionObserver(entries=>{
      const entry=entries.find(item=>item.target===wall);
      if(!entry)return;
      wallInViewport=entry.isIntersecting;
      if(!wallInViewport)wall.classList.remove("is-marquee-running");
      else{maybeRevealWall();startMarquee();}
    },{threshold:.06,rootMargin:"0px"});
    loadObserver.observe(wall);
    revealObserver.observe(wall);
  }
  function onBootComplete(){
    if(bootReady)return;
    const afterBrowserLoad=()=>{
      if(bootReady)return;
      bootReady=true;
      beginLazyLoading();
    };
    // Never let the wall catalogue or its images keep the browser's initial page-load indicator active.
    if(document.readyState==="complete")afterBrowserLoad();
    else window.addEventListener("load",afterBrowserLoad,{once:true});
  }
  document.addEventListener("qd58:initial-boot-complete",onBootComplete,{once:true});
  document.addEventListener("qd58:home-faq-reveal-complete",()=>{
    homeFaqRevealComplete=true;
    maybeRevealWall();
  },{once:true});
  if(document.readyState==="complete"&&!document.body.classList.contains("session-checking"))onBootComplete();
})();
