/* Preloaded AVIF university crest marquee. All selected crests are decoded before first entry. */
(() => {
  "use strict";
  const ROW_COUNT=5,ITEM_WIDTH=58,ITEM_GAP=10,PIXELS_PER_SECOND=8.75,IMAGE_PRELOAD_CONCURRENCY=8;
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
  // The stage swap in app.js flips the panel hidden flags and then measures
  // layout in the same synchronous tick: replayJourneyEntrance decides which
  // cards sit above the fold from getBoundingClientRect. The observer above
  // only fires a microtask later, so without this the outgoing stage's wall
  // still occupied its height while the entrance ran and pushed the incoming
  // cards below the fold. The swap calls this directly; the observer stays for
  // every other hidden-attribute change.
  window.qd58SyncWallPlacement=syncWallPlacement;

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
    tile.dataset.universityName=item.name||item.label||"高校";
    tile.dataset.universityLabel=item.label||item.name||"高校";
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

  let lightbox=null,lightboxScrollY=0,lightboxReturnFocus=null;
  const memberCountCache=new Map();
  let lightboxResizeTimer=null,lightboxResizeHandler=null;
  let lightboxCloseTimer=null,lightboxCloseHandler=null;

  function ensureLightbox(){
    if(lightbox)return lightbox;
    const host=document.createElement("div");
    host.id="logoLightbox";
    host.className="modal";
    host.setAttribute("aria-hidden","true");
    host.innerHTML=
      '<div class="shade" data-close></div>'+
      '<section class="dialog logo-lightbox-dialog" role="dialog" aria-modal="true" aria-labelledby="logoLightboxName">'+
      '<button class="x" data-close aria-label="关闭">×</button>'+
      '<div class="logo-lightbox-crest" id="logoLightboxCrest"></div>'+
      '<p class="logo-lightbox-kicker">UNIVERSITY EMBLEM</p>'+
      '<button type="button" class="logo-lightbox-name" id="logoLightboxName" aria-expanded="false"></button>'+
      '<div class="logo-lightbox-detail" id="logoLightboxDetail" hidden></div>'+
      '<p class="logo-lightbox-note">点击学校名字查看该校小队人数。</p>'+
      '</section>';
    document.body.append(host);
    host.addEventListener("click",event=>{
      const target=event.target instanceof Element?event.target:null;
      if(target?.matches("[data-close]"))closeLogoLightbox();
      else if(target?.closest("#logoLightboxName"))revealLogoLightboxDetail();
    });
    return lightbox=host;
  }

  function finishLightboxResize(dialog){
    if(lightboxResizeTimer!==null){window.clearTimeout(lightboxResizeTimer);lightboxResizeTimer=null;}
    if(lightboxResizeHandler){dialog.removeEventListener("transitionend",lightboxResizeHandler);lightboxResizeHandler=null;}
    dialog.classList.remove("logo-lightbox-resizing");
    dialog.style.height="";
    dialog.style.overflowY="";
  }

  // Grow the dialog with the same height transition the authentication modal
  // uses when switching between its tabs, so the detail panel unfolds instead of
  // appearing in a single frame.
  function growLightbox(dialog,mutate){
    if(useReducedMotion()){mutate();return;}
    const startHeight=dialog.getBoundingClientRect().height;
    finishLightboxResize(dialog);
    dialog.style.height=startHeight+"px";
    dialog.style.overflowY="hidden";
    mutate();
    dialog.style.height="auto";
    const targetHeight=dialog.getBoundingClientRect().height;
    dialog.style.height=startHeight+"px";
    void dialog.offsetHeight;
    lightboxResizeHandler=event=>{
      if(event.target!==dialog||event.propertyName!=="height")return;
      finishLightboxResize(dialog);
    };
    dialog.addEventListener("transitionend",lightboxResizeHandler);
    dialog.classList.add("logo-lightbox-resizing");
    dialog.style.height=targetHeight+"px";
    lightboxResizeTimer=window.setTimeout(finishLightboxResize.bind(null,dialog),700);
  }

  const API_ORIGIN="https://api.58er.eon21.space/api";
  async function fetchMemberCount(name){
    if(memberCountCache.has(name))return memberCountCache.get(name);
    const response=await fetch(`${API_ORIGIN}/universities/headcount?name=${encodeURIComponent(name)}`,{headers:{accept:"application/json"}});
    if(!response.ok)throw Error("lookup_failed");
    const payload=await response.json();
    const count=Number(payload.count||0);
    memberCountCache.set(name,count);
    return count;
  }

  async function revealLogoLightboxDetail(){
    if(!lightbox)return;
    const dialog=lightbox.querySelector(".dialog");
    const button=lightbox.querySelector("#logoLightboxName");
    const detail=lightbox.querySelector("#logoLightboxDetail");
    if(!detail)return;
    if(!detail.hidden){growLightbox(dialog,()=>{detail.hidden=true;});button.setAttribute("aria-expanded","false");return;}
    const name=button.dataset.universityName||"";
    growLightbox(dialog,()=>{detail.hidden=false;detail.textContent="正在查询…";detail.classList.add("is-loading");});
    button.setAttribute("aria-expanded","true");
    try{
      const count=await fetchMemberCount(name);
      detail.classList.remove("is-loading");
      detail.textContent=count>0?`该校小队已有 ${count} 人加入`:"该校还没有同学加入，你可以做第一个。";
    }catch(error){
      detail.classList.remove("is-loading");
      detail.classList.add("is-error");
      detail.textContent="人数暂时查询失败，请稍后再试。";
    }
  }

  function openLogoLightbox(tile){
    const host=ensureLightbox();
    if(host.classList.contains("show"))return;
    const name=tile.dataset.universityName||"高校";
    const crest=host.querySelector("#logoLightboxCrest");
    crest.replaceChildren();
    const image=tile.querySelector("img");
    if(image?.src){
      const copy=document.createElement("img");
      copy.src=image.src;
      copy.alt=name+"校徽";
      copy.decoding="async";
      crest.append(copy);
    }else{
      const fallback=document.createElement("span");
      fallback.textContent=name.slice(0,2);
      crest.append(fallback);
    }
    const nameButton=host.querySelector("#logoLightboxName");
    nameButton.textContent=name;
    nameButton.dataset.universityName=name;
    nameButton.dataset.universityLabel=tile.dataset.universityLabel||name;
    nameButton.setAttribute("aria-expanded","false");
    const detail=host.querySelector("#logoLightboxDetail");
    finishLightboxResize(host.querySelector(".dialog"));
    detail.hidden=true;
    detail.classList.remove("is-loading","is-error");
    detail.textContent="";
    lightboxScrollY=window.scrollY||window.pageYOffset||0;
    const scrollbarWidth=Math.max(0,window.innerWidth-document.documentElement.clientWidth);
    document.documentElement.style.setProperty("--modal-scrollbar-width",`${scrollbarWidth}px`);
    document.documentElement.classList.add("modal-scroll-locked");
    document.body.style.setProperty("--modal-scroll-y",`-${lightboxScrollY}px`);
    document.body.classList.add("modal-scroll-locked");
    lightboxReturnFocus=document.activeElement;
    host.classList.add("show");
    host.setAttribute("aria-hidden","false");
    nameButton.focus({preventScroll:true});
  }

  function closeLogoLightbox(){
    if(!lightbox||!lightbox.classList.contains("show"))return;
    const dialog=lightbox.querySelector(".dialog");
    const finishClose=()=>{
      if(!lightbox.classList.contains("show"))return;
      if(lightboxCloseHandler)dialog.removeEventListener("animationend",lightboxCloseHandler);
      lightboxCloseHandler=null;
      if(lightboxCloseTimer!==null){window.clearTimeout(lightboxCloseTimer);lightboxCloseTimer=null;}
      lightbox.classList.remove("show","closing");
      lightbox.setAttribute("aria-hidden","true");
      document.documentElement.classList.remove("modal-scroll-locked");
      document.body.classList.remove("modal-scroll-locked");
      document.body.style.removeProperty("--modal-scroll-y");
      document.documentElement.style.removeProperty("--modal-scrollbar-width");
      // While open the body is shifted by --modal-scroll-y, so removing the lock
      // alone leaves the window at the top. Restore the position we came from.
      window.scrollTo(0,lightboxScrollY);
      if(lightboxReturnFocus instanceof HTMLElement)lightboxReturnFocus.focus({preventScroll:true});
      lightboxReturnFocus=null;
    };
    // Same close motion and the same fallback as the authentication modal.
    lightbox.classList.add("closing");
    if(useReducedMotion()||!dialog){finishClose();return;}
    lightboxCloseHandler=event=>{
      if(event.target!==dialog||event.animationName!=="auth-dialog-pop-out")return;
      finishClose();
    };
    dialog.addEventListener("animationend",lightboxCloseHandler);
    lightboxCloseTimer=window.setTimeout(finishClose,420);
  }

  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&lightbox?.classList.contains("show")){
      event.preventDefault();
      closeLogoLightbox();
    }
  });

  function createSequence(items,images,duplicate=false){
    const sequence=document.createElement("div");
    sequence.className="university-logo-wall-sequence";
    if(duplicate){
      // Hidden from assistive tech so the wrap is not read twice, but it must
      // stay interactive: right-direction rows begin at translateX(-50%), so
      // the copy is what sits on screen first, and marking it inert made those
      // emblems impossible to hover or click.
      sequence.setAttribute("aria-hidden","true");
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
      if(!tile)return;
      if(!useReducedMotion()&&typeof tile.animate==="function"){
        // The press pulse animates transform while hover drives translate/scale,
        // so the two compose instead of the pulse discarding the hover lift.
        tile.animate(
          [
            {transform:"scale(1) rotate(0deg)"},
            {transform:"scale(.95) rotate(-.8deg)",offset:.34},
            {transform:"scale(1.02) rotate(.4deg)",offset:.7},
            {transform:"scale(1) rotate(0deg)"}
          ],
          {duration:460,easing:"cubic-bezier(.3,.55,.4,1)",fill:"none"}
        );
      }
      openLogoLightbox(tile);
    });
    // A moving tile can sit under the cursor without matching :hover, which is
    // why the lift sometimes did not appear and the click landed on nothing.
    // Pointer events give us the tile that is actually under the pointer, and
    // pausing the row keeps it there.
    rowsHost.addEventListener("pointerover",event=>{
      const target=event.target instanceof Element?event.target:null;
      const tile=target?.closest(".university-logo-wall-tile");
      if(!tile)return;
      tile.classList.add("is-hovered");
      tile.closest(".university-logo-wall-row")?.classList.add("is-paused");
    });
    rowsHost.addEventListener("pointerout",event=>{
      const target=event.target instanceof Element?event.target:null;
      const tile=target?.closest(".university-logo-wall-tile");
      if(!tile||tile.contains(event.relatedTarget))return;
      tile.classList.remove("is-hovered");
      const row=tile.closest(".university-logo-wall-row");
      if(row&&!row.contains(event.relatedTarget))row.classList.remove("is-paused");
    });
    rowsHost.addEventListener("pointerleave",()=>{
      rowsHost.querySelectorAll(".university-logo-wall-tile.is-hovered").forEach(tile=>tile.classList.remove("is-hovered"));
      rowsHost.querySelectorAll(".university-logo-wall-row.is-paused").forEach(row=>row.classList.remove("is-paused"));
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
    // While a stage transition owns the motion, the wall keeps waiting; the
    // release event runs this again. Its own reveal must never overlap the
    // stage entrance, or the two animate the same card at once.
    if(document.body.classList.contains("stage-motion"))return;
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
      else{maybeRevealWall();if(!document.body.classList.contains("stage-motion"))startMarquee();}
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
  document.addEventListener("qd58:stage-motion-end",()=>{
    maybeRevealWall();
    if(wallRevealed&&wallInViewport&&!wall.hidden)startMarquee();
  });
  document.addEventListener("qd58:home-faq-reveal-complete",()=>{
    homeFaqRevealComplete=true;
    maybeRevealWall();
  },{once:true});
  if(document.body.classList.contains("session-checking"))return;
  if(document.readyState==="complete"&&document.body.classList.contains("session-checking")===false){
    // The app startup still calls preloadUniversityLogoWall before releasing this event.
  }
})();
