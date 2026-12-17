const API="https://api.58er.eon21.space/api",SITEKEY="0x4AAAAAAF8tZfD0j4LHU8uN",$=id=>document.getElementById(id);let widgets={},tokens={},consumedTokens={},view="members",directory=null,categoryLocked=false;
const INITIAL_BOOT_MINIMUM_MS=3000;
let initialBootPending=true,initialBootAssetsReady=false,initialBootStarting=false;
let bootWelcomeDelay=Promise.resolve(),bootMinimumDelay=Promise.resolve();
function beginInitialBootPresentation(){
  $("bootScreen").hidden=false;
  $("bootLogo").hidden=false;
    $("bootWelcome").hidden=false;
  $("bootError").hidden=true;
  $("retrySession").hidden=true;
  bootWelcomeDelay=Promise.resolve();
  bootMinimumDelay=new Promise(resolve=>setTimeout(resolve,INITIAL_BOOT_MINIMUM_MS));
  const welcome=$("bootWelcome");
  if(welcome&&typeof welcome.animate==="function"&&!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches){
    welcome.animate(
      [{opacity:0,transform:"translateY(12px)"},{opacity:1,transform:"translateY(0)"}],
      {duration:650,easing:"cubic-bezier(.2,.75,.25,1)",fill:"both"}
    );
  }
}
async function preloadImageSource(source){
  if(!source)throw Error("image_source_missing");
  const sources=window.qd58AssetSources;
  if(!sources)throw Error("asset_sources_unavailable");
  // Same origin first, jsDelivr mirror on error or timeout; the winning URL
  // comes back so the element can be pointed at the source that answered.
  const loaded=await sources.loadImage(source,{timeoutMs:6000});
  return loaded.url;
}
async function waitForLogoElement(image){
  if(!image.complete){
    await new Promise((resolve,reject)=>{
      image.addEventListener("load",resolve,{once:true});
      image.addEventListener("error",()=>reject(Error("logo_element_load_failed")),{once:true});
    });
  }
  if(!image.naturalWidth)throw Error("logo_element_load_failed");
  if(typeof image.decode==="function")await image.decode();
}
async function preloadBootLogo(image){
  const active=image.dataset.activeThemeSrc||image.currentSrc||image.src;
  const fallback=image.dataset.fallbackSrc||image.dataset.lightSrc;
  let target=active;
  try{
    target=await preloadImageSource(active);
  }catch(error){
    if(!fallback||fallback===active)throw error;
    target=await preloadImageSource(fallback);
  }
  if(image.src!==target)image.src=target;
  image.dataset.activeThemeSrc=target;
  await waitForLogoElement(image);
}
const BOOT_FONT_SOURCE_TIMEOUT_MS=8000;
const BOOT_FONT_GRACE_MS=3000;
async function loadBootFontFace(family,spec,text,path,weight){
  // fonts.load rejects outright on a network error, so the race treats that
  // as a failed attempt and hands the boot over to the mirror face.
  const attempt=document.fonts.load(spec,text).catch(()=>null);
  const outcome=await Promise.race([
    attempt.then(faces=>!faces?"failed":faces.some(face=>face.status==="loaded")?"loaded":faces.some(face=>face.status==="error")?"failed":"pending"),
    new Promise(resolve=>window.setTimeout(()=>resolve("timeout"),BOOT_FONT_SOURCE_TIMEOUT_MS)),
  ]);
  if(outcome==="loaded")return true;
  // The same-origin face errored or stalled: retry through the other source.
  // typography.css lists the OSS bucket first, so a stalled or failing bucket
  // face is retried here against the origin. A stalled face stays pending in
  // the background and no longer gates the boot, which is what the grace below
  // accounts for.
  const fallback=window.qd58AssetSources?.originUrlFor(path);
  if(!fallback)throw Error("local_font_load_failed");
  const face=new FontFace(family,`url("${fallback}") format("woff2")`,{style:"normal",weight});
  await document.fonts.add(face);
  await face.load();
  return true;
}
async function preloadInitialBootAssets(){
  if(document.readyState!=="complete"){
    await new Promise(resolve=>document.addEventListener("DOMContentLoaded",resolve,{once:true}));
  }
  if(!document.fonts||typeof document.fonts.load!=="function")throw Error("font_loading_unavailable");
  if(!window.qd58AssetSources)throw Error("asset_sources_unavailable");
  const wallPreloader=window.preloadUniversityLogoWall;
  if(typeof wallPreloader!=="function")throw Error("university_logo_preloader_unavailable");
  await Promise.all([
    loadBootFontFace("LXGW WenKai Lite",'400 28px "LXGW WenKai Lite"',"欢迎回到青岛五十八中","assets/fonts/lxgw-wenkai-lite-regular.woff2","400"),
    loadBootFontFace("Source Han Sans CN",'400 15px "Source Han Sans CN"',"Welcome Back to QD58ZX","assets/fonts/source-han-sans-cn-variable.woff2","250 900"),
    wallPreloader()
  ]);
  // A same-origin face that never settles keeps document.fonts.ready pending
  // forever; once the mirror attempt has decided the gate, the leftover face
  // only gets a short grace instead of holding the boot screen.
  await Promise.race([
    document.fonts.ready,
    new Promise(resolve=>window.setTimeout(resolve,BOOT_FONT_GRACE_MS)),
  ]);
  const logos=[$("bootLogo"),document.querySelector(".art-logo")].filter(Boolean);
  await Promise.all(logos.map(preloadBootLogo));
}
async function startInitialSessionRestore(){
  if(initialBootAssetsReady||initialBootStarting)return;
  initialBootStarting=true;
  $("bootScreen").hidden=true;
  try{
    await preloadInitialBootAssets();
    initialBootAssetsReady=true;
  }catch(error){
    console.warn("Initial page assets failed to load",error?.message||"unknown");
    $("bootLogo").hidden=true;
        $("bootWelcome").hidden=true;
    $("bootError").textContent="页面字体或校徽暂时无法加载，请检查网络后重试。";
    $("bootError").hidden=false;
    $("retrySession").hidden=false;
    $("bootScreen").hidden=false;
    initialBootStarting=false;
    return;
  }
  initialBootStarting=false;
  beginInitialBootPresentation();
  load({initial:true}).catch(error=>console.warn("Initial session restore failed",error?.message||"unknown"));
}
async function animateBootLogoToTarget(action,targetSelector,{revealHeroCopy=false}={}){
  const bootLogo=$("bootLogo");
  const bootWelcome=$("bootWelcome");
  const targetLogo=document.querySelector(targetSelector);
  const heroCopy=revealHeroCopy?document.querySelector(".hero-copy"):null;
  const memberContent=targetSelector===".journey-brand img"?[...document.querySelectorAll("#appStage > :not(#journeySteps)")]:[];
  const journeyBar=targetSelector===".journey-brand img"?[...document.querySelectorAll("#journeySteps [data-journey-step]")]:[];
  const reducedMotion=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if(heroCopy)heroCopy.style.visibility="hidden";
  memberContent.forEach(node=>node.style.visibility="hidden");
  journeyBar.forEach(node=>node.style.visibility="hidden");
  if(reducedMotion||!bootLogo||!targetLogo||typeof bootLogo.animate!=="function"){
    action();
    if(heroCopy)heroCopy.style.visibility="";
    memberContent.forEach(node=>node.style.visibility="");
    journeyBar.forEach(node=>node.style.visibility="");
    return;
  }

  const start=bootLogo.getBoundingClientRect();
  if(!start.width||!start.height){
    action();
    return;
  }

  const flight=bootLogo.cloneNode(false);
  flight.removeAttribute("id");
  flight.className="boot-logo boot-logo-flight";
  Object.assign(flight.style,{
    position:"fixed",
    top:start.top+"px",
    left:start.left+"px",
    width:start.width+"px",
    height:start.height+"px",
    margin:"0",
    zIndex:"1001",
    pointerEvents:"none",
    transformOrigin:"top left",
    animation:"none"
  });
  document.body.appendChild(flight);

  if(bootWelcome&&typeof bootWelcome.animate==="function"){
    const welcomeFade=bootWelcome.animate(
      [{opacity:1,transform:"translateY(0)"},{opacity:0,transform:"translateY(-8px)"}],
      {duration:380,easing:"cubic-bezier(.4,0,.2,1)",fill:"forwards"}
    );
    try{await welcomeFade.finished}catch{}
  }

  targetLogo.style.opacity="0";
  action();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

  const target=targetLogo.getBoundingClientRect();
  if(!target.width||!target.height){
    flight.remove();
    targetLogo.style.opacity="";
    memberContent.forEach(node=>node.style.visibility="");
    journeyBar.forEach(node=>node.style.visibility="");
    return;
  }

  const dx=target.left-start.left;
  const dy=target.top-start.top;
  const scale=target.width/start.width;
  // A straight two-keyframe glide decelerates into a near standstill, so any
  // sub-pixel mismatch with the real logo read as a hop just before the end.
  // The flight now passes slightly above and slightly large at 62%, then settles
  // exactly onto the target and crossfades instead of being cut away.
  const flightAnimation=flight.animate(
    [
      {transform:"translate3d(0,0,0) scale(1)"},
      {transform:`translate3d(${dx*.72}px,${dy*.72-7}px,0) scale(${1+(scale-1)*.72+.03})`,offset:.62},
      {transform:`translate3d(${dx}px,${dy}px,0) scale(${scale})`}
    ],
    {duration:860,easing:"cubic-bezier(.3,.86,.28,1)",fill:"forwards"}
  );
  const logoReveal=targetLogo.animate(
    [{opacity:0},{opacity:1}],
    {duration:260,delay:560,easing:"ease-out",fill:"forwards"}
  );
  try{
    // Let the logo flight finish before revealing any landing-page copy or cards.
    await Promise.all([flightAnimation.finished,logoReveal.finished]);
    const handOff=flight.animate([{opacity:1},{opacity:0}],{duration:140,easing:"ease-in",fill:"both"});
    try{await handOff.finished}catch{}
  }catch{}
  flight.remove();
  logoReveal.cancel();
  targetLogo.style.opacity="";
  if(journeyBar.length){
    // Order on arrival: the crest lands, then the journey bar, then the cards.
    journeyBar.forEach(node=>{node.style.visibility="";});
    const barReveal=journeyBar.map((node,index)=>node.animate(
      [{opacity:0,transform:"translateY(9px) scale(.985)"},{opacity:1,transform:"translateY(0) scale(1)"}],
      {duration:300,delay:index*80,easing:"cubic-bezier(.2,1.05,.3,1)",fill:"both"}
    ));
    try{await Promise.all(barReveal.map(animation=>animation.finished))}catch{}
    barReveal.forEach(animation=>animation.cancel());
  }
  if(memberContent.length){
    memberContent.forEach(node=>{node.style.visibility="";node.style.opacity="";});
    // The cards take the same entrance as a stage change, so the ones below the
    // fold wait for the scroll instead of all arriving at once.
    replayJourneyEntrance(currentJourneyStep||"university");
  }
  if(heroCopy){
    heroCopy.style.visibility="";
    const copyReveal=heroCopy.animate(
      [
        {opacity:0,transform:"translateY(16px)"},
        {opacity:1,transform:"translateY(0)"}
      ],
      {duration:760,easing:"cubic-bezier(.2,.75,.25,1)",fill:"both"}
    );
    try{await copyReveal.finished}catch{}
    copyReveal.cancel();
  }
}
async function animateBootIntoLanding(action){
  return animateBootLogoToTarget(action,".art-logo",{revealHeroCopy:true});
}
async function animateBootIntoMember(action){
  return animateBootLogoToTarget(action,".journey-brand img");
}
async function finishInitialBoot(action,destination="none"){
  try{
    if(initialBootPending){
      await bootWelcomeDelay;
      await bootMinimumDelay;
      initialBootPending=false;
      if(destination==="landing"){
        await animateBootIntoLanding(action);
        // The FAQ scroll reveal must wait until the hero copy's entrance animation is complete.
        $("authStage").classList.remove("home-faq-waiting");
        initFaqScrollReveal();
      }else if(destination==="member"){
        await animateBootIntoMember(action);
      }else{
        action();
      }
      return;
    }
    action();
  }finally{
    // Start card reveal only after the initial route and its logo transition settle.
    document.dispatchEvent(new Event("qd58:initial-boot-complete"));
  }
}

