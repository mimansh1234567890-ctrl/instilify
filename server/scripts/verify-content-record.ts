const API='http://localhost:3001/api'; const s=Date.now();
let pass=0,fail=0; const ok=(n:string,c:boolean,d='')=>{c?pass++:fail++;console.log(`  ${c?'✓':'✗'} ${n}${d?` — ${d}`:''}`)};
async function api(p:string,o:any={}){const r=await fetch(`${API}${p}`,{method:o.method??'GET',headers:{'Content-Type':'application/json',...(o.token&&{Authorization:`Bearer ${o.token}`})},...(o.body!==undefined&&{body:JSON.stringify(o.body)})});let j:any=null;try{j=await r.json()}catch{};return{status:r.status,body:j}}
async function reg(role:string,tag:string){const r=await api('/auth/register',{method:'POST',body:{email:`vc-${tag}-${s}@example.com`,password:'Str0ng!Passw0rd#2026',name:`VC ${tag}`,role}});return{token:r.body.accessToken,id:JSON.parse(Buffer.from(r.body.accessToken.split('.')[1],'base64').toString()).sub}}
(async()=>{
console.log('\n══ VERIFIED WORK RECORD ══\n');
const b=await reg('BRAND','b'), c=await reg('CREATOR','c');
await api('/users/me',{method:'PUT',token:b.token,body:{phone:'9999999999'}});
const camp=await api('/campaigns',{method:'POST',token:b.token,body:{title:`VWR ${s}`,budgetTotal:1000000,maxCreators:1,status:'ACTIVE',platforms:['INSTAGRAM']}});
const cid=camp.body.id;
await api(`/campaigns/${cid}/invite`,{method:'POST',token:b.token,body:{creatorId:c.id,message:'One reel for our launch please.',amount:300000}});
const inbox=await api('/campaigns/applications/mine',{token:c.token});
await api(`/offers/${inbox.body[0].offers[0].id}/accept`,{method:'POST',token:c.token});
const ms=await api(`/campaigns/${cid}/milestones`,{method:'POST',token:b.token,body:{title:'Launch reel',amount:300000}});
const mid=ms.body.id;
await api(`/milestones/${mid}/assign`,{method:'POST',token:b.token,body:{creatorId:c.id}});
await api(`/milestones/${mid}/start`,{method:'POST',token:c.token});
await api(`/milestones/${mid}/submit`,{method:'POST',token:c.token,body:{deliverableUrl:'https://cdn.example.com/reel.mp4'}});

let r=await api(`/campaigns/${cid}/content`,{token:b.token});
ok('submission alone creates no content', Array.isArray(r.body)&&r.body.length===0, `${r.body?.length} rows`);

await api(`/milestones/${mid}/approve`,{method:'POST',token:b.token});
r=await api(`/campaigns/${cid}/content`,{token:b.token});
ok('approval creates exactly one content', r.body?.length===1, `${r.body?.length}`);
const content=r.body[0];
ok('it names the creator', content?.creatorId===c.id);
ok('it names the brand', content?.brandId===b.id);
ok('it points at the approved version', !!content?.approvedDeliverableId);

await api(`/milestones/${mid}/approve`,{method:'POST',token:b.token});
r=await api(`/campaigns/${cid}/content`,{token:b.token});
ok('re-approving does not create a second', r.body?.length===1, `${r.body?.length}`);

// Licence agreed before publication has no dates yet.
let lic=await api(`/content/${content.id}/licences`,{method:'POST',token:b.token,body:{scope:'BOOST',durationDays:30,renewable:true}});
ok('a licence is structured, not a sentence', lic.body?.scope==='BOOST', lic.body?.scope);
ok('and has no clock before publication', lic.body?.startsAt===null, String(lic.body?.startsAt));

const pub=await api(`/content/${content.id}/publications`,{method:'POST',token:c.token,body:{platform:'INSTAGRAM',url:'https://instagram.com/p/'+s,publishedAt:'2026-08-01T00:00:00.000Z'}});
ok('a creator link is reported, not verified', pub.body?.verificationMethod==='CREATOR_REPORTED', pub.body?.verificationMethod);
ok('and is not marked verified', pub.body?.verifiedAt===null);

const after=await api(`/content/${content.id}`,{token:b.token});
const started=after.body?.licences?.[0];
ok('publication starts the licence clock', started?.startsAt?.startsWith('2026-08-01'), started?.startsAt);
ok('expiry is publication + duration', started?.expiresAt?.startsWith('2026-08-31'), started?.expiresAt);

const dup=await api(`/content/${content.id}/publications`,{method:'POST',token:c.token,body:{platform:'INSTAGRAM',url:'https://instagram.com/p/'+s}});
ok('the same link cannot be recorded twice', dup.status===400, `HTTP ${dup.status}`);

// The DTO refuses an unlisted field outright, so a caller cannot even name a
// source — stricter than deriving it, and better.
const claim=await api(`/content/${content.id}/outcomes`,{method:'POST',token:c.token,body:{publicationId:pub.body.id,window:'DAY_7',source:'PLATFORM_API',metrics:{views:42000}}});
ok('a caller cannot even name a source', claim.status===400, `HTTP ${claim.status}`);
const out=await api(`/content/${content.id}/outcomes`,{method:'POST',token:c.token,body:{publicationId:pub.body.id,window:'DAY_7',metrics:{views:42000}}});
ok('an outcome records its source', out.body?.source==='CREATOR_REPORTED', out.body?.source);
ok('the figure is stored as given', String(out.body?.views)==='42000', String(out.body?.views));
const out2=await api(`/content/${content.id}/outcomes`,{method:'POST',token:c.token,body:{publicationId:pub.body.id,window:'DAY_7',metrics:{views:50000}}});
ok('a window snapshot is never overwritten', out2.status===400, `HTTP ${out2.status}`);

const ren=await api(`/licences/${started.id}/renew`,{method:'POST',token:b.token,body:{durationDays:30}});
ok('renewal creates a new licence', ren.status===201&&ren.body?.renewedFromId===started.id);
ok('and starts where the old term ended', ren.body?.startsAt?.startsWith('2026-08-31'), ren.body?.startsAt);
const old=await api(`/content/${content.id}`,{token:b.token});
const prev=old.body?.licences?.find((l:any)=>l.id===started.id);
ok('the old licence is untouched', prev?.expiresAt?.startsWith('2026-08-31'), prev?.expiresAt);

const nosy=await api(`/content/${content.id}`,{token:(await reg('CREATOR','x')).token});
ok('a stranger cannot read it', nosy.status===404, `HTTP ${nosy.status}`);
const feat=await api(`/content/${content.id}/featured`,{method:'PUT',token:b.token,body:{featured:true}});
ok('the brand cannot feature the creator\'s work', feat.status===403, `HTTP ${feat.status}`);

// ── Phase 6A: outcomes belong to posts, and silence is never a number ──
console.log('\n  Outcome capture');
const t30=await api(`/content/${content.id}/outcomes`,{method:'POST',token:c.token,body:{publicationId:pub.body.id,window:'DAY_30',metrics:{views:68000}}});
ok('a second window is a second row, not an overwrite', t30.status===201&&String(t30.body?.views)==='68000', String(t30.body?.views));
const full=await api(`/content/${content.id}`,{token:c.token});
ok('both snapshots survive', (full.body?.outcomes??[]).length===2, `${(full.body?.outcomes??[]).length} rows`);
ok('the earlier figure is untouched', (full.body?.outcomes??[]).some((o:any)=>String(o.views)==='42000'));
ok('each names the post it measured', (full.body?.outcomes??[]).every((o:any)=>o.publicationId===pub.body.id));
const other=await reg('CREATOR','other2');
const stolen=await api(`/content/${content.id}/outcomes`,{method:'POST',token:other.token,body:{publicationId:pub.body.id,window:'MANUAL',metrics:{views:1}}});
ok('another creator cannot report on this post', stolen.status===404, `HTTP ${stolen.status}`);
const wrongPub=await api(`/content/${content.id}/outcomes`,{method:'POST',token:c.token,body:{publicationId:'not-this-content',window:'MANUAL',metrics:{views:1}}});
ok('a publication from elsewhere is refused', wrongPub.status===400, `HTTP ${wrongPub.status}`);
ok('a genuine zero is accepted', (await api(`/content/${content.id}/outcomes`,{method:'POST',token:c.token,body:{publicationId:pub.body.id,window:'MANUAL',metrics:{views:0}}})).status===201);

console.log(`\n══ ${pass} passed, ${fail} failed ══`);
process.exit(fail===0?0:1);
})().catch(e=>{console.error(e);process.exit(1)});
