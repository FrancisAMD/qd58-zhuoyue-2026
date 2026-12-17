import assert from "node:assert/strict";
import worker from "../src/worker.js";

const ORIGIN="https://58er.eon21.space";
const COOKIE="__Host-qd58_session="+"a".repeat(64);
const USER_ID="11111111111111111111111111111111";
const TEAM_ID="22222222222222222222222222222222";

function makeDb({userUniversity="old-university",leaderUserId=USER_ID,memberCount=1}={}){
  const state={queries:[],batches:[]};
  const user={
    id:USER_ID,phone:"13800000000",name:"测试同学",high_school:"青岛五十八中",
    university_id:userUniversity,grade:"大一",province:"上海市",city:"上海市",
    greeting:"原有寄语",consent_given:1,consent_at:"2026-11-27T00:00:00Z",
    consent_version:"2026-11-27-v5",account_consent_at:"2026-11-27T00:00:00Z",
    account_consent_version:"2026-11-27-v5",gender:"male",profile_review_status:"approved",deleted_at:""
  };
  const DB={
    prepare(sql){
      return {
        sql,bindings:[],
        bind(...bindings){this.bindings=bindings;return this;},
        first:async()=>{
          state.queries.push({sql,bindings:this.bindings});
          if(sql.startsWith("SELECT u.id,u.phone,u.name"))return user;
          if(sql.startsWith("SELECT t.id,t.leader_user_id AS leaderUserId")) {
            return userUniversity?{id:TEAM_ID,leaderUserId,memberCount}:null;
          }
          if(sql.startsWith("SELECT id FROM otp_challenges"))return {id:"otp-challenge-1"};
          if(sql.includes("SET attempts=attempts+1"))return {out_id:"otp-out-1",expires_at:Math.floor(Date.now()/1000)+300};
          throw new Error("Unexpected first query: "+sql);
        },
        run:async()=>{
          state.queries.push({sql,bindings:this.bindings});
          if(sql.includes("SET consumed_at=?"))return {meta:{changes:1}};
          throw new Error("Unexpected run query: "+sql);
        }
      };
    },
    async batch(statements){
      state.batches.push(statements.map(item=>({sql:item.sql,bindings:item.bindings})));
      return statements.map(()=>({meta:{changes:1}}));
    }
  };
  return {DB,state,user};
}
// Removing a school is gated behind a university_reset SMS code, so the reset
// now verifies the code through Alibaba PNVS. Stub the PNVS round trips; the
// mock DBs above answer the rate_limits, users and otp_challenges queries.
const originalFetch=globalThis.fetch;
let verifyCodeResult="PASS";
const providerCalls=[];
globalThis.fetch=async(input,init={})=>{
  const url=new URL(typeof input==="string"?input:input.url);
  if(url.hostname==="challenges.cloudflare.com"){
    const form=new URLSearchParams(init.body);
    return new Response(JSON.stringify({success:form.get("response")==="turnstile-valid",action:"university_reset",hostname:"58er.eon21.space"}),{status:200,headers:{"content-type":"application/json"}});
  }
  if(url.hostname==="dypnsapi.aliyuncs.com"){
    const action=init.headers?.["x-acs-action"];
    providerCalls.push({action,phone:url.searchParams.get("PhoneNumber"),code:url.searchParams.get("VerifyCode")});
    if(action==="CheckSmsVerifyCode"){
      return new Response(JSON.stringify({Success:true,Code:"OK",Model:{VerifyResult:verifyCodeResult},RequestId:"pnvs-check-test"}),{status:200});
    }
    if(action==="SendSmsVerifyCode"){
      return new Response(JSON.stringify({Success:true,Code:"OK",RequestId:"pnvs-send-test"}),{status:200});
    }
  }
  return originalFetch(input,init);
};
const RESET_ENV=db=>({APP_ORIGIN:ORIGIN,DB:db,ALIBABA_ACCESS_KEY_ID:"test-key-id",ALIBABA_ACCESS_KEY_SECRET:"test-key-secret"});
async function reset(db,code="246810"){
  return worker.fetch(new Request(ORIGIN+"/api/profile/reset",{
    method:"POST",headers:{origin:ORIGIN,cookie:COOKIE,"content-type":"application/json"},body:JSON.stringify({code})
  }),RESET_ENV(db));
}

const soleLeaderDb=makeDb();
const soleLeaderResponse=await reset(soleLeaderDb.DB);
assert.equal(soleLeaderResponse.status,200);
assert.deepEqual(await soleLeaderResponse.json(),{ok:true,profileReset:true,transferHistoryPreserved:true});
const statements=soleLeaderDb.state.batches[0];
const expireIndex=statements.findIndex(item=>item.sql.includes("UPDATE leader_transfers SET status='expired'"));
const releaseIndex=statements.findIndex(item=>item.sql.includes("UPDATE teams SET leader_user_id=NULL"));
const resetUserIndex=statements.findIndex(item=>item.sql.includes("UPDATE users SET")&&item.sql.includes("university_id=NULL"));
const auditIndex=statements.findIndex(item=>item.sql.includes("profile.university_removed"));
assert.ok(expireIndex>=0,"pending transfer rows must be expired, not deleted");
assert.ok(releaseIndex>=0,"sole-member leader slot must be released");
assert.ok(resetUserIndex>=0,"personal profile and university membership must be reset");
assert.ok(auditIndex>resetUserIndex,"profile reset must leave an audit record");
assert.ok(!statements.some(item=>item.sql.includes("DELETE FROM group_chat_confirmations")),"removing a school must preserve the user's group-chat confirmation rows");
assert.ok(expireIndex<resetUserIndex&&releaseIndex<resetUserIndex,"team/transfer state must be settled before clearing user profile");
assert.match(statements[expireIndex].sql,/status='pending'/);
assert.match(statements[releaseIndex].sql,/NOT EXISTS/);
assert.ok(!statements.some(item=>/DELETE FROM leader_transfers/i.test(item.sql)),"historical transfer rows must never be deleted by profile reset");
const resetSql=statements[resetUserIndex].sql;
for(const field of ["name=NULL","university_id=NULL","grade=NULL","greeting=''","major_discipline_code=''","secondary_phone=''","wechat_id=''","consent_given=0","account_consent_at=''"]){
  assert.ok(resetSql.includes(field),"profile reset should clear "+field);
}
assert.equal(resetSql.includes("password_hash="),false,"password credentials must remain intact");
assert.equal(resetSql.includes(",phone="),false,"account phone must remain intact");

const blockedDb=makeDb({userUniversity:"old-university",leaderUserId:USER_ID,memberCount:3});
const blocked=await reset(blockedDb.DB);
assert.equal(blocked.status,409);
assert.equal((await blocked.json()).error,"team_leader_transfer_required");
assert.equal(blockedDb.state.batches.length,0,"a leader with active teammates cannot detach before transferring leadership");

const ordinaryMemberDb=makeDb({userUniversity:"old-university",leaderUserId:"other-leader",memberCount:3});
const ordinaryMember=await reset(ordinaryMemberDb.DB);
assert.equal(ordinaryMember.status,200,"ordinary team members can clear their own profile");
assert.ok(ordinaryMemberDb.state.batches[0].some(item=>item.sql.includes("UPDATE users SET")&&item.sql.includes("university_id=NULL")));

const unassignedDb=makeDb({userUniversity:"",leaderUserId:null,memberCount:0});
const unassigned=await reset(unassignedDb.DB);
assert.equal(unassigned.status,200,"profile reset also works before university assignment");
assert.equal(unassignedDb.state.batches[0].filter(item=>item.sql.includes("UPDATE users SET")).length,1);
assert.ok(!unassignedDb.state.batches[0].some(item=>item.sql.includes("DELETE FROM group_chat_confirmations")),"reset must preserve confirmation rows even for an account without a current university ID");

// A wrong or expired SMS code must reject the reset before any profile write.
verifyCodeResult="FAIL";
const badCodeDb=makeDb();
const badCode=await reset(badCodeDb.DB,"000000");
assert.equal(badCode.status,400);
assert.equal((await badCode.json()).error,"invalid_code");
assert.equal(badCodeDb.state.batches.length,0,"an invalid code must not wipe the profile");
verifyCodeResult="PASS";

// The request-code endpoint mints a university_reset challenge for the
// authenticated user's own phone and sends the SMS through PNVS.
const sendUser={id:USER_ID,phone:"13800000000",university_id:"old-university",deleted_at:""};
const sendState={firsts:[],batches:[]};
const sendDb={
  prepare(sql){return{sql,bindings:[],bind(...b){this.bindings=b;return this;},
    first:async()=>{
      sendState.firsts.push({sql,bindings:this.bindings});
      if(sql.startsWith("SELECT u.id,u.phone,u.name"))return sendUser;
      if(sql.startsWith("SELECT window_started_at,hit_count FROM rate_limits"))return null;
      if(sql.includes("INSERT INTO rate_limits"))return{window_started_at:Math.floor(Date.now()/1000)};
      if(sql.startsWith("SELECT id FROM users WHERE phone"))return{id:"user-1"};
      throw new Error("Unexpected send first: "+sql);
    },
    run:async()=>{sendState.firsts.push({sql,bindings:this.bindings});return{meta:{changes:1}};}};},
  async batch(stmts){
    sendState.batches.push(stmts.map(s=>({sql:s.sql,bindings:s.bindings})));
    return stmts.map((s,i)=>({meta:{changes:i===0?0:1}}));
  }
};
const sendEnv={APP_ORIGIN:ORIGIN,DB:sendDb,ALIBABA_ACCESS_KEY_ID:"test-key-id",ALIBABA_ACCESS_KEY_SECRET:"test-key-secret",ALIBABA_SIGN_NAME:"恒创联众",ALIBABA_TEMPLATE_CODE:"100001",TURNSTILE_SECRET_KEY:"test-turnstile-secret",RATE_LIMIT_HMAC_SECRET:"smoke-rate-limit-secret-0123456789abcdef"};
const sendResponse=await worker.fetch(new Request(ORIGIN+"/api/profile/reset/request-code",{
  method:"POST",headers:{origin:ORIGIN,cookie:COOKIE,"content-type":"application/json"},body:JSON.stringify({turnstileToken:"turnstile-valid"})
}),sendEnv);
assert.equal(sendResponse.status,200);
assert.deepEqual(await sendResponse.json(),{ok:true});
assert.ok(providerCalls.some(c=>c.action==="SendSmsVerifyCode"&&c.phone==="13800000000"),"request-code must send the SMS to the account's own phone");
const otpInsert=sendState.batches.flat().find(s=>s.sql.includes("INSERT INTO otp_challenges"));
assert.ok(otpInsert,"request-code must persist an otp challenge");
assert.equal(otpInsert.bindings[5],"university_reset","the challenge must be scoped to the university_reset purpose");

globalThis.fetch=originalFetch;
console.log("profile-reset-smoke: profile wipe, SMS code gate, group-chat confirmation preservation, account preservation, transfer history and leader guards passed");