function initFaqScrollReveal(){
  if(initFaqScrollReveal.done)return;
  initFaqScrollReveal.done=true;
  const section=document.querySelector(".home-faq");
  const heading=document.querySelector(".home-faq-heading");
  const cards=[...document.querySelectorAll(".home-faq-card")];
  const targets=[...(section?[section]:[]),...(heading?[heading]:[]),...cards];
  let completionAnnounced=false;

  const announceRevealComplete=()=>{
    if(completionAnnounced)return;
    completionAnnounced=true;
    const reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const toMs=value=>{
      const number=Number.parseFloat(value)||0;
      return value.trim().endsWith("ms")?number:number*1000;
    };
    const transitionTime=style=>{
      const durations=style.transitionDuration.split(",").map(toMs);
      const delays=style.transitionDelay.split(",").map(toMs);
      return Math.max(0,...durations.map((duration,index)=>duration+(delays[index%delays.length]||0)));
    };
    const styles=[
      ...(section?[getComputedStyle(section,"::before")]:[]),
      ...targets.map(target=>getComputedStyle(target))
    ];
    const waitMs=reduce?0:Math.max(0,...styles.map(transitionTime))+45;
    window.setTimeout(()=>document.dispatchEvent(new Event("qd58:home-faq-reveal-complete")),waitMs);
  };

  const revealAll=()=>{
    targets.forEach(target=>{
      target.classList.remove("reveal-pending");
      target.classList.add("is-revealed");
    });
    announceRevealComplete();
  };
  const reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if(!targets.length){
    announceRevealComplete();
    return;
  }
  if(reduce||typeof IntersectionObserver!=="function"){
    revealAll();
    return;
  }

  targets.forEach(target=>target.classList.add("reveal-pending"));
  const trigger=section||targets[0];
  const observer=new IntersectionObserver(entries=>{
    if(!entries.some(entry=>entry.isIntersecting))return;
    revealAll();
    observer.disconnect();
  },{threshold:.12,rootMargin:"0px 0px -5% 0px"});
  observer.observe(trigger);
}
const phoneOK=p=>/^1[3-9]\d{9}$/.test(p);
async function call(path,data,options={}){
  const timeoutMs=Number(options.timeoutMs)||0;
  const controller=timeoutMs>0?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
  try{
    const r=await fetch(API+path,{method:data?"POST":"GET",credentials:"include",headers:data?{"Content-Type":"application/json"}:{},body:data?JSON.stringify(data):undefined,signal:controller?controller.signal:undefined,cache:"no-store"});
    let d={};try{d=await r.json()}catch{}
    if(!r.ok){const e=Error(d.error||"request_failed");e.details=d;e.status=r.status;throw e}
    return d;
  }catch(error){
    if(controller&&controller.signal.aborted){const timeout=Error("request_timeout");timeout.status=408;throw timeout}
    throw error;
  }finally{
    if(timer!==null)clearTimeout(timer);
  }
}
function msg(id,s,bad=false){$(id).textContent=s;$(id).classList.toggle("bad",bad)}
let modalScrollY=0,authModalCloseTimer=null,authModalCloseHandler=null;
function openAuthModal(){
  const modal=$("modal");
  if(modal.classList.contains("closing")){
    if(authModalCloseTimer!==null){window.clearTimeout(authModalCloseTimer);authModalCloseTimer=null;}
    const dialog=modal.querySelector(".dialog");
    if(dialog&&authModalCloseHandler)dialog.removeEventListener("animationend",authModalCloseHandler);
    authModalCloseHandler=null;
    modal.classList.remove("closing");
    modal.setAttribute("aria-hidden","false");
    [modal.querySelector(".shade"),dialog].filter(Boolean).forEach(element=>{
      element.style.animation="none";
      void element.offsetWidth;
      element.style.animation="";
    });
    return;
  }
  if(modal.classList.contains("show"))return;
  modalScrollY=window.scrollY||window.pageYOffset||0;
  const scrollbarWidth=Math.max(0,window.innerWidth-document.documentElement.clientWidth);
  document.documentElement.style.setProperty("--modal-scrollbar-width",`${scrollbarWidth}px`);
  document.documentElement.classList.add("modal-scroll-locked");
  document.body.style.setProperty("--modal-scroll-y",`-${modalScrollY}px`);
  document.body.classList.add("modal-scroll-locked");
  modal.classList.add("show");
  modal.setAttribute("aria-hidden","false");
}
function closeAuthModal(){
  const modal=$("modal");
  if(!modal.classList.contains("show")||modal.classList.contains("closing"))return;
  modal.setAttribute("aria-hidden","true");
  const dialog=modal.querySelector(".dialog");
  const finishClose=()=>{
    if(!modal.classList.contains("closing"))return;
    if(authModalCloseTimer!==null){window.clearTimeout(authModalCloseTimer);authModalCloseTimer=null;}
    if(dialog&&authModalCloseHandler)dialog.removeEventListener("animationend",authModalCloseHandler);
    authModalCloseHandler=null;
    modal.classList.remove("show","closing");
    document.body.classList.remove("modal-scroll-locked");
    document.documentElement.classList.remove("modal-scroll-locked");
    document.body.style.removeProperty("--modal-scroll-y");
    document.documentElement.style.removeProperty("--modal-scrollbar-width");
    window.scrollTo(0,modalScrollY);
  };
  if(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches){
    modal.classList.add("closing");
    finishClose();
    return;
  }
  modal.classList.add("closing");
  if(dialog){
    authModalCloseHandler=event=>{
      if(event.target!==dialog||event.animationName!=="auth-dialog-pop-out")return;
      finishClose();
    };
    dialog.addEventListener("animationend",authModalCloseHandler);
  }
  // Fallback for interrupted animations or browsers that omit animationend.
  authModalCloseTimer=window.setTimeout(finishClose,420);
}
let authViewResizeTimer=null,authViewResizeHandler=null;
function finishAuthViewResize(dialog){
  if(authViewResizeTimer!==null){window.clearTimeout(authViewResizeTimer);authViewResizeTimer=null}
  if(authViewResizeHandler){dialog.removeEventListener("transitionend",authViewResizeHandler);authViewResizeHandler=null}
  dialog.classList.remove("auth-view-resizing");
  dialog.style.removeProperty("height");
  dialog.style.removeProperty("overflow-y");
  dialog.querySelectorAll(".auth-form.auth-view-entering").forEach(form=>form.classList.remove("auth-view-entering"));
}
function setAuthView(v,{animate=false}={}){
  const modal=$("modal"),dialog=modal.querySelector(".dialog");
  const names=["login","register","reset","changePassword","deleteAccount","removeUniversity"];
  const forms=names.map(name=>$(name+"Form"));
  const target=$(v+"Form");
  const current=forms.find(form=>!form.hidden);
  if(!target)return;
  $("authTabs").hidden=v==="reset"||v==="changePassword"||v==="deleteAccount"||v==="removeUniversity";
  if(current===target)return;
  const shouldAnimate=animate&&!!current&&!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if(!shouldAnimate){
    finishAuthViewResize(dialog);
    forms.forEach(form=>{form.hidden=form!==target});
    dialog.scrollTop=0;
    return;
  }

  // Keep the live interpolated height when a user switches again mid-transition.
  const startHeight=dialog.getBoundingClientRect().height;
  if(authViewResizeTimer!==null){window.clearTimeout(authViewResizeTimer);authViewResizeTimer=null}
  if(authViewResizeHandler){dialog.removeEventListener("transitionend",authViewResizeHandler);authViewResizeHandler=null}
  dialog.classList.remove("auth-view-resizing");
  forms.forEach(form=>form.classList.remove("auth-view-entering"));
  dialog.style.height=startHeight+"px";
  dialog.style.overflowY="hidden";
  forms.forEach(form=>{form.hidden=form!==target});
  target.classList.add("auth-view-entering");
  dialog.scrollTop=0;

  // Measure the target at natural height while respecting the viewport max-height.
  dialog.style.height="auto";
  const targetHeight=dialog.getBoundingClientRect().height;
  dialog.style.height=startHeight+"px";
  void dialog.offsetHeight;

  const finish=()=>finishAuthViewResize(dialog);
  authViewResizeHandler=event=>{
    if(event.target!==dialog||event.propertyName!=="height")return;
    finish();
  };
  dialog.addEventListener("transitionend",authViewResizeHandler);
  dialog.classList.add("auth-view-resizing");
  window.requestAnimationFrame(()=>{dialog.style.height=targetHeight+"px"});
  // Fallback for equal heights or an interrupted transition.
  authViewResizeTimer=window.setTimeout(finish,520);
}
function auth(v="login"){
  const modal=$("modal");
  const animateView=modal.classList.contains("show")&&!modal.classList.contains("closing");
  openAuthModal();
  setAuthView(v,{animate:animateView});
  document.querySelectorAll("[data-auth]").forEach(b=>b.classList.toggle("active",b.dataset.auth===v));
  if(v==="register"||v==="reset"||v==="deleteAccount"||v==="removeUniversity")captcha(v);
}
function captcha(v){if(!window.turnstile||widgets[v]!==undefined)return;const target={register:"regCaptcha",reset:"resetCaptcha",deleteAccount:"deleteCaptcha",removeUniversity:"removeUniversityCaptcha"}[v];const action={register:"register",reset:"password_reset",deleteAccount:"account_delete",removeUniversity:"university_reset"}[v];widgets[v]=turnstile.render("#"+target,{sitekey:SITEKEY,theme:"auto",action,callback:t=>{tokens[v]=t;consumedTokens[v]=false;},"expired-callback":()=>{tokens[v]="";consumedTokens[v]=false;},"error-callback":()=>{tokens[v]="";consumedTokens[v]=false;}})}function resetCaptcha(v){if(window.turnstile&&widgets[v]!==undefined)turnstile.reset(widgets[v]);tokens[v]="";consumedTokens[v]=false}
function errorText(e){if(e.message==="consent_required")return "请先阅读隐私说明并勾选同意";if(e.message==="sms_not_configured")return "短信服务未配置完整：请检查 Worker 的 ALIBABA_ACCESS_KEY_ID、ALIBABA_ACCESS_KEY_SECRET、ALIBABA_SIGN_NAME 和 ALIBABA_TEMPLATE_CODE。";if(e.message==="rate_limit_secret_not_configured")return "短信安全限流配置缺失：Worker 需要 RATE_LIMIT_HMAC_SECRET（至少 32 位）。";if(e.message==="turnstile_failed")return "Cloudflare 验证未能被后端确认：请刷新页面重新验证；若持续出现，请检查 Worker 的 TURNSTILE_SECRET_KEY 是否对应当前站点。";if(e.message==="current_password_invalid")return "当前密码不正确，请重新输入";if(e.message==="same_password")return "新密码不能与当前密码相同";if(e.message==="password_change_conflict"||e.message==="password_reset_conflict")return "密码状态刚刚发生变化，请重新验证后再试";if(e.message==="weak_password")return "密码长度需要为 10–128 位";if(e.message==="unauthorized")return "登录状态已失效，请重新登录";if(e.message==="university_metadata_conflict")return "这所高校的地区或办学层次与已有资料不一致，请联系组织者核对";if(e.message==="university_catalog_selection_required")return "请从高校目录中选择一所已核验高校";if(e.message==="university_not_selectable")return "所选高校尚未核验或已停用，请重新搜索选择";if(e.message==="leader_transfer_required")return "你目前仍是有其他队员的队长，请先完成队长转让后再删除账号";if(e.message==="account_delete_conflict")return "账号状态刚刚发生变化，请重新登录后检查";if(e.message==="deletion_ledger_binding_missing")return "服务器未绑定账号删除台账 R2：请检查 Worker 的 DELETE_LEDGER Binding 并重新部署。";if(e.message==="account_delete_failed")return "服务器执行账号永久删除时发生内部错误。删除操作未能确认完成，请联系组织者并提供发生时间。";if(e.message==="account_archive_storage_unavailable")return "加密归档暂时不可用，账号尚未删除。请联系组织者检查备份 R2 和归档密钥。";if(e.message==="account_archive_key_invalid")return "加密归档主密钥格式无效。请检查 Worker Secret BACKUP_MASTER_KEY_V1：必须是 64 位十六进制或可解码为 32 字节的 Base64，并与 GitHub Actions 备份密钥完全一致。";if(e.message==="account_archive_schema_unavailable")return "账号删除保护结构尚未就绪。请联系组织者确认生产 D1 已应用 Migration 0020。";if(e.message==="account_archive_too_large")return "该账号关联的历史资料过多，暂时无法完成安全归档。请联系组织者处理。";if(e.message==="account_archive_conflict")return "上一次删除未完成后，账号资料又发生了变化。为防止遗漏备份，系统已停止删除，请联系组织者处理。";if(e.message==="sms_provider_error")return "短信平台未能核验验证码，请检查验证码是否正确，或稍后重新获取。";if(e.message==="deletion_ledger_unavailable")return "账号删除安全台账 R2 写入或读取失败。服务器日志已记录故障阶段，请联系组织者核查 Worker。";if(e.message==="rate_limited"){const scope=e.details?.limitScope;if(scope==="phone_daily")return "本手机号今日短信额度已用完，请在倒计时结束后重试";if(scope==="ip_hourly")return "当前网络短信请求过于频繁，请稍后重试";if(scope==="cooldown")return "发送间隔不足，请稍后重试";return "操作过于频繁，请稍后再试"}return ({invalid_credentials:"手机号或密码错误",invalid_phone:"手机号格式不正确",invalid_code:"验证码错误或已过期",rate_limited:"操作过于频繁，请稍后再试",turnstile_failed:"人机验证未通过",phone_already_registered:"该手机号已有账号，请直接登录；如忘记密码，请使用“忘记密码”"})[e.message]||"暂时无法完成操作，请稍后重试"}
function formatWait(seconds){const n=Math.max(0,Math.ceil(Number(seconds)||0));if(n<60)return n+"秒后重试";if(n<3600)return Math.ceil(n/60)+"分钟后重试";const days=Math.floor(n/86400),hours=Math.floor((n%86400)/3600),minutes=Math.ceil((n%3600)/60);if(days)return days+"天"+(hours?hours+"小时":"")+"后重试";return hours+"小时"+(minutes?minutes+"分钟":"")+"后重试"}function cooldown(b,seconds=60){const end=Date.now()+Math.max(1,Number(seconds)||60)*1000;b.dataset.buttonKeepDisabled="true";b.disabled=true;const tick=()=>{const n=Math.max(0,Math.ceil((end-Date.now())/1000));b.textContent=n?formatWait(n):"获取验证码";if(n)setTimeout(tick,n>=3600?60000:n>=60?1000:500);else{b.disabled=false;delete b.dataset.buttonKeepDisabled}};tick()}
const codeSendConfig={
  register:{phoneField:"regPhone",button:"regSend",msg:"regMsg",path:"/auth/register/request-code",consentField:"accountConsent",accountPhone:false},
  reset:{phoneField:"resetPhone",button:"resetSend",msg:"resetMsg",path:"/auth/password/request-code",accountPhone:false},
  deleteAccount:{button:"deleteSend",msg:"deleteMsg",path:"/account/delete/request-code",accountPhone:true},
  removeUniversity:{button:"removeUniversitySend",msg:"removeUniversityMsg",path:"/profile/reset/request-code",accountPhone:true}
};
async function sendCode(v){
  const cfg=codeSendConfig[v];
  if(!cfg)return;
  const b=$(cfg.button),m=$(cfg.msg);
  if(b.disabled)return;
  const p=cfg.accountPhone?"":$(cfg.phoneField).value.trim();
  if(v==="register"&&!$(cfg.consentField).checked)return msg(m,"请先阅读隐私说明并勾选同意",true);
  if(!cfg.accountPhone&&!phoneOK(p))return msg(m,"请输入正确的 11 位手机号",true);
  if(!tokens[v]){
    if(consumedTokens[v]){resetCaptcha(v);return msg(m,"上一次人机验证已使用，请重新完成验证。",true)}
    return msg(m,"请先完成 Cloudflare 人机验证",true);
  }
  b.disabled=true;b.textContent="正在发送…";let cooling=false;
  try{
    const payload=cfg.accountPhone?{turnstileToken:tokens[v]}:{phone:p,turnstileToken:tokens[v],accountConsent:v==="register"?$(cfg.consentField).checked:undefined};
    await call(cfg.path,payload);
    msg(m,cfg.accountPhone?"验证码已发送至当前账号绑定手机号。":"请求已受理。若手机号符合当前操作条件，验证码会发送；如果未收到，请检查号码或稍后重试。");
    tokens[v]="";consumedTokens[v]=true;cooldown(b,60);cooling=true;
  }catch(e){
    msg(m,errorText(e),true);const details=e.details||{};
    if(details.refreshTurnstile===true||!details.error)resetCaptcha(v);
    if(e.message==="rate_limited"){cooldown(b,details.retryAfter||60);cooling=true}
  }finally{if(!cooling){b.disabled=false;b.textContent="获取验证码"}}
}
const universityCategories={mainland:"中国内地本科高校",hmt:"港澳台高校",overseas:"海外高校",military:"军事院校"};
let universitySearchTimer=null,universitySearchSequence=0,universityResults=[],selectedUniversity=null;
let profileReferenceData=null,profileReferencePromise=null;
async function loadProfileReferenceData(){
  if(profileReferenceData)return profileReferenceData;
  if(!profileReferencePromise)profileReferencePromise=Promise.all([
    "mainland-universities.json","hmt-universities.json","major-disciplines.json","admission-types.json"
  ].map(async name=>{
    const response=await fetch("data/profile-sources/"+name,{cache:"force-cache"});
    if(!response.ok)throw new Error("reference_data_load_failed");
    return response.json();
  })).then(([mainland,hmt,majors,admissions])=>{
    if(!Array.isArray(mainland.universities)||!Array.isArray(hmt.universities)||!Array.isArray(majors.categories)||!Array.isArray(admissions.categories))throw new Error("reference_data_invalid");
    profileReferenceData={mainland,hmt,majors,admissions};
    return profileReferenceData;
  });
  return profileReferencePromise;
}
function normalizeSearch(value){return String(value||"").normalize("NFKC").replace(/[\\s\\p{P}\\p{S}]+/gu,"").toLowerCase()}
function selectUniversityCategory(category){
  if(!universityCategories[category]||categoryLocked)return;
  universitySearchSequence++;clearTimeout(universitySearchTimer);
  selectedUniversity=null;universityResults=[];
  $("universityCategoryValue").value=category;
  $("universityCategoryField").value=category;
  $("profileUniversityId").value="";
  $("universityCatalogId").value="";
  $("universityName").value="";
  $("selectedUniversityName").textContent="尚未选择高校";
  $("clearSelectedUniversity").hidden=true;$("continueToDetails").hidden=true;
  $("universitySelectionMsg").textContent=category==="overseas"?"海外高校由你自行填写，提交后进入审核。":"请从项目内高校目录中选择。";
  $("universitySearch").value="";
  $("universitySearchResults").innerHTML="";
  $("campusSelectionWrap").hidden=true;
  $("campusSelect").required=false;
  $("campusSelect").innerHTML='<option value="">请先选择高校</option>';
  $("militaryInfoWrap").hidden=category!=="military";
  $("selectedUniversityPanel").hidden=category==="military";
  $("catalogSearchWrap").hidden=category==="overseas"||category==="military";
  $("overseasUniversityWrap").hidden=category!=="overseas";
  $("admissionFields").hidden=category!=="mainland";
  $("admissionCategoryId").required=category==="mainland";
  $("overseasUniversityName").value="";
  $("profileProvince").value=category==="overseas"?"海外":"";
  $("profileCity").value="";
  document.querySelectorAll("[data-university-category]").forEach(button=>button.classList.toggle("selected",button.dataset.universityCategory===category));
  $("universityNext").innerHTML=category==="military"?'下一步：查看联络说明 <span>→</span>':"下一步：搜索高校 <span>→</span>";
  $("universityNext").disabled=false;
  $("selectedUniversityType").textContent=universityCategories[category];
}
function showUniversityCategoryStep(){
  if(categoryLocked)return;
  universitySearchSequence++;clearTimeout(universitySearchTimer);
  $("universityTypeStep").hidden=false;
  $("universityDetailsStep").hidden=true;
  syncProfileStageActions();
}
async function openUniversityDetails(){
  const category=$("universityCategoryValue").value;
  if(!universityCategories[category])return msg("universityCategoryMsg","请先选择高校类别",true);
  $("universityTypeStep").hidden=true;
  $("universityDetailsStep").hidden=false;
  syncProfileStageActions();
  $("selectedUniversityType").textContent=universityCategories[category];
  $("universityBack").hidden=categoryLocked;
  $("universitySearch").disabled=categoryLocked;
  $("militaryInfoWrap").hidden=category!=="military";
  $("selectedUniversityPanel").hidden=category==="military";
  $("catalogSearchWrap").hidden=category==="overseas"||category==="military";
  $("overseasUniversityWrap").hidden=category!=="overseas";
  $("admissionFields").hidden=category!=="mainland";
  $("admissionCategoryId").required=category==="mainland";
  try{
    const refs=await loadProfileReferenceData();
    populateMajorDisciplines(refs,selectedUniversity?.tags||[]);
    populateAdmissionCategories(refs);
    if(category!=="overseas"&&!categoryLocked)searchUniversities();
  }catch(error){
    $("universitySearchResults").innerHTML='<p class="university-search-empty">高校数据文件加载失败，请检查 Pages 中 data/profile-sources/ 目录。</p>';
    msg("profileMsg","登记数据暂时无法加载，请刷新页面后重试。",true);
  }
}
const UNIVERSITY_DISPLAY_TAG_LABELS=Object.freeze({
  public:"公办",
  private:"民办",
  sino:"中外合作办学",
  sino_foreign_cooperation:"中外合作办学",
  sino_foreign_cooperative:"中外合作办学",
  cooperative:"合作办学",
  project_985:"985工程",
  project_211:"211工程",
  double_first_class:"双一流"
});
function universityDisplayTags(item){
  return [...new Set((Array.isArray(item?.tags)?item.tags:[]).map(tag=>UNIVERSITY_DISPLAY_TAG_LABELS[tag]).filter(Boolean))];
}
function renderUniversitySearchResults(rows){
  const container=$("universitySearchResults");
  if(!rows.length){
    container.innerHTML='<p class="university-search-empty">没有找到匹配高校，请检查名称或换一个关键词。</p>';
    return;
  }
  container.innerHTML=rows.map((item,index)=>{
    const location=item._category==="mainland"?[item.province_or_state,item.city].filter(Boolean).join(" · "):(item.region||"");
    const tags=universityDisplayTags(item);
    const tagMarkup=tags.length?'<span class="university-result-tags" aria-label="高校属性标签">'+tags.map(tag=>'<span class="university-tag-chip">'+safe(tag)+'</span>').join("")+'</span>':"";
    const locationMarkup=location?'<small>'+safe(location)+'</small>':"";
    return '<button type="button" class="university-result" data-university-index="'+index+'"><span><strong>'+safe(item.name)+'</strong>'+locationMarkup+tagMarkup+'</span><span class="university-result-action">选择</span></button>';
  }).join("");
}
async function searchUniversities(){
  const category=$("universityCategoryValue").value;
  if(!["mainland","hmt"].includes(category))return;
  const query=$("universitySearch").value.trim();
  if(!query){
    $("universitySearchResults").innerHTML='<p class="university-search-empty">输入学校名称开始搜索。内地目录含在用异地校区和境外校区信息。</p>';
    universityResults=[];
    return;
  }
  const sequence=++universitySearchSequence;
  try{
    const refs=await loadProfileReferenceData();
    if(sequence!==universitySearchSequence)return;
    const source=category==="mainland"?refs.mainland.universities:refs.hmt.universities;
    const q=normalizeSearch(query);
    const rows=source.filter(item=>{
      const candidates=[item.name,item.id,item.province_or_state,item.city,item.region,...(item.aliases||[])];
      return candidates.some(value=>normalizeSearch(value).includes(q));
    }).map(item=>({...item,_category:category}));
    rows.sort((a,b)=>{
      const an=normalizeSearch(a.name),bn=normalizeSearch(b.name);
      return Number(!an.startsWith(q))-Number(!bn.startsWith(q))||a.name.localeCompare(b.name,"zh-CN");
    });
    universityResults=rows.slice(0,30);
    renderUniversitySearchResults(universityResults);
  }catch(error){
    if(sequence!==universitySearchSequence)return;
    $("universitySearchResults").innerHTML='<p class="university-search-empty">高校数据加载失败，请刷新页面后重试。</p>';
  }
}
function campusesFor(item){
  const campuses=[];
  for(const campus of item?.campuses||[]){
    campuses.push({id:campus.campus_id,name:"主校区",tag:campus.tag||"主校区",country:item.country||"中国",province:campus.province_or_state||item.province_or_state||"",city:campus.city||item.city||""});
    for(const branch of campus.branches||[])if((branch.status||"active")==="active")campuses.push({id:branch.campus_id,name:branch.name||"校区",tag:branch.tag||"异地校区",country:branch.country||"中国",province:branch.province_or_state||"",city:branch.city||""});
  }
  return campuses;
}
function updateCampusFromSelection(){
  if(!selectedUniversity)return;
  const campus=campusesFor(selectedUniversity).find(item=>item.id===$("campusSelect").value);
  if(!campus)return;
  $("campusName").value=campus.name;
  $("campusTag").value=campus.tag;
  const region=campus.country&&campus.country!=="中国"?[campus.country,campus.province].filter(Boolean).join(" · "):(campus.province||"");
  $("profileProvince").value=region;
  $("profileCity").value=campus.city||"";
  $("universitySelectionMsg").textContent="已选择 "+campus.name+" · "+[region,campus.city].filter(Boolean).join(" · ")+"。同一所大学所有校区属于同一团队。";
}
function populateCampusOptions(item,selectedId=""){
  const campuses=campusesFor(item);
  $("campusSelectionWrap").hidden=false;
  $("campusSelect").required=true;
  $("campusSelect").innerHTML='<option value="">请选择就读校区</option>'+campuses.map(c=>{
    const region=c.country&&c.country!=="中国"?[c.country,c.province].filter(Boolean).join(" · "):(c.province||"");
    const label=c.name+"（"+[c.tag,region,c.city].filter(Boolean).join(" · ")+"）";
    return '<option value="'+safe(c.id)+'">'+safe(label)+'</option>';
  }).join("");
  $("campusSelect").value=selectedId||campuses[0]?.id||"";
  updateCampusFromSelection();
}
function selectUniversity(item,selectedCampusId=""){
  if(!item||!item.id)return;
  universitySearchSequence++;clearTimeout(universitySearchTimer);
  selectedUniversity=item;
  const category=item._category||$("universityCategoryValue").value;
  $("clearSelectedUniversity").hidden=false;$("continueToDetails").hidden=false;
  $("profileUniversityId").value=item.id;
  $("universityCatalogId").value="";
  $("universityName").value=item.name;
  $("universityCategoryValue").value=category;
  $("universityCategoryField").value=category;
  $("selectedUniversityName").textContent=item.name;
  $("universitySearchResults").innerHTML="";
  if(category==="mainland"){
    $("campusHelp").textContent="主校区及异地校区均属于 "+item.name+" 的同一支团队，不会按校区拆分。";
    populateCampusOptions(item,selectedCampusId);
    populateMajorDisciplines(profileReferenceData,item.tags||[]);
    $("admissionFields").hidden=false;
    $("admissionCategoryId").required=true;
  }else{
    $("campusSelectionWrap").hidden=true;
    $("campusSelect").required=false;
    $("campusSelect").value="";
    $("campusName").value="";
    $("campusTag").value="";
    $("profileProvince").value=item.region||"";
    $("profileCity").value=item.city||"";
    $("universitySelectionMsg").textContent="已选择 "+item.name+" · "+[item.region,item.city].filter(Boolean).join(" · ");
    $("admissionFields").hidden=true;
    $("admissionCategoryId").required=false;
    populateMajorDisciplines(profileReferenceData,item.tags||[]);
  }
}
function clearSelectedUniversity(){
  $("removeUniversityCode").value="";
  msg("removeUniversityMsg","");
  auth("removeUniversity");
}
async function confirmClearUniversity(){
  const button=$("confirmRemoveUniversity");
  if(button.disabled)return;
  button.disabled=true;
  msg("removeUniversityMsg","正在移除…");
  try{
    await call("/profile/reset",{code:$("removeUniversityCode").value.trim()});
    closeAuthModal();
    categoryLocked=false;selectedUniversity=null;universityResults=[];universitySearchSequence++;clearTimeout(universitySearchTimer);
    $("profileUniversityId").value="";$("universityCatalogId").value="";$("universityName").value="";
    $("universityCategoryValue").value="";$("universityCategoryField").value="";
    $("selectedUniversityName").textContent="尚未选择高校";
    $("universitySelectionMsg").textContent="请重新选择高校类别和学校。";
    $("universitySearch").value="";$("universitySearch").disabled=false;
    $("universitySearchResults").innerHTML="";
    $("overseasUniversityName").value="";$("profileProvince").value="";$("profileCity").value="";
    $("campusSelectionWrap").hidden=true;$("campusSelect").required=false;$("campusSelect").value="";
    $("campusName").value="";$("campusTag").value="";
    $("admissionFields").hidden=true;$("admissionCategoryId").required=false;$("admissionCategoryId").value="";
    for(const id of ["name","highSchool","grade","gender","majorDisciplineCode","secondaryPhone","wechatId"]){
      const field=$("profile").elements[id];if(field)field.value="";
    }
    $("profile").elements.greeting.value="";
    $("profile").elements.highSchool.value="青岛五十八中";
    $("profile").elements.grade.value="大一";
    $("consent").checked=false;
    $("goDirectory").hidden=true;
    $("clearSelectedUniversity").hidden=true;$("continueToDetails").hidden=true;
    $("universityBack").hidden=false;
    document.querySelectorAll("[data-university-category]").forEach(item=>{item.classList.remove("selected");item.classList.remove("type-select-pop");});
    showUniversityCategoryStep();
    showRegistrationStep("university");
    msg("universityCategoryMsg","已清空原高校和个人登记资料。账号及历史组长转让记录已保留，请重新填写。");
  }catch(error){
    const message={
      team_leader_transfer_required:"你仍是原大学团队的组长，而且团队还有其他成员。请先完成组长转让，再移除高校。",
      leader_transfer_pending:"原团队仍有待处理的组长转让，请先处理该申请后再移除高校。",
      profile_reset_conflict:"资料状态刚刚发生变化，请刷新页面后重试。",
      invalid_code:"验证码错误或已过期，请重新获取。"
    };
    msg("removeUniversityMsg",message[error.message]||"移除失败，原资料没有清空。请稍后重试。",true);
  }finally{
    button.disabled=false;
  }
}
function populateMajorDisciplines(refs,tags=[]){
  if(!refs)return;
  const categories=refs.majors.categories.filter(item=>item.enabled!==false&&
    (item.code!=="11"||(tags||[]).includes("military_academy")));
  const current=$("majorDisciplineCode").value;
  $("majorDisciplineCode").innerHTML='<option value="">请选择专业大类</option>'+categories.map(item=>
    '<option value="'+safe(item.code)+'">'+safe(item.name)+'</option>'
  ).join("");
  if(categories.some(item=>item.code===current))$("majorDisciplineCode").value=current;
}
function populateAdmissionCategories(refs){
  const select=$("admissionCategoryId");
  const current=select.value;
  select.innerHTML='<option value="">请选择招生大类</option>'+refs.admissions.categories.map(item=>
    '<option value="'+safe(item.id)+'">'+safe(item.name)+'</option>'
  ).join("");
  if(refs.admissions.categories.some(item=>item.id===current))select.value=current;
}
function safe(s){return String(s||"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}
// Directory names are shown as "first character + *同学" (e.g. 吴*同学) so a
// classmate's full name is not exposed at a glance. Returns "" for empty input
// so callers can fall back to their own placeholder text.
function maskName(name){
  const text=String(name||"").trim();
  if(!text)return "";
  return Array.from(text)[0]+"*同学";
}
function showAuthStage(){
  const initialLandingBoot=document.body.classList.contains("session-checking");
  if(initialLandingBoot)$("authStage").classList.add("home-faq-waiting");
  document.body.classList.remove("session-checking");
  $("bootScreen").hidden=true;
  $("mainContent").hidden=false;
  $("authStage").hidden=false;
  $("appStage").hidden=true;
  $("pageFooter").hidden=true;
  $("changePassword").hidden=true;
  $("logout").hidden=true;
  // During the initial unauthenticated boot, finishInitialBoot releases the FAQ only
  // after the hero copy animation. Later visits (such as logging out) reveal normally.
  if(!initialLandingBoot)initFaqScrollReveal();
}
function setJourneyStep(step){
  document.querySelectorAll("[data-journey-step]").forEach(button=>{
    const active=button.dataset.journeyStep===step;
    button.classList.toggle("active",active);
    button.classList.toggle("btn",active);
    button.classList.toggle("ghost",!active);
    if(active)button.setAttribute("aria-current","step");
    else button.removeAttribute("aria-current");
    // The pop lives on its own class so clicking the step that is already
    // current replays it, the way the old entrance animation did.
    if(active){
      button.classList.remove("step-pop");
      void button.offsetWidth;
      button.classList.add("step-pop");
    }else{
      button.classList.remove("step-pop");
    }
  });
}
const journeyEntranceAnimations=new WeakMap();
// One definition of "the cards that make up a stage", used both for the way in
// and for the way out, so leaving and entering always move the same nodes.
function journeyStageNodes(step){
  const intro=(step==="directory"?$("groups"):$("join")).querySelector(".journey-section-intro");
  let stageNodes=[];
  if(step==="university"){
    stageNodes=[$("registrationUniversityPanel"),$("universityTypeActions"),$("universityDetailsActions")];
  }else if(step==="profile"){
    stageNodes=[$("registrationDetailsPanel"),$("profileStageActions")];
  }else if(step==="directory"){
    stageNodes=[
      document.querySelector("#groups > .directory-school"),
      $("teamSummary"),
      $("groupChatPanel"),
      $("directory"),
      $("donationModule")
    ];
  }
  // The emblem wall and the account block belong to every signed-in stage; they
  // were missing here, so they never faded out and never took part in the
  // entrance even though they sit in the middle of the page.
  const shared=[$("profileUniversityLogoWallSlot"),$("accountBottom")];
  const nodes=[intro,...stageNodes,...shared].filter((node,index,array)=>
    node instanceof Element&&array.indexOf(node)===index&&!node.hidden&&node.getBoundingClientRect().height>0
  );
  // Load strictly top to bottom, whatever the list order was.
  return nodes.sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
}
// Leaving a stage fades the cards out in place; the replacement stage then uses
// the same entrance as clicking the journey bar. Scrolling instead would wait
// for the new page to render and then jump upwards, which reads as a glitch.
// Stage changes return to the very top of the page, which keeps the journey bar
// in view. The move is instant, not smooth: scrolling after the new page has
// rendered is what showed the bottom of the page and then crawled back up.
function positionStageAtTop(){
  const current=window.scrollY||window.pageYOffset||0;
  if(current<=2)return;
  window.scrollTo({top:0,behavior:"auto"});
}
function fadeOutStage(step,swap){
  beginStageMotion();
  if(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches){swap();return;}
  const nodes=journeyStageNodes(step).filter(node=>typeof node.animate==="function");
  if(!nodes.length){swap();return;}
  const animations=nodes.map(node=>{
    const previous=journeyEntranceAnimations.get(node);
    if(previous)previous.cancel();
    return node.animate(
      [{opacity:1,transform:"translateY(0) scale(1)"},{opacity:0,transform:"translateY(8px) scale(.996)"}],
      {duration:140,easing:"cubic-bezier(.4,0,.6,1)",fill:"both"}
    );
  });
  let settled=false;
  const finish=()=>{
    if(settled)return;
    settled=true;
    animations.forEach(animation=>animation.cancel());
    swap();
  };
  Promise.all(animations.map(animation=>animation.finished.catch(()=>{}))).then(finish);
  window.setTimeout(finish,190);
}
// One stage transition owns the motion for its whole duration: while it runs,
// the emblem wall and any other self-contained card animation stay paused, and
// when it ends they are released again. Without this the wall's own 760ms reveal
// starts beside the stage entrance and the two fight over the same card.
let stageMotionReleaseTimer=null;
function beginStageMotion(){
  if(stageMotionReleaseTimer!==null){clearTimeout(stageMotionReleaseTimer);stageMotionReleaseTimer=null;}
  document.body.classList.add("stage-motion");
}
function endStageMotion(){
  if(!document.body.classList.contains("stage-motion"))return;
  document.body.classList.remove("stage-motion");
  document.dispatchEvent(new CustomEvent("qd58:stage-motion-end"));
}
function clearStageNodes(nodes){
  // Every arrival starts from the same cleared state: whatever is still moving
  // is stopped, and the scroll-reveal classes are stripped so a card cannot be
  // half-revealed from a previous visit.
  nodes.forEach(node=>{
    const previous=journeyEntranceAnimations.get(node);
    if(previous)previous.cancel();
    journeyEntranceAnimations.delete(node);
    node.getAnimations?.().forEach(animation=>{
      try{animation.cancel()}catch{}
    });
    node.classList.remove("card-reveal-item","card-reveal-pending","card-reveal-visible");
    node.style.removeProperty("opacity");
    node.style.removeProperty("transform");
  });
}
function replayJourneyEntrance(step){
  if(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches){
    clearStageNodes(journeyStageNodes(step));
    endStageMotion();
    return;
  }
  const targets=journeyStageNodes(step);
  clearStageNodes(targets);
  // The entrance is one fixed order, whether this is the first arrival or the
  // fifth, and whether it came from the journey bar or a step button: clear
  // everything, then cards already on screen rise in document order, and
  // anything further down is handed back to the scroll reveal.
  const viewportBottom=(window.innerHeight||document.documentElement.clientHeight)*0.9;
  const deferred=[];
  let lastIndex=-1;
  targets.forEach((target,index)=>{
    if(target.getBoundingClientRect().top>=viewportBottom){deferred.push(target);return;}
    lastIndex=index;
    // The scroll-reveal system also watches these panels; claim them here so a
    // pending reveal cannot start halfway through the stage entrance.
    target.classList.add("card-reveal-visible");
    const from={opacity:0,transform:"translateY(10px) scale(.99)"};
    // Three stops instead of one straight glide: it rises quickly, passes a
    // little high, and settles — shorter overall and less mechanical than a
    // single ease between two keyframes.
    const animation=target.animate(
      [from,{opacity:1,transform:"translateY(-2px) scale(1.003)",offset:.72},{opacity:1,transform:"translateY(0) scale(1)"}],
      {duration:500,delay:index===0?0:72*index,easing:"cubic-bezier(.3,.55,.4,1)",fill:"both"}
    );
    journeyEntranceAnimations.set(target,animation);
    animation.finished.then(()=>{
      if(journeyEntranceAnimations.get(target)!==animation)return;
      animation.cancel();
      journeyEntranceAnimations.delete(target);
    }).catch(()=>{});
  });
  window.cardMotion?.rearm?.(deferred);
  const finishDelay=lastIndex<0?0:(72*lastIndex+500);
  if(stageMotionReleaseTimer!==null)clearTimeout(stageMotionReleaseTimer);
  stageMotionReleaseTimer=window.setTimeout(()=>{stageMotionReleaseTimer=null;endStageMotion();},finishDelay);
}
function syncProfileStageActions(){
  const universityVisible=!$("registrationUniversityPanel").hidden;
  const profileVisible=!$("registrationDetailsPanel").hidden;
  const militaryCategory=$("universityCategoryValue").value==="military";
  $("universityTypeActions").hidden=!(universityVisible&&!$("universityTypeStep").hidden);
  $("universityDetailsActions").hidden=!(universityVisible&&!$("universityDetailsStep").hidden&&!militaryCategory);
  $("profileStageActions").hidden=!profileVisible;
}
function hasUniversitySelection(){
  const category=$("universityCategoryValue").value;
  return !!$("profileUniversityId").value || (category==="overseas"&&!!$("overseasUniversityName").value.trim()) ||
    (!!$("universityName").value.trim()&&!!$("universityCategoryField").value);
}
let currentJourneyStep=null,replayStageAfterSave=false;
function showRegistrationStep(step,{replay=false}={}){
  if(step==="directory"&&$("universityCategoryValue").value==="military"&&!hasUniversitySelection()){
    msg("universityCategoryMsg","军事院校无需查看同校同学，请查看联络说明并添加组织方负责人微信。",true);
    step="university";
  }
  if(step==="directory"&&!hasUniversitySelection()){
    msg("universityCategoryMsg","请先选择高校和校区，再查看同校同学。",true);
    step="university";
  }
  if(step==="profile"&&!hasUniversitySelection()){
    msg("universityCategoryMsg",$("universityCategoryValue").value==="military"?"军事院校无需填写个人资料，请查看联络说明并添加组织方负责人微信。":"请先选择高校和校区，再填写个人资料。",true);
    step="university";
  }
  // The directory stage owns its own gating, entrance and data load. Routing it
  // through the registration swap hid both panels and left step three as an
  // empty shell with the button lit.
  if(step==="directory")return showDirectoryStage({replay});
  const leaving=currentJourneyStep;
  const swap=()=>{
    $("join").hidden=false;$("groups").hidden=true;$("reviewPending").hidden=true;
    $("registrationUniversityPanel").hidden=step!=="university";
    $("registrationDetailsPanel").hidden=step!=="profile";
    syncProfileStageActions();
    // Move the crest wall with the panels before anything measures layout:
    // the entrance below reads viewport positions in this same tick, and the
    // wall module's observer would otherwise fire a microtask too late.
    window.qd58SyncWallPlacement?.();
    // Every path has to leave the bar in sync: the fade branch already did it at
    // click time, but validation fallbacks and the post-save hand-over come here
    // directly and used to be skipped, which left step one filled forever.
    if(currentJourneyStep!==step){setJourneyStep(step);currentJourneyStep=step;}
    if(replay){beginStageMotion();positionStageAtTop();replayJourneyEntrance(step);}
  };
  // The journey bar answers the click immediately, in parallel with the cards
  // fading out; only the incoming stage waits for the fade. Re-clicking the step
  // that is already current takes the same route, so every click leaves and
  // enters the same way instead of replaying the entrance over a static page.
  if(replay&&leaving){
    setJourneyStep(step);
    currentJourneyStep=step;
    fadeOutStage(leaving,swap);
  }else swap();
}
function showUniversityStage(){showRegistrationStep("university",{replay:true});}
function showProfileStage(){showRegistrationStep("profile",{replay:true});}
function showDirectoryStage({replay=false}={}){
  if($("goDirectory").hidden){
    msg("profileMsg","请先完成资料并保存，再进入同校同学页面。",true);
    showRegistrationStep(hasUniversitySelection()?"profile":"university",{replay:true});
    return;
  }
  const leaving=currentJourneyStep;
  const swap=()=>{
    $("join").hidden=true;$("groups").hidden=false;$("reviewPending").hidden=true;
    $("registrationUniversityPanel").hidden=true;
    $("registrationDetailsPanel").hidden=true;
    syncProfileStageActions();
    window.qd58SyncWallPlacement?.();
    if(currentJourneyStep!=="directory"){setJourneyStep("directory");currentJourneyStep="directory";}
    $("directorySchoolTitle").textContent=$("universityName").value.trim()||$("selectedUniversityName").textContent||"尚未填写高校";
    if(replay){beginStageMotion();positionStageAtTop();replayJourneyEntrance("directory");}
    return loadDirectory();
  };
  if(replay&&leaving){
    setJourneyStep("directory");
    currentJourneyStep="directory";
    fadeOutStage(leaving,swap);
  }else swap();
}
function showAppStage(profile={}){
  document.body.classList.remove("session-checking");$("bootScreen").hidden=true;$("mainContent").hidden=false;
  $("authStage").hidden=true;$("appStage").hidden=false;
  $("siteFooterTitle").textContent=document.title;
  $("pageFooter").hidden=false;
  $("changePassword").hidden=false;$("logout").hidden=false;$("accountBottom").hidden=false;$("gate").hidden=true;
  $("profile").hidden=false;
  const pending=profile.profileReviewStatus==="pending";
  $("reviewPending").hidden=!pending;
  $("journeySteps").hidden=pending;
  $("goDirectory").hidden=!(profile.university&&["mainland","hmt","sino_foreign","overseas"].includes(profile.universityCategory)&&!pending&&profile.consentGiven===true);
  if(pending){
    $("join").hidden=true;$("groups").hidden=true;
    $("reviewUniversityName").textContent=profile.overseasUniversityName||profile.university||"海外高校";
    msg("reviewMsg","审核完成后，刷新本页即可进入同校团队。");
    return;
  }
  // Inside a live session every hand-over is a stage change and takes the same
  // clear-then-load entrance; only the very first arrival stays still, because
  // that one is played by the crest flight instead.
  const handover=!!currentJourneyStep;
  if(profile.university&&profile.consentGiven===true&&!$("goDirectory").hidden){
    showDirectoryStage({replay:replayStageAfterSave||(handover&&currentJourneyStep!=="directory")});
    replayStageAfterSave=false;
  }else if(profile.university){
    showRegistrationStep("profile",{replay:handover&&currentJourneyStep!=="profile"});
  }else{
    showRegistrationStep("university",{replay:handover&&currentJourneyStep!=="university"});
  }
}
async function load({initial=false}={}){
  try{
    const d=await call("/profile",undefined,{timeoutMs:12000}),p=d.profile||{};
    await loadProfileReferenceData();
    for(const key of ["name","highSchool","grade","province","city","greeting","secondaryPhone","wechatId","gender","majorDisciplineCode"]) {
      const field=$("profile").elements[key];if(field)field.value=p[key]||(key==="highSchool"?"青岛五十八中":key==="grade"?"大一":"");
    }
    $("consent").checked=!!p.consentGiven;
    $("profilePhoneDisplay").value=p.phone||"";
    $("universityName").value=p.university||"";
    $("overseasUniversityName").value=p.overseasUniversityName||"";
    $("admissionCategoryId").value=p.admissionCategoryId||"";
    populateAdmissionCategories(profileReferenceData);
    $("admissionCategoryId").value=p.admissionCategoryId||"";
    categoryLocked=!!p.university||p.profileReviewStatus==="pending";
    if(p.profileReviewStatus==="pending"){
      $("universityCategoryValue").value="overseas";$("universityCategoryField").value="overseas";
      $("selectedUniversityName").textContent=p.overseasUniversityName||p.university||"审核中";
      $("universitySelectionMsg").textContent="资料已提交，等待组织者审核。";
      if(initial)await finishInitialBoot(()=>showAppStage(p),"none");
      else showAppStage(p);
      return;
    }
    if(p.profileUniversityId){
      categoryLocked=false;
      selectUniversityCategory(p.universityCategory);
      await openUniversityDetails();
      const rows=p.universityCategory==="mainland"?profileReferenceData.mainland.universities:profileReferenceData.hmt.universities;
      const source=rows.find(item=>item.id===p.profileUniversityId);
      if(source){
        selectUniversity({...source,_category:p.universityCategory},p.campusId||"");
        $("majorDisciplineCode").value=p.majorDisciplineCode||"";
        $("profileUniversityId").value=p.profileUniversityId;
        $("universityName").value=source.name;
        $("universityCategoryValue").value=p.universityCategory;
        $("universityCategoryField").value=p.universityCategory;
        $("campusSelect").disabled=false;
        if(p.campusId&&p.universityCategory==="mainland")$("campusSelect").value=p.campusId;
        if(p.universityCategory==="mainland")updateCampusFromSelection();
      }
      categoryLocked=true;
      $("universitySearch").disabled=true;$("universityBack").hidden=true;
    }else if(p.university){
      // Keep pre-catalog and legacy profiles readable without silently changing their school.
      categoryLocked=true;
      const category=universityCategories[p.universityCategory]?p.universityCategory:"mainland";
      $("universityCategoryValue").value=category;$("universityCategoryField").value=category;
      $("universityTypeStep").hidden=true;$("universityDetailsStep").hidden=false;
      $("catalogSearchWrap").hidden=true;$("overseasUniversityWrap").hidden=category!=="overseas";
      $("selectedUniversityType").textContent=universityCategories[category];
      $("selectedUniversityName").textContent=p.university;
      $("universityName").value=p.university;
      $("profileUniversityId").value="";
      $("universityCatalogId").value=p.universityCatalogId||"";
      $("universitySelectionMsg").textContent="这是已登记的高校。如需更改，请先移除所选高校再重新选择。";
      $("universityBack").hidden=true;$("clearSelectedUniversity").hidden=false;$("continueToDetails").hidden=false;
      $("admissionFields").hidden=category!=="mainland";
      let legacyTags=[];try{legacyTags=JSON.parse(p.projectTags||"[]");if(!Array.isArray(legacyTags))legacyTags=[];}catch{}
      populateMajorDisciplines(profileReferenceData,legacyTags);
      $("majorDisciplineCode").value=p.majorDisciplineCode||"";
    }else{
      categoryLocked=false;
      showUniversityCategoryStep();
      $("universityBack").hidden=false;
      $("catalogSearchWrap").hidden=false;$("overseasUniversityWrap").hidden=true;
    }
    if(initial)await finishInitialBoot(()=>showAppStage(p),"member");
    else showAppStage(p);
  }catch(error){
    if(error.message==="unauthorized"){
      if(initial)await finishInitialBoot(showAuthStage,"landing");
      else showAuthStage();
      return;
    }
    console.warn(error);
    const showError=()=>{
      document.body.classList.remove("session-checking");
      $("bootError").textContent=error.message==="request_timeout"
        ?"服务器在 12 秒内没有响应，请检查 API 服务或网络后重试。"
        :"暂时无法确认登录状态或加载高校数据，请检查网络后重试。";
      $("bootError").hidden=false;
      $("retrySession").hidden=false;
    };
    if(initial)await finishInitialBoot(showError);
    else showError();
  }
}
function renderDonationList(items){
  const container=$("donationListRows");
  const summary=$("donationListSummary");
  if(!container||!summary)return;
  const rows=Array.isArray(items)?items:[];
  summary.textContent=rows.length+" 位支持者";
  if(!rows.length){
    container.innerHTML='<p class="donation-list-empty">赞助名单正在整理中。感谢每一位愿意支持本项目的校友。</p>';
    return;
  }
  container.innerHTML=rows.map((item,index)=>{
    const cents=Number(item.amountCents)||0;
    const amount=(cents/100).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
    return '<article class="donation-list-row"><span class="donation-list-rank">'+String(index+1).padStart(2,"0")+'</span><strong>'+safe(item.nickname||"匿名校友")+'</strong><span class="donation-list-amount">¥ '+amount+'</span></article>';
  }).join("");
}
async function loadDirectory(){
  $("directoryMsg").textContent="";
  $("directoryCount").textContent="正在加载同学资料…";
  try{
    const [data,transferData,groupChatData,donationData]=await Promise.all([
      call("/directory"),
      call("/teams/transfers").catch(error=>({transfers:[],transferError:error.message})),
      call("/group-chat/status").catch(error=>({error:error.message})),
      call("/donations").catch(error=>({items:[]}))
    ]);
    directory={...data,transfers:transferData.transfers||[],transferError:transferData.transferError||"",groupChat:groupChatData};
    renderDonationList(donationData.items||[]);
    render();
    await renderGroupChat();
  }catch(error){
    $("directoryCount").textContent="暂时无法加载";
    $("directoryMsg").textContent=error.message==="unauthorized"?"登录状态已失效，请重新登录。":error.message==="consent_required"?"请先返回高校资料页，阅读并勾选新版隐私说明，然后保存资料，再查看同校通讯录。":"同学资料加载失败，请稍后重试。";
    if(error.message==="unauthorized")showAuthStage();
  }
}
let groupChatObjectUrl="";
async function renderGroupChat(){
  const panel=$("groupChatPanel"),state=directory?.groupChat||{};
  panel.hidden=false;
  $("groupChatQrImage").hidden=true;
  $("groupChatQrPlaceholder").hidden=false;
  $("confirmGroupChat").hidden=true;
  if(state.error){
    $("groupChatRegionTitle").textContent="省份群聊";
    $("groupChatStatusBadge").textContent="暂不可用";
    $("groupChatStatusText").textContent=state.error==="group_chat_university_required"?"请先完成高校登记后查看对应群聊。":"群聊信息暂时无法加载，请稍后刷新页面。";
    return;
  }
  $("groupChatRegionTitle").textContent=(state.regionLabel||"所在地区")+"群聊";
  $("groupChatRuleNote").textContent=state.mappingRule||"内地按高校校本部所在省份分组，不按本人就读的异地校区分组。港澳台统一使用港澳台群，海外统一使用海外群。";
  if(!state.configured){
    $("groupChatStatusBadge").textContent="二维码待上传";
    $("groupChatStatusText").textContent="管理员尚未上传"+(state.regionLabel||"该地区")+"的群聊二维码。";
    return;
  }
  $("groupChatQrPlaceholder").textContent="正在加载群聊二维码…";
  try{
    const response=await fetch(API+"/group-chat/qr-image",{credentials:"include",cache:"no-store"});
    if(!response.ok)throw new Error("group_qr_image_unavailable");
    const blob=await response.blob();
    if(groupChatObjectUrl)URL.revokeObjectURL(groupChatObjectUrl);
    groupChatObjectUrl=URL.createObjectURL(blob);
    $("groupChatQrImage").src=groupChatObjectUrl;
    $("groupChatQrImage").alt=state.regionLabel+"群聊二维码";
    $("groupChatQrImage").hidden=false;
    $("groupChatQrPlaceholder").hidden=true;
    if(state.confirmed){
      $("groupChatStatusBadge").textContent="已确认加入";
      $("groupChatStatusText").textContent="你已于 "+formatLocalTime(state.confirmedAt)+" 确认加入该地区群聊。";
    }else{
      $("groupChatStatusBadge").textContent="待确认";
      $("groupChatStatusText").textContent="请使用微信扫描上方二维码加入群聊，完成后点击下方按钮。";
      $("confirmGroupChat").hidden=false;
      $("confirmGroupChat").disabled=false;
      $("confirmGroupChat").textContent="确认已加入群聊";
    }
  }catch(error){
    $("groupChatQrPlaceholder").hidden=false;
    $("groupChatQrPlaceholder").textContent="二维码加载失败，请刷新页面重试。";
    $("groupChatStatusText").textContent="无法读取群聊二维码。";
  }
}
$("confirmGroupChat").onclick=async()=>{
  const button=$("confirmGroupChat");
  button.disabled=true;
  button.textContent="正在保存确认状态…";
  try{
    await call("/group-chat/confirm",{});
    directory.groupChat=await call("/group-chat/status");
    await renderGroupChat();
  }catch(error){
    button.disabled=false;
    button.textContent="确认已加入群聊";
    $("groupChatStatusText").textContent=error.message==="group_qr_not_configured"?"管理员尚未上传该地区二维码。":"确认状态保存失败，请稍后重试。";
  }
};
function transferStatusLabel(status){
  return ({pending:"等待对方处理",accepted:"已完成转让",rejected:"对方已拒绝",expired:"已过期"})[status]||"状态未知";
}
function renderTransfers(){
  const team=directory?.team,items=directory?.transfers||[];
  $("teamSummary").hidden=!team;
  $("transferInbox").hidden=!items.length;
  if(team){
    $("teamLeaderName").textContent=maskName(team.leaderName)||"暂未指定";
    $("teamLeaderGrade").textContent=team.leaderGrade||"";
    $("teamMemberCount").textContent=String(team.memberCount||0);
    $("teamMyRole").textContent=team.isLeader?"组长":"队员";
    $("leaderTransferPanel").hidden=!team.isLeader;
    const targets=directory.members||[];
    $("transferTarget").innerHTML='<option value="">请选择团队成员</option>'+targets.map(member=>'<option value="'+safe(member.id)+'">'+safe(maskName(member.name)||"同学")+' · '+safe(member.grade||"年级未填写")+'</option>').join("");
    $("transferSubmit").disabled=!targets.length;
    if(team.isLeader&&!targets.length)msg("leaderTransferMsg","团队暂时没有其他成员，暂不可转让。");
    else if(team.isLeader)msg("leaderTransferMsg","你当前是该校团队组长。选择一位队员即可发起转让。");
    else msg("teamSummaryMsg","你是该校团队成员。组长转让完成后，系统会自动更新身份。");
  }
  if(items.length){
    $("transferItems").innerHTML=items.map(item=>{
      const incoming=item.status==="pending"&&item.to_user_id===directory.currentUserId;
      const currentTeam=item.isCurrentTeam===true||Number(item.isCurrentTeam)===1;
      const canRespond=incoming&&currentTeam;
      const direction=incoming?"收到转让邀请":item.from_user_id===directory.currentUserId?"你发起的转让":"团队转让记录";
      const participants=safe(maskName(item.fromName)||"原组长")+" → "+safe(maskName(item.toName)||"原队员");
      const school=safe(item.university||"未知高校");
      const association=currentTeam?"当前团队":"历史团队";
      const stale=incoming&&!currentTeam&&item.status==="pending"?" · 已离开该校，不能再响应":"";
      const actions=canRespond
        ?'<div class="transfer-actions"><button type="button" class="btn" data-transfer-action="accept" data-transfer-id="'+safe(item.id)+'">接受</button><button type="button" class="ghost" data-transfer-action="reject" data-transfer-id="'+safe(item.id)+'">拒绝</button></div>'
        :"";
      return '<article class="transfer-record"><div><strong>'+participants+'</strong><small><b class="transfer-school">'+school+'</b> · '+association+' · '+safe(direction)+' · '+safe(transferStatusLabel(item.status))+stale+'</small></div><time>'+safe(item.created_at||"")+'</time>'+actions+'</article>';
    }).join("");
  }
}
function render(){
  if(!directory)return;
  const rows=directory.members||[];
  const q=$("search").value.trim().toLowerCase();
  const filtered=rows.filter(item=>[
    item.name,item.highSchool,item.grade,item.province,item.majorDisciplineCode,item.campusName,item.wechatId
  ].join(" ").toLowerCase().includes(q));
  $("directoryCount").textContent="共找到 "+rows.length+" 位同校同学";
  $("results").innerHTML=filtered.map(item=>{
    const phone=item.phone?String(item.phone).replace(/[^0-9+]/g,""):"";
    const second=item.secondaryPhone?String(item.secondaryPhone).replace(/[^0-9+]/g,""):"";
    const contacts=[];
    if(phone)contacts.push('<a class="contact-link" href="tel:'+safe(phone)+'">☎ '+safe(phone)+'</a>');
    if(second)contacts.push('<a class="contact-link" href="tel:'+safe(second)+'">备用电话：'+safe(second)+'</a>');
    if(item.wechatId)contacts.push('<span class="contact-link">微信：'+safe(item.wechatId)+'</span>');
    const contact=contacts.length?contacts.join(" · "):'<span class="contact-private">该同学尚未完成新版联系方式授权</span>';
    const campus=item.campusName?'<span>'+safe(item.campusName)+(item.campusTag?' · '+safe(item.campusTag):"")+'</span>':"";
    const majorName=profileReferenceData?.majors.categories.find(category=>category.code===item.majorDisciplineCode)?.name||"专业大类未填写";
    return '<article class="classmate-card panel"><div class="classmate-top"><span class="classmate-avatar">'+safe((item.name||"同").slice(0,1))+'</span><div><strong>'+safe(maskName(item.name)||"同学")+'</strong><small>'+safe(item.highSchool||"青岛五十八中")+'</small></div></div><div class="classmate-meta"><span>'+safe(item.grade||"年级未填写")+'</span><span>'+safe(item.province||"地区未填写")+'</span>'+campus+'<span>'+safe(majorName)+'</span></div><div class="classmate-contact">'+contact+'</div></article>';
  }).join("")||'<div class="directory-empty"><strong>暂时没有找到同学</strong><p>'+(q?"试试其他关键词，或清空搜索条件。":"同校同学登记后会显示在这里。")+'</p></div>';
  renderTransfers();
}
$("leaderTransferForm").onsubmit=async event=>{
  event.preventDefault();
  const targetId=$("transferTarget").value;
  if(!targetId)return msg("leaderTransferMsg","请先选择一位团队成员。",true);
  $("transferSubmit").disabled=true;msg("leaderTransferMsg","正在提交转让邀请…");
  try{
    await call("/teams/transfer",{toUserId:targetId});
    msg("leaderTransferMsg","转让邀请已发出。对方接受前，你仍然是组长。");
    await loadDirectory();
  }catch(error){
    const labels={not_team_leader:"你当前不是团队组长。",transfer_target_not_in_team:"所选成员不属于当前团队。",transfer_conflict_or_pending_exists:"团队已有待处理的转让邀请，请先完成后再发起。"};
    msg("leaderTransferMsg",labels[error.message]||"转让申请失败，请稍后重试。",true);
  }finally{$("transferSubmit").disabled=false;}
};
$("transferItems").addEventListener("click",async event=>{
  const button=event.target.closest("[data-transfer-action]");
  if(!button)return;
  const feedback=window.ButtonFeedback?.start(button);
  if(!feedback)return;
  const action=button.dataset.transferAction,id=button.dataset.transferId;
  try{
    await call("/teams/transfer/"+encodeURIComponent(id)+"/"+action,{});
    await loadDirectory();
    msg("teamSummaryMsg",action==="accept"?"你已接受组长转让，团队组长身份已更新。":"你已拒绝组长转让。");
  }catch(error){
    const labels={transfer_expired:"该邀请已过期。",transfer_state_conflict:"该邀请状态已变化，请刷新列表。",transfer_forbidden:"你无权处理这条邀请。",transfer_school_mismatch:"这条转让记录属于以前的高校，不能在当前高校处理。"};
    msg("teamSummaryMsg",labels[error.message]||"处理转让邀请失败，请刷新后重试。",true);
  }finally{button.disabled=false;await feedback();}
});
document.querySelectorAll("[data-close]").forEach(x=>x.onclick=()=>closeAuthModal());
document.querySelectorAll("[data-university-category]").forEach(b=>b.onclick=()=>{
  if(categoryLocked)return;
  selectUniversityCategory(b.dataset.universityCategory);
  // The pop lives on its own class so clicking the same card again replays it,
  // the way the journey step bar does.
  document.querySelectorAll("[data-university-category]").forEach(card=>card.classList.remove("type-select-pop"));
  void b.offsetWidth;
  b.classList.add("type-select-pop");
  msg("universityCategoryMsg","已选择："+universityCategories[b.dataset.universityCategory]);
});
$("universityNext").onclick=()=>openUniversityDetails();
$("universityBack").onclick=showUniversityCategoryStep;

$("campusSelect").onchange=updateCampusFromSelection;
$("admissionCategoryId").onchange=()=>{};
$("overseasUniversityName").oninput=()=>{
  const value=$("overseasUniversityName").value.trim();
  $("universityName").value=value;
  $("selectedUniversityName").textContent=value||"尚未填写海外高校";
  $("universitySelectionMsg").textContent=value?"已填写海外高校名称，提交后进入审核。":"请填写目前就读的海外大学名称。";
  $("clearSelectedUniversity").hidden=!value;
  $("continueToDetails").hidden=!value;
};
$("reviewRefresh").onclick=async()=>{$("reviewRefresh").disabled=true;msg("reviewMsg","正在查询审核状态…");await load();$("reviewRefresh").disabled=false;};

$("universitySearch").addEventListener("input",()=>{
  clearTimeout(universitySearchTimer);
  universitySearchTimer=setTimeout(searchUniversities,250);
});
$("universitySearchResults").addEventListener("click",event=>{
  const button=event.target.closest("[data-university-index]");
  if(!button)return;
  const item=universityResults[Number(button.dataset.universityIndex)];
  if(item)selectUniversity(item);
});
$("regPhone").addEventListener("input",()=>{$("regExistingAccount").hidden=true});
$("regGoLogin").onclick=()=>{$("loginPhone").value=$("regPhone").value.trim();auth("login")};
["authStageLogin","gateLogin"].forEach(x=>$(x).onclick=()=>auth("login"));$("authStageRegister").onclick=()=>auth("register");
$("goDirectory").onclick=()=>showDirectoryStage({replay:true});$("backToProfile").onclick=showProfileStage;
document.querySelectorAll("[data-journey-step]").forEach(button=>button.onclick=()=>{
  return showRegistrationStep(button.dataset.journeyStep,{replay:true});
});
$("continueToDetails").onclick=()=>showRegistrationStep("profile",{replay:true});
$("backToUniversityStep").onclick=()=>showRegistrationStep("university",{replay:true});
$("clearSelectedUniversity").onclick=clearSelectedUniversity;$("changePassword").onclick=()=>auth("changePassword");document.querySelectorAll("[data-auth]").forEach(x=>x.onclick=()=>auth(x.dataset.auth));$("forgot").onclick=()=>auth("reset");$("backLogin").onclick=()=>auth("login");$("cancelPasswordChange").onclick=()=>closeAuthModal();$("deleteAccountOpen").onclick=()=>auth("deleteAccount");$("cancelDeleteAccount").onclick=()=>closeAuthModal();$("deleteSend").onclick=()=>sendCode("deleteAccount");$("regSend").onclick=()=>sendCode("register");$("resetSend").onclick=()=>sendCode("reset");$("removeUniversitySend").onclick=()=>sendCode("removeUniversity");$("cancelRemoveUniversity").onclick=()=>closeAuthModal();
$("loginForm").onsubmit=async e=>{e.preventDefault();try{await call("/auth/login",{phone:$("loginPhone").value.trim(),password:$("loginPassword").value});closeAuthModal();await load()}catch(x){msg("loginMsg",errorText(x),true)}};
$("registerForm").onsubmit=async e=>{e.preventDefault();const phone=$("regPhone").value.trim();if($("regPass").value!==$("regPass2").value)return msg("regMsg","两次密码不一致",true);$("regExistingAccount").hidden=true;try{await call("/auth/register",{phone,code:$("regCode").value.trim(),password:$("regPass").value,accountConsent:$("accountConsent").checked});closeAuthModal();await load()}catch(x){if(x.message==="phone_already_registered")$("regExistingAccount").hidden=false;msg("regMsg",errorText(x),true)}};
$("resetForm").onsubmit=async e=>{e.preventDefault();if($("resetPass").value!==$("resetPass2").value)return msg("resetMsg","两次密码不一致",true);try{await call("/auth/password/reset",{phone:$("resetPhone").value.trim(),code:$("resetCode").value.trim(),newPassword:$("resetPass").value});msg("resetMsg","密码已重置，请返回登录");setTimeout(()=>auth("login"),900)}catch(x){msg("resetMsg",errorText(x),true)}};
$("deleteAccountForm").onsubmit=async e=>{e.preventDefault();try{await call("/account/delete",{password:$("deletePassword").value,code:$("deleteCode").value.trim()});msg("deleteMsg","账号已永久删除，个人资料与历史记录已加密归档，正在退出…");$("deleteAccountForm").reset();location.replace("index.html")}catch(x){msg("deleteMsg",errorText(x),true);if(x.message==="unauthorized")setTimeout(()=>auth("login"),900)}};
$("removeUniversityForm").onsubmit=async e=>{e.preventDefault();await confirmClearUniversity()};
$("changePasswordForm").onsubmit=async e=>{e.preventDefault();const currentPassword=$("currentPassword").value,newPassword=$("newPassword").value;if(newPassword!==$("confirmNewPassword").value)return msg("changePassMsg","两次新密码不一致",true);if(newPassword.length<10)return msg("changePassMsg","新密码至少需要 10 位",true);try{await call("/auth/password/change",{currentPassword,newPassword});msg("changePassMsg","密码修改成功，其他设备已退出登录");$("changePasswordForm").reset();document.querySelectorAll("#changePasswordForm .password-toggle").forEach(b=>{const input=$(b.dataset.togglePassword);input.type="password";b.textContent="显示"});setTimeout(()=>closeAuthModal(),1200)}catch(x){msg("changePassMsg",errorText(x),true);if(x.message==="unauthorized")setTimeout(()=>auth("login"),900)}};
$("logout").onclick=async()=>{try{await fetch(API+"/auth/logout",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:"{}"})}finally{location.reload()}};
$("profile").onsubmit=async event=>{
  event.preventDefault();
  const form=new FormData(event.target),data=Object.fromEntries(form.entries());
  const category=$("universityCategoryValue").value;
  data.universityCategory=category;
  data.profileUniversityId=$("profileUniversityId").value;
  data.university=category==="overseas"?$("overseasUniversityName").value.trim():$("universityName").value.trim();
  data.campusId=category==="mainland"?$("campusSelect").value:"";
  data.campusName=category==="mainland"?$("campusName").value:"";
  data.campusTag=category==="mainland"?$("campusTag").value:"";
  data.admissionCategoryId=category==="mainland"?$("admissionCategoryId").value:"";
  data.secondaryPhone=$("secondaryPhone").value.trim();
  data.wechatId=$("wechatId").value.trim();
  data.consent=$("consent").checked;
  if(!data.consent)return msg("profileMsg","请先阅读并同意新版个人信息保护说明",true);
  if(!["mainland","hmt","overseas"].includes(category))return msg("profileMsg","请选择高校类别",true);
  if(category==="overseas"&&!data.university)return msg("profileMsg","请填写海外高校名称",true);
  if(category!=="overseas"&&!data.profileUniversityId)return msg("profileMsg","请先从项目高校目录中选择学校",true);
  if(category==="mainland"&&!data.campusId)return msg("profileMsg","请选择实际就读校区",true);
  if(category==="mainland"&&!data.admissionCategoryId)return msg("profileMsg","请选择本科招生大类",true);
  if(!data.majorDisciplineCode)return msg("profileMsg","请选择专业大类",true);
  if(data.secondaryPhone&&!phoneOK(data.secondaryPhone))return msg("profileMsg","第二手机号格式不正确",true);
  if(!data.name||!data.grade||!data.gender)return msg("profileMsg","请完整填写姓名、性别和当前年级",true);
  try{
    const response=await fetch(API+"/profile",{method:"PUT",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    let result={};try{result=await response.json()}catch{}
    if(!response.ok)throw Error(result.error||"profile_save_failed");
    replayStageAfterSave=true;
    await load();
    if(result.reviewStatus==="pending")return;
    msg("profileMsg","资料保存成功");
  }catch(error){
    const errors={
      consent_required:"请先阅读并同意新版个人信息保护说明",
      profile_incomplete:"请完整填写必填资料",
      profile_reference_invalid:"学校、校区或表单选项不在当前数据目录中，请重新选择",
      university_catalog_selection_required:"请先从高校目录中选择学校",
      university_not_selectable:"所选学校当前不可用，请重新选择",
      campus_selection_required:"请选择实际就读校区",
      admission_category_required:"请选择招生大类",
      major_discipline_required:"请选择 13 个学科门类中的专业大类",
      gender_required:"请选择性别",
      invalid_secondary_phone:"第二手机号格式不正确",
      overseas_university_required:"请填写海外高校名称",
      university_change_requires_support:"已登记高校暂不能自行更换，请联系组织者",
      leader_transfer_required:"当前仍是团队组长，请先完成组长转让",
      team_leader_transfer_required:"你目前仍是原大学团队组长，请先将组长身份转让给队员，再更换高校。",
      leader_transfer_pending:"当前有尚未处理的组长转让申请，请先处理后再更换高校。"
    };
    msg("profileMsg",errors[error.message]||"保存失败，请检查资料后重试",true);
  }
};
document.querySelectorAll("[data-toggle-password]").forEach(b=>b.onclick=()=>{const input=$(b.dataset.togglePassword);const visible=input.type==="password";input.type=visible?"text":"password";b.textContent=visible?"隐藏":"显示"});document.querySelectorAll("[data-view]").forEach(x=>x.onclick=()=>{document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b===x));view=x.dataset.view;render()});$("search").oninput=render;const DONATION_AMOUNTS=[5,10,15];
function selectDonationAmount(amount){
  if(!DONATION_AMOUNTS.includes(amount))return;
  document.querySelectorAll("[data-donation-amount]").forEach(button=>{
    const selected=Number(button.dataset.donationAmount)===amount;
    button.classList.toggle("active",selected);
    button.setAttribute("aria-pressed",String(selected));
  });
  const image=$("donationQrImage"),pending=$("donationQrPending");
  if(!image)return;
  image.dataset.selectedAmount=String(amount);
  image.alt="￥"+amount+" 捐赠收款二维码";
  image.hidden=true;
  if(pending){
    pending.hidden=false;
    $("donationQrPendingTitle").textContent="￥"+amount+" 二维码";
    $("donationQrPendingText").textContent="正在加载对应金额的收款二维码…";
  }
  const light=image.getAttribute("data-amount-"+amount+"-light-src");
  const dark=image.getAttribute("data-amount-"+amount+"-dark-src");
  image.dataset.lightSrc=light||"";
  image.dataset.darkSrc=dark||"";
  image.dataset.fallbackSrc="";
  image.dataset.activeThemeSrc="";
  if(!light||!dark){
    if(pending)$("donationQrPendingText").textContent="该金额的二维码资源尚未配置，补充图片后即可显示。";
    return;
  }
  const theme=document.documentElement.dataset.theme==="dark"?"dark":"light";
  const target=theme==="dark"?dark:light;
  image.dataset.activeThemeSrc=target;
  image.onload=()=>{
    if(image.dataset.activeThemeSrc!==target)return;
    image.hidden=false;
    if(pending)pending.hidden=true;
  };
  image.onerror=()=>{
    if(image.dataset.activeThemeSrc!==target)return;
    image.hidden=true;
    if(pending){
      pending.hidden=false;
      $("donationQrPendingTitle").textContent="￥"+amount+" 二维码尚未就绪";
      $("donationQrPendingText").textContent=amount===10
        ?"10 元二维码图片尚未上传；上传后点击 ￥10 即可显示。"
        :"二维码图片暂时无法加载，请检查资源路径后重试。";
    }
  };
  image.src=target;
  if(image.complete&&image.naturalWidth>0){
    image.hidden=false;
    if(pending)pending.hidden=true;
  }
}
document.querySelectorAll("[data-donation-amount]").forEach(button=>{
  button.addEventListener("click",()=>selectDonationAmount(Number(button.dataset.donationAmount)));
});
$("retrySession").onclick=()=>{
  $("bootError").hidden=true;
  $("retrySession").hidden=true;
  if(!initialBootAssetsReady){
    startInitialSessionRestore();
    return;
  }
  $("bootWelcome").hidden=false;
  const welcome=$("bootWelcome");
  if(typeof welcome.animate==="function"&&!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches){
    welcome.animate(
      [{opacity:0,transform:"translateY(12px)"},{opacity:1,transform:"translateY(0)"}],
      {duration:650,easing:"cubic-bezier(.2,.75,.25,1)",fill:"both"}
    );
  }
  return load().catch(error=>console.warn("Session retry failed",error?.message||"unknown"));
};
startInitialSessionRestore();