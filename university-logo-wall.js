/* Five-row university emblem marquee. */
(() => {
  "use strict";
  const ROW_COUNT=5,ITEM_WIDTH=58,ITEM_GAP=10,PIXELS_PER_SECOND=35;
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
  const assetUrl=path=>path.split("/").map(part=>encodeURIComponent(part)).join("/");

  // Keep one shared wall instance: home below the FAQ while logged out,
  // and inside step 01 only while the university-selection stage is visible.
  function syncWallPlacement(){
    if(!authStage||!appStage||!universityPanel||!homeSlot||!profileSlot)return;
    if(!authStage.hidden){
      if(wall.parentElement!==homeSlot)homeSlot.append(wall);
      wall.hidden=false;
      return;
    }
    if(!appStage.hidden&&!universityPanel.hidden){
      if(wall.parentElement!==profileSlot)profileSlot.append(wall);
      wall.hidden=false;
      return;
    }
    wall.hidden=true;
  }
  syncWallPlacement();
  const placementObserver=new MutationObserver(syncWallPlacement);
  [authStage,appStage,universityPanel].forEach(stage=>{
    if(stage)placementObserver.observe(stage,{attributes:true,attributeFilter:["hidden"]});
  });


  function createTile(item){
    const tile=document.createElement("span");
    tile.className="university-logo-wall-tile";
    tile.title=item.label;
    tile.setAttribute("role","img");
    tile.setAttribute("aria-label",item.label);
    const image=document.createElement("img");
    image.src=assetUrl(item.src);
    image.alt="";
    image.loading="lazy";
    image.decoding="async";
    image.draggable=false;
    image.addEventListener("error",()=>{
      image.remove();
      tile.classList.add("is-missing");
      tile.textContent=(item.name||"高校").slice(0,2);
    },{once:true});
    tile.append(image);
    return tile;
  }

  function createSequence(items){
    const sequence=document.createElement("div");
    sequence.className="university-logo-wall-sequence";
    sequence.setAttribute("aria-hidden","true");
    const fragment=document.createDocumentFragment();
    items.forEach(item=>fragment.append(createTile(item)));
    sequence.append(fragment);
    return sequence;
  }

  function render(items){
    const rows=Array.from({length:ROW_COUNT},()=>[]);
    items.forEach((item,index)=>rows[index%ROW_COUNT].push(item));
    const fragment=document.createDocumentFragment();
    rows.forEach((rowItems,index)=>{
      const row=document.createElement("div");
      row.className="university-logo-wall-row";
      row.dataset.direction=index%2===0?"left":"right";
      const track=document.createElement("div");
      track.className="university-logo-wall-track";
      const estimatedDistance=rowItems.length*(ITEM_WIDTH+ITEM_GAP);
      track.style.setProperty("--logo-wall-duration",Math.max(120,estimatedDistance/PIXELS_PER_SECOND)+"s");
      track.style.setProperty("--logo-wall-delay","-"+(index*11)+"s");
      track.append(createSequence(rowItems),createSequence(rowItems));
      row.append(track);
      fragment.append(row);
    });
    rowsHost.replaceChildren(fragment);
    rowsHost.addEventListener("click",event=>{
      const tile=event.target instanceof Element?event.target.closest(".university-logo-wall-tile"):null;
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
    countLabel.textContent=new Intl.NumberFormat("zh-CN").format(items.length)+" 枚校徽";
    status.hidden=true;
    if(useReducedMotion())wall.classList.add("is-static");
  }

  async function load(){
    try{
      const response=await fetch("data/university-logo-wall.json?v=20261129-five-row-wall-v1",{cache:"force-cache"});
      if(!response.ok)throw new Error("logo_catalog_unavailable");
      const items=await response.json();
      if(!Array.isArray(items)||items.length===0)throw new Error("logo_catalog_empty");
      render(items);
    }catch(error){
      console.warn("University emblem wall could not be loaded",error?.message||"unknown");
      countLabel.textContent="校徽暂不可用";
      status.textContent="校徽长廊暂时无法加载，请刷新页面后重试。";
    }
  }
  load();
})();
