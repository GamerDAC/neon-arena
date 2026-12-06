import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { initNeonAuth, requireNeonAuth, getNeonAuthToken, getNeonAuthUser, saveNeonPlayerData, startNeonPlaySession, endNeonPlaySession, isNeonShopTestAdmin, runNeonShopTestAction } from "./auth.js";

const IS_STANDALONE = location.protocol === "file:" || window.NEON_STANDALONE === true || new URLSearchParams(location.search).has("standalone");
const $ = (id) => document.getElementById(id);
// Do not block the entire game UI on network-backed account restoration.
// Menu and gameplay handlers must attach immediately, even if Supabase/Render is slow.
initNeonAuth().catch(error => {
  console.warn("NEONARENA account initialization failed; continuing in guest mode.", error);
  window.dispatchEvent(new CustomEvent("neon-auth-init-error", { detail: { message: error?.message || "Account initialization failed." } }));
});
const SHOP_TEST_ADMIN = () => isNeonShopTestAdmin();
const TUTORIAL_KEY="neonArenaTutorialSeen";
function showFirstPlayTutorial(){
  let seen=false;try{seen=localStorage.getItem(TUTORIAL_KEY)==="1";}catch{}
  if(seen)return;
  const panel=$("tutorialOverlay");if(!panel)return;
  panel.classList.remove("hidden");
  if(running&&!paused)pauseGame("tutorial");
  const dismiss=()=>{panel.classList.add("hidden");try{localStorage.setItem(TUTORIAL_KEY,"1");}catch{};if(running&&paused&&pauseSource==="tutorial")resumeGame();};
  $("tutorialStartBtn")?.addEventListener("click",dismiss,{once:true});
  $("tutorialSkipBtn")?.addEventListener("click",dismiss,{once:true});
}


const PLAYER_SKINS=[{id:"cyan",name:"CYAN PHANTOM",color:0x54f6ff},{id:"pink",name:"PINK VOLT",color:0xff4eaa},{id:"violet",name:"VOID RUNNER",color:0x9d78ff},{id:"lime",name:"TOXIC CIRCUIT",color:0x8dff7a},{id:"gold",name:"GOLDEN ACE",color:0xffc857},{id:"season_cyan",name:"CYBER SCOUT",color:0x43d9ff},{id:"season_magenta",name:"NEON RONIN",color:0xff4eaa},{id:"season_apex",name:"APEX OVERDRIVE",color:0xffd15c}];
const PROFILE_KEY="neonArenaCareerProfileV1";
const ACHIEVEMENTS=[
 {id:"first_blood",name:"FIRST BLOOD",desc:"Get your first elimination.",test:p=>p.kills>=1,reward:100},
 {id:"sharpshooter",name:"SHARPSHOOTER",desc:"Get 25 eliminations.",test:p=>p.kills>=25,reward:250},
 {id:"veteran",name:"VETERAN",desc:"Play 10 matches.",test:p=>p.matches>=10,reward:250},
 {id:"social",name:"GOOD SPORT",desc:"Use 10 emotes.",test:p=>p.emotes>=10,reward:150},
 {id:"survivor",name:"STILL STANDING",desc:"Finish 5 matches.",test:p=>p.matches>=5,reward:150},
 {id:"champion",name:"ARENA CHAMPION",desc:"Reach level 10.",test:p=>p.level>=10,reward:500}
];
const SKIN_UNLOCKS=[
 {id:"cyan",rule:"DEFAULT",desc:"Available to every player.",unlock:p=>true},
 {id:"pink",rule:"3 ELIMINATIONS",desc:"Get 3 career eliminations.",unlock:p=>p.kills>=3},
 {id:"violet",rule:"LEVEL 5",desc:"Reach player level 5.",unlock:p=>p.level>=5},
 {id:"lime",rule:"10 MATCHES",desc:"Play 10 matches.",unlock:p=>p.matches>=10},
 {id:"gold",rule:"20 ELIMINATIONS",desc:"Get 20 career eliminations.",unlock:p=>p.kills>=20}
];
const DAILY_TEMPLATES=[
 {id:"daily_kills",title:"FRAG HUNT",desc:"Get 5 eliminations",goal:5,metric:"kills",reward:180},
 {id:"daily_matches",title:"DROP IN",desc:"Play 2 matches",goal:2,metric:"matches",reward:140},
 {id:"daily_emotes",title:"SHOW SOME STYLE",desc:"Use 2 emotes",goal:2,metric:"emotes",reward:100}
];
function freshProfile(){return {kills:0,deaths:0,matches:0,wins:0,emotes:0,damage:0,bestStreak:0,totalXP:0,unlocked:["cyan"],achievements:[],completedMissions:[],missionDate:"",missionProgress:{},lastMatchAt:0,seasonId:"neon_s01",seasonXP:0,claimedFree:[],claimedPremium:[],premiumPass:false,activeSeasonNumber:1,seasonStates:{},ownedWeaponSkins:["standard"],weaponSkin:"standard",killEffect:"classic",shopUpgrades:{},ownedCrosshairs:["classic"],equippedCrosshair:"classic",completedWeekly:[],weeklyProgress:{},weeklyDate:""};}
function loadProfile(){try{return {...freshProfile(),...JSON.parse(localStorage.getItem(PROFILE_KEY)||"{}")};}catch{return freshProfile();}}
let careerProfile=loadProfile();
function saveProfile(){try{localStorage.setItem(PROFILE_KEY,JSON.stringify(careerProfile));}catch{}}
function ensureDailyMissions(){
 const today=new Date().toISOString().slice(0,10);
 if(careerProfile.missionDate!==today){careerProfile.missionDate=today;careerProfile.missionProgress={};careerProfile.completedMissions=[];saveProfile();}
}
function syncProfileUnlocks(){
 const level=getProgressState().level;careerProfile.level=level;
 for(const skin of SKIN_UNLOCKS)if(skin.unlock(careerProfile)&&!careerProfile.unlocked.includes(skin.id)){careerProfile.unlocked.push(skin.id);showRewardToast("SKIN UNLOCKED",`${skin.id.toUpperCase()} SKIN IS NOW AVAILABLE`,"xp");}
 for(const id of (careerProfile.ownedSeasonSkins||[])){const match=id.match(/^s(\d{2})_(free|premium|apex)$/);if(match&&!PLAYER_SKINS.some(s=>s.id===id)){const n=Number(match[1]);PLAYER_SKINS.push({id,name:id.replace(/^s\d{2}_/,"").replace(/_/g," ").toUpperCase()+" SKIN",color:SEASON_PALETTES[(n-1)%SEASON_PALETTES.length]});}}
 for(const a of ACHIEVEMENTS)if(a.test(careerProfile)&&!careerProfile.achievements.includes(a.id)){careerProfile.achievements.push(a.id);careerProfile.coinsEarned=(careerProfile.coinsEarned||0)+a.reward;if(!rewardsDisabled())coins+=a.reward;showRewardToast("ACHIEVEMENT UNLOCKED",`${a.name} · +${a.reward} COINS`,"xp");}
 if(!careerProfile.unlocked.includes(selectedSkinId))selectedSkinId="cyan";
 saveProfile();saveWallet?.();
}
function updateDailyMission(metric,amount=1){
 ensureDailyMissions();
 for(const m of DAILY_TEMPLATES){if(m.metric!==metric||careerProfile.completedMissions.includes(m.id))continue;
  careerProfile.missionProgress[m.id]=Math.min(m.goal,(careerProfile.missionProgress[m.id]||0)+amount);
  if(careerProfile.missionProgress[m.id]>=m.goal){careerProfile.completedMissions.push(m.id);if(!rewardsDisabled())coins+=m.reward;saveWallet();showRewardToast("DAILY MISSION COMPLETE",`${m.title} · +${m.reward} COINS`,"xp");}
 }
 saveProfile();
}
function recordCareer(metric,amount=1){
 if(metric==="kills"){careerProfile.kills+=amount;matchKills+=amount;}
 if(metric==="deaths"){careerProfile.deaths+=amount;matchDeaths+=amount;}
 if(metric==="matches"){careerProfile.matches+=amount;updateDailyMission("matches",amount);}
 if(metric==="wins")careerProfile.wins+=amount;
 if(metric==="emotes"){careerProfile.emotes+=amount;updateDailyMission("emotes",amount);}
 if(metric==="damage")careerProfile.damage+=amount;
 if(metric==="xp")careerProfile.totalXP+=amount;
 if(metric==="kills"){updateDailyMission("kills",amount);updateWeeklyMission("kills",amount);}
 if(metric==="matches")updateWeeklyMission("matches",amount);
 if(metric==="damage")updateWeeklyMission("damage",amount);
 syncProfileUnlocks();saveProfile();renderProfile();
}

const BATTLE_SEASON={id:"neon_s01",name:"NEON UPRISING",eventName:"DOUBLE XP WEEKEND",eventStart:"2026-12-04",eventEnd:"2026-12-14",eventMultiplier:2};
const PASS_REWARDS=[
 {tier:1,free:{type:"coins",amount:150,label:"150 COINS"},premium:{type:"weapon",id:"pulse_blue",label:"PULSE BLUE WEAPON SKIN"}},
 {tier:2,free:{type:"xp",amount:100,label:"100 BONUS XP"},premium:{type:"effect",id:"ion_burst",label:"ION BURST ELIMINATION"}},
 {tier:3,free:{type:"coins",amount:200,label:"200 COINS"},premium:{type:"weapon",id:"hazard",label:"HAZARD STRIPE WEAPON SKIN"}},
 {tier:4,free:{type:"effect",id:"pixel_pop",label:"PIXEL POP ELIMINATION"},premium:{type:"coins",amount:500,label:"500 COINS"}},
 {tier:5,free:{type:"skin",id:"season_cyan",label:"CYBER SCOUT SKIN"},premium:{type:"skin",id:"season_magenta",label:"NEON RONIN SKIN"}},
 {tier:6,free:{type:"coins",amount:250,label:"250 COINS"},premium:{type:"xp",amount:300,label:"300 BONUS XP"}},
 {tier:7,free:{type:"weapon",id:"arctic",label:"ARCTIC WEAPON SKIN"},premium:{type:"effect",id:"void_rift",label:"VOID RIFT ELIMINATION"}},
 {tier:8,free:{type:"xp",amount:200,label:"200 BONUS XP"},premium:{type:"coins",amount:700,label:"700 COINS"}},
 {tier:9,free:{type:"coins",amount:350,label:"350 COINS"},premium:{type:"weapon",id:"goldline",label:"GOLDLINE WEAPON SKIN"}},
 {tier:10,free:{type:"effect",id:"neon_spark",label:"NEON SPARK ELIMINATION"},premium:{type:"skin",id:"season_apex",label:"APEX OVERDRIVE SKIN"}}
];

const SEASON_NAMES=["NEON UPRISING", "CYBER FRONTIER", "AFTERBURN", "FROSTBYTE", "SHADOW CIRCUIT", "SOLAR FLARE", "VOID RUNNERS", "CHROME REBELLION", "TOXIC BLOOM", "MIDNIGHT PROTOCOL", "QUANTUM SHIFT", "STORMBREAK", "GHOST SIGNAL", "NOVA RUSH", "DARK MATTER", "LASER RIOT", "SYNTHWAVE", "CRIMSON SKY", "GLITCH CITY", "OVERDRIVE", "ARCTIC ASSAULT", "EMBERFALL", "STARFORGED", "PHANTOM GRID", "ECLIPSE", "HYPERDRIVE", "RADIANT CHAOS", "NEBULA NIGHTS", "IRON PULSE", "ELECTRIC DREAMS", "RIFTWALKERS", "TITANIUM AGE", "WILDFIRE", "MOONSHADOW", "PRISM BREAK", "THUNDERCORE", "DEEP SPACE", "NIGHTSHIFT", "REACTOR ZERO", "INFERNO", "FUTURE SHOCK", "AURORA", "BLACKOUT", "SKYLINE ZERO", "COSMIC DUST", "REDLINE", "FROZEN SIGNAL", "METEOR STORM", "VOLTAGE", "SILENT RUN", "ORBITAL", "BLADE RUN", "AFTERGLOW", "STATIC AGE", "DREADNOUGHT", "BLUE HORIZON", "NIGHTFALL", "RADIATION", "PHOTON RUSH", "WARP ZONE", "CRYSTAL VEIL", "DARK HORIZON", "ION STORM", "STEEL CITY", "STARFALL", "MIRAGE", "NEXUS", "RAPID FIRE", "GOLD RUSH", "ECHOES", "VAPOR TRAIL", "FIRESTORM", "COLD FRONT", "DUSK TILL DAWN", "SKYBREAKER", "NOVA CORE", "PHASE SHIFT", "GHOST TOWN", "WAVELENGTH", "RED PLANET", "CYBERNOVA", "LUNAR TIDE", "SHATTERPOINT", "ZERO HOUR", "SPECTRUM", "NIGHT MARKET", "TURBOCHARGED", "DARKSTAR", "RISING TIDE", "LAST LIGHT", "INFINITE LOOP", "ASCENSION", "FINAL FRONTIER", "LEGACY", "ETERNAL ARENA", "HYPERION", "OMEGA PROTOCOL", "NEW DAWN", "ULTIMATE CIRCUIT", "NEON LEGACY"];
const SEASON_PALETTES=[0x54f6ff,0xff4eaa,0x9d78ff,0x8dff7a,0xffc857,0x43d9ff,0xff7a45,0x72a7ff,0xe879f9,0x9be564];
function seasonId(n){return `neon_s${String(n).padStart(2,"0")}`;}
function activeSeasonNumber(){return Math.max(1,Math.min(100,careerProfile.activeSeasonNumber||1));}
function activeSeasonState(){
 const n=activeSeasonNumber(),id=seasonId(n);careerProfile.seasonStates=careerProfile.seasonStates||{};
 if(!careerProfile.seasonStates[id]){
  careerProfile.seasonStates[id]=n===1?{seasonXP:careerProfile.seasonXP||0,claimedFree:careerProfile.claimedFree||[],claimedPremium:careerProfile.claimedPremium||[],premiumPass:!!careerProfile.premiumPass}:{seasonXP:0,claimedFree:[],claimedPremium:[],premiumPass:false};
 }
 return careerProfile.seasonStates[id];
}
function seasonRewards(n){
 if(n===1)return PASS_REWARDS;
 const palette=SEASON_PALETTES[(n-2)%SEASON_PALETTES.length],next=SEASON_PALETTES[(n+2)%SEASON_PALETTES.length],slug=String(n).padStart(2,"0");
 const coinBase=120+((n*37)%180);
 return Array.from({length:10},(_,i)=>{
  const tier=i+1,freeTypes=[
   {type:"coins",amount:coinBase+30,label:`${coinBase+30} COINS`},
   {type:"xp",amount:100,label:"100 BONUS XP"},
   {type:"weapon",id:`s${slug}_weapon_a`,label:`SEASON ${slug} WEAPON FINISH`},
   {type:"coins",amount:coinBase+90,label:`${coinBase+90} COINS`},
   {type:"skin",id:`s${slug}_free`,label:`${SEASON_NAMES[n-1]} SCOUT SKIN`},
   {type:"xp",amount:200,label:"200 BONUS XP"},
   {type:"effect",id:`s${slug}_effect_a`,label:"SEASONAL ELIMINATION EFFECT"},
   {type:"coins",amount:coinBase+160,label:`${coinBase+160} COINS`},
   {type:"weapon",id:`s${slug}_weapon_b`,label:"PREMIUM WEAPON FINISH"},
   {type:"effect",id:`s${slug}_effect_b`,label:"SIGNATURE ELIMINATION EFFECT"}
  ];
  const premiumTypes=[
   {type:"weapon",id:`s${slug}_premium_a`,label:"EXCLUSIVE WEAPON FINISH"},
   {type:"effect",id:`s${slug}_premium_fx1`,label:"EXCLUSIVE ELIMINATION EFFECT"},
   {type:"coins",amount:400+((n*13)%250),label:`${400+((n*13)%250)} COINS`},
   {type:"weapon",id:`s${slug}_premium_b`,label:"RARE WEAPON FINISH"},
   {type:"skin",id:`s${slug}_premium`,label:`${SEASON_NAMES[n-1]} ELITE SKIN`},
   {type:"xp",amount:350,label:"350 BONUS XP"},
   {type:"effect",id:`s${slug}_premium_fx2`,label:"ELITE ELIMINATION EFFECT"},
   {type:"coins",amount:650+((n*17)%350),label:`${650+((n*17)%350)} COINS`},
   {type:"weapon",id:`s${slug}_premium_c`,label:"LEGENDARY WEAPON FINISH"},
   {type:"skin",id:`s${slug}_apex`,label:`${SEASON_NAMES[n-1]} APEX SKIN`}
  ];
  return {tier,free:freeTypes[i],premium:premiumTypes[i],palette,next};
 });
}
function highestUnlockedSeason(){
 let unlocked=1;careerProfile.seasonStates=careerProfile.seasonStates||{};
 for(let n=1;n<100;n++){const state=careerProfile.seasonStates[seasonId(n)];const xp=n===1?Math.max(state?.seasonXP||0,careerProfile.seasonXP||0):(state?.seasonXP||0);if(xp<5000)break;unlocked=n+1;}
 return unlocked;
}
function selectBattleSeason(n){
 n=Math.max(1,Math.min(100,Math.floor(Number(n)||1)));
 if(n>highestUnlockedSeason()){showRewardToast("SEASON LOCKED","COMPLETE ALL 10 TIERS OF THE CURRENT SEASON FIRST","xp");renderBattlePass();return;}
 const prev=activeSeasonState();careerProfile.seasonXP=prev.seasonXP;careerProfile.claimedFree=prev.claimedFree;careerProfile.claimedPremium=prev.claimedPremium;careerProfile.premiumPass=prev.premiumPass;
 careerProfile.activeSeasonNumber=n;const next=activeSeasonState();careerProfile.seasonXP=next.seasonXP;careerProfile.claimedFree=next.claimedFree;careerProfile.claimedPremium=next.claimedPremium;careerProfile.premiumPass=next.premiumPass;saveProfile();renderBattlePass();
}
const WEEKLY_TEMPLATES=[
 {id:"weekly_kills",title:"WEEKLY DOMINANCE",desc:"Get 25 eliminations",goal:25,metric:"kills",reward:650,xp:500},
 {id:"weekly_matches",title:"ARENA REGULAR",desc:"Play 8 matches",goal:8,metric:"matches",reward:500,xp:400}
];
function weekStamp(d=new Date()){const x=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));return x.toISOString().slice(0,10);}
function ensureWeeklyMissions(){const w=weekStamp();if(careerProfile.weeklyDate!==w){careerProfile.weeklyDate=w;careerProfile.weeklyProgress={};careerProfile.completedWeekly=[];saveProfile();}}
function battlePassTier(){return Math.min(10,Math.floor((activeSeasonState().seasonXP||0)/500)+1);}
function battlePassProgress(){return Math.min(100,((activeSeasonState().seasonXP||0)%500)/5);}
function seasonEventActive(){const d=new Date().toISOString().slice(0,10);return d>=BATTLE_SEASON.eventStart&&d<=BATTLE_SEASON.eventEnd;}
function awardSeasonXP(amount){if(rewardsDisabled())return;const n=activeSeasonNumber(),state=activeSeasonState(),mult=n===1&&seasonEventActive()?BATTLE_SEASON.eventMultiplier:1;state.seasonXP=(state.seasonXP||0)+Math.max(0,Math.floor(amount*mult));careerProfile.seasonXP=state.seasonXP;saveProfile();}
function updateWeeklyMission(metric,amount=1){ensureWeeklyMissions();for(const m of WEEKLY_TEMPLATES){if(m.metric!==metric||careerProfile.completedWeekly.includes(m.id))continue;careerProfile.weeklyProgress[m.id]=Math.min(m.goal,(careerProfile.weeklyProgress[m.id]||0)+amount);if(careerProfile.weeklyProgress[m.id]>=m.goal){careerProfile.completedWeekly.push(m.id);if(!rewardsDisabled())coins+=m.reward;saveWallet();awardSeasonXP(m.xp);showRewardToast("WEEKLY CHALLENGE COMPLETE",`${m.title} · +${m.reward} COINS`,"xp");}}saveProfile();}
function claimPassReward(tier,track){
 const n=activeSeasonNumber(),state=activeSeasonState(),reward=seasonRewards(n).find(x=>x.tier===tier)?.[track];if(!reward)return;
 const key=track==="free"?"claimedFree":"claimedPremium";state[key]=state[key]||[];
 if(state[key].includes(tier)||battlePassTier()<tier)return;
 if(track==="premium"&&!state.premiumPass)return;
 state[key].push(tier);careerProfile[key]=state[key];
 if(reward.type==="coins"){if(!rewardsDisabled())coins+=reward.amount;saveWallet();}
 if(reward.type==="xp"&&!rewardsDisabled()){xp+=reward.amount;careerProfile.totalXP+=reward.amount;}
 if(reward.type==="weapon"&&!careerProfile.ownedWeaponSkins.includes(reward.id))careerProfile.ownedWeaponSkins.push(reward.id);
 if(reward.type==="effect")careerProfile.ownedEffects=[...new Set([...(careerProfile.ownedEffects||["classic"]),reward.id])];
 if(reward.type==="skin"){
  careerProfile.ownedSeasonSkins=[...new Set([...(careerProfile.ownedSeasonSkins||[]),reward.id])];
  if(!careerProfile.unlocked.includes(reward.id))careerProfile.unlocked.push(reward.id);
  if(!PLAYER_SKINS.some(s=>s.id===reward.id))PLAYER_SKINS.push({id:reward.id,name:reward.label.replace(/ SKIN$/,""),color:SEASON_PALETTES[(n-1)%SEASON_PALETTES.length]});
 }
 saveProfile();saveWallet();updateProgressUI();renderBattlePass();showRewardToast("REWARD CLAIMED",reward.label,"xp");
}
function unlockPremiumPass(){const state=activeSeasonState();if(state.premiumPass)return;if(tokens<500){showRewardToast("NOT ENOUGH TOKENS","THE PREMIUM PASS COSTS 500 TOKENS","xp");return;}tokens-=500;state.premiumPass=true;careerProfile.premiumPass=true;saveWallet();saveProfile();updateWalletUI();renderBattlePass();showRewardToast("PREMIUM PASS UNLOCKED","PREMIUM REWARDS ARE NOW EARNABLE","xp");}
function renderBattlePass(){
 const root=$("battlePassContent");if(!root)return;ensureDailyMissions();ensureWeeklyMissions();root.replaceChildren();
 const n=activeSeasonNumber(),state=activeSeasonState(),seasonName=SEASON_NAMES[n-1],rewards=seasonRewards(n),tier=battlePassTier(),xpIn=(state.seasonXP||0)%500;
 const selector=document.createElement("div");selector.className="pass-season-select";const label=document.createElement("label");label.textContent="SEASON SELECTOR · COMPLETE 10 TIERS TO UNLOCK THE NEXT";const select=document.createElement("select");select.setAttribute("aria-label","Battle Pass season");const unlocked=highestUnlockedSeason();for(let s=1;s<=100;s++){const option=document.createElement("option");option.value=String(s);option.textContent=`SEASON ${String(s).padStart(2,"0")} · ${SEASON_NAMES[s-1]}${s>unlocked?" · LOCKED":""}`;option.disabled=s>unlocked;select.append(option);}select.value=String(Math.min(n,unlocked));select.addEventListener("change",()=>selectBattleSeason(Number(select.value)));selector.append(label,select);root.append(selector);
 const header=document.createElement("div");header.className="pass-hero";header.innerHTML=`<div><small>SEASON ${String(n).padStart(2,"0")} // ${seasonName}</small><h2>${n===1?"THE GRID IS YOURS":"A NEW ARENA AWAITS"}</h2><p>${state.seasonXP||0} SEASON XP · TIER ${tier}/10</p></div><div class="pass-event"><b>${n===1?BATTLE_SEASON.eventName:"SEASONAL EVENT"}</b><span>${n===1?(seasonEventActive()?"ACTIVE · 2X SEASON XP":`EVENT WINDOW ${BATTLE_SEASON.eventStart} TO ${BATTLE_SEASON.eventEnd}`):"LIMITED-TIME SEASON REWARDS"}</span></div>`;root.append(header);
 const progress=document.createElement("div");progress.className="pass-progress";const seasonComplete=(state.seasonXP||0)>=5000;progress.innerHTML=`<div><b>SEASON PROGRESSION</b><strong>${Math.min(5000,state.seasonXP||0)} / 5000 XP · ${seasonComplete?"SEASON COMPLETE":`${xpIn} / 500 XP TO NEXT TIER`}</strong></div><div class="pass-progress-track"><i style="width:${Math.min(100,(state.seasonXP||0)/50)}%"></i></div><small>${seasonComplete?(n<100?"NEXT SEASON UNLOCKED":"ALL 100 SEASONS COMPLETE"):"Finish all 10 tiers to unlock the next season."}</small>`;root.append(progress);
 const actions=document.createElement("div");actions.className="pass-actions";const premium=document.createElement("button");premium.type="button";premium.textContent=state.premiumPass?"✓ PREMIUM TRACK ACTIVE":"UNLOCK PREMIUM · 500 TOKENS";premium.disabled=state.premiumPass;premium.addEventListener("click",unlockPremiumPass);actions.append(premium);root.append(actions);
 const tracks=document.createElement("div");tracks.className="pass-tracks";
 for(const r of rewards){const card=document.createElement("article");card.className="pass-tier";const title=document.createElement("b");title.textContent=`TIER ${String(r.tier).padStart(2,"0")}`;card.append(title);
  for(const track of ["free","premium"]){const reward=r[track],claimed=(state[track==="free"?"claimedFree":"claimedPremium"]||[]).includes(r.tier),available=tier>=r.tier&&(track==="free"||state.premiumPass);const row=document.createElement("div");row.className=`pass-reward ${track}`;const text=document.createElement("span");text.innerHTML=`<small>${track.toUpperCase()}</small><b>${reward.label}</b>`;const btn=document.createElement("button");btn.type="button";btn.textContent=claimed?"CLAIMED":available?"CLAIM":"LOCKED";btn.disabled=claimed||!available;btn.addEventListener("click",()=>claimPassReward(r.tier,track));row.append(text,btn);card.append(row);}
  tracks.append(card);
 }root.append(tracks);
 const missionTitle=document.createElement("h3");missionTitle.textContent="WEEKLY CHALLENGES";root.append(missionTitle);
 const weekly=document.createElement("div");weekly.className="pass-weekly";
 for(const m of WEEKLY_TEMPLATES){const n=careerProfile.weeklyProgress[m.id]||0,done=careerProfile.completedWeekly.includes(m.id);const row=document.createElement("div");row.className="pass-weekly-item";row.innerHTML=`<div><b>${m.title}</b><small>${m.desc} · +${m.reward} COINS · +${m.xp} SEASON XP</small><div class="pass-progress-track"><i style="width:${Math.min(100,n/m.goal*100)}%"></i></div></div><strong>${done?"DONE":`${n}/${m.goal}`}</strong>`;weekly.append(row);}root.append(weekly);
 const cosmeticTitle=document.createElement("h3");cosmeticTitle.textContent="EQUIPPED COSMETICS";root.append(cosmeticTitle);
 const cosmeticRow=document.createElement("div");cosmeticRow.className="pass-cosmetics";
 const weapon=document.createElement("select");weapon.setAttribute("aria-label","Weapon skin");for(const id of careerProfile.ownedWeaponSkins){const o=document.createElement("option");o.value=id;o.textContent=({standard:"STANDARD WEAPON",pulse_blue:"PULSE BLUE",hazard:"HAZARD STRIPE",arctic:"ARCTIC",goldline:"GOLDLINE"})[id]||id.toUpperCase();weapon.append(o);}weapon.value=careerProfile.weaponSkin||"standard";weapon.addEventListener("change",()=>{careerProfile.weaponSkin=weapon.value;saveProfile();});
 const effect=document.createElement("select");effect.setAttribute("aria-label","Elimination effect");for(const id of ["classic",...(careerProfile.ownedEffects||[])]){const o=document.createElement("option");o.value=id;o.textContent=({classic:"CLASSIC KILL FEED",ion_burst:"ION BURST",pixel_pop:"PIXEL POP",void_rift:"VOID RIFT",neon_spark:"NEON SPARK"})[id]||id.toUpperCase();effect.append(o);}effect.value=careerProfile.killEffect||"classic";effect.addEventListener("change",()=>{careerProfile.killEffect=effect.value;saveProfile();});cosmeticRow.append(weapon,effect);root.append(cosmeticRow);
}
function openBattlePass(){renderBattlePass();$("battlePassOverlay")?.classList.remove("hidden");}
function closeBattlePass(){$("battlePassOverlay")?.classList.add("hidden");}
function renderProfile(){
 const root=$("profileContent");if(!root)return;ensureDailyMissions();ensureWeeklyMissions();syncProfileUnlocks();
 const level=getProgressState().level;careerProfile.level=level;
 const stat=(label,value)=>`<div class="profile-stat"><small>${label}</small><strong>${Number(value||0).toLocaleString()}</strong></div>`;
 root.innerHTML="";
 const head=document.createElement("div");head.className="profile-summary";
 const name=document.createElement("h2");name.textContent=$("callsign")?.value||"PLAYER";
 const rank=document.createElement("p");rank.textContent=`LEVEL ${level} · ${currentSkin().name}`;
 head.append(name,rank);root.append(head);
 const stats=document.createElement("div");stats.className="profile-stats";
 stats.innerHTML=stat("ELIMINATIONS",careerProfile.kills)+stat("DEATHS",careerProfile.deaths)+stat("MATCHES",careerProfile.matches)+stat("WINS",careerProfile.wins)+stat("DAMAGE",careerProfile.damage)+stat("TOTAL XP",careerProfile.totalXP);root.append(stats);
 const skinTitle=document.createElement("h3");skinTitle.textContent="SKIN COLLECTION";root.append(skinTitle);
 const skins=document.createElement("div");skins.className="profile-skins";
 for(const skin of SKIN_UNLOCKS){const item=document.createElement("button");item.type="button";item.className="profile-skin";item.dataset.profileSkin=skin.id;item.disabled=!careerProfile.unlocked.includes(skin.id);item.style.setProperty("--skin-color",`#${PLAYER_SKINS.find(x=>x.id===skin.id).color.toString(16).padStart(6,"0")}`);item.textContent=`${skin.id.toUpperCase()} · ${item.disabled?skin.rule:(selectedSkinId===skin.id?"EQUIPPED":"EQUIP")}`;skins.append(item);}root.append(skins);
 const missionHead=document.createElement("h3");missionHead.textContent="DAILY MISSIONS";root.append(missionHead);
 const missions=document.createElement("div");missions.className="profile-list";
 for(const m of DAILY_TEMPLATES){const progress=careerProfile.missionProgress[m.id]||0,done=careerProfile.completedMissions.includes(m.id);const row=document.createElement("div");row.className="profile-list-item";const label=document.createElement("div");label.innerHTML=`<b>${m.title}</b><small>${m.desc} · +${m.reward} COINS</small>`;const val=document.createElement("strong");val.textContent=done?"COMPLETE":`${progress}/${m.goal}`;row.append(label,val);missions.append(row);}root.append(missions);
 const achHead=document.createElement("h3");achHead.textContent="ACHIEVEMENTS";root.append(achHead);
 const achievements=document.createElement("div");achievements.className="profile-list";
 for(const a of ACHIEVEMENTS){const done=careerProfile.achievements.includes(a.id);const row=document.createElement("div");row.className="profile-list-item";const label=document.createElement("div");label.innerHTML=`<b>${a.name}</b><small>${a.desc}</small>`;const val=document.createElement("strong");val.textContent=done?"UNLOCKED":`+${a.reward} COINS`;row.append(label,val);achievements.append(row);}root.append(achievements);
}
function openProfile(){renderProfile();$("profileOverlay")?.classList.remove("hidden");}
function closeProfile(){$("profileOverlay")?.classList.add("hidden");}

const HOME_KEY="neonArenaMyHomeV1";
const HOME_DECOR=[
 {id:"garden",icon:"🌳",name:"NEON GARDEN",cost:180,frags:0,desc:"A landscaped front garden"},
 {id:"drive",icon:"🚗",name:"HOLOGRAPHIC DRIVE",cost:260,frags:3,desc:"A glowing driveway"},
 {id:"lights",icon:"💡",name:"ROOF LIGHTS",cost:320,frags:5,desc:"Animated neon roof lighting"},
 {id:"pool",icon:"🏊",name:"ROOFTOP POOL",cost:650,frags:10,desc:"A luxury rooftop pool"},
 {id:"garage",icon:"🚘",name:"MEGA GARAGE",cost:800,frags:15,desc:"A premium vehicle bay"},
 {id:"tower",icon:"🏙️",name:"PENTHOUSE TOWER",cost:1200,frags:25,desc:"A second-story penthouse"},
 {id:"portal",icon:"🌀",name:"PORTAL GATE",cost:1600,frags:35,desc:"A signature neon entrance"},
 {id:"statue",icon:"🏆",name:"CHAMPION STATUE",cost:2200,frags:50,desc:"A monument to your frags"}
];
function loadHome(){try{return {...{created:false,style:"starter",decor:[],interior:[],defenses:[],buildMaterials:{wood:0,stone:0,dirt:0},upgrades:0,health:100,lastMaintainedAt:Date.now()},...JSON.parse(localStorage.getItem(HOME_KEY)||"{}")};}catch{return {created:false,style:"starter",decor:[],interior:[],defenses:[],buildMaterials:{wood:0,stone:0,dirt:0},upgrades:0,health:100,lastMaintainedAt:Date.now()};}}
let myHome=loadHome();
function saveHome(){try{localStorage.setItem(HOME_KEY,JSON.stringify(myHome));}catch{}if(myHome.communityId)homeApi("/api/homes/publish",homeSnapshot()).catch(()=>{});}
function homeBrowserKey(key){try{let v=localStorage.getItem(key);if(!v){v=crypto.randomUUID().replace(/-/g,"");localStorage.setItem(key,v);}return v;}catch{return "local-"+Math.random().toString(36).slice(2)+Date.now().toString(36);}}
const HOME_OWNER_KEY=homeBrowserKey("neonArenaHomeOwnerKey"), HOME_VOTER_KEY=homeBrowserKey("neonArenaHomeVoterKey");
async function homeApi(path,body){
 const response=await fetch(path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,cache:"no-store"});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||`Server error ${response.status}`);
 return data;
}
function homeSnapshot(){return {ownerKey:HOME_OWNER_KEY,name:$("callsign")?.value||"ARENA PLAYER",frags:careerProfile.kills||0,upgrades:myHome.upgrades||0,rank:homeRank(),decor:myHome.decor||[],interior:myHome.interior||[],defenses:myHome.defenses||[],buildMaterials:myHome.buildMaterials||{wood:0,stone:0,dirt:0},health:myHome.health??100,lastMaintainedAt:myHome.lastMaintainedAt||Date.now()};}
const HOME_DEFENSES=[
 {id:"cameras",icon:"📹",name:"SECURITY CAMERAS",cost:450,frags:5,desc:"Surveillance reduces raid and bot damage"},
 {id:"laserFence",icon:"🔴",name:"LASER PERIMETER",cost:700,frags:10,desc:"A perimeter grid slows down raiders"},
 {id:"turret",icon:"🛡️",name:"GUARD TURRET",cost:1250,frags:20,desc:"May repel a player raid before damage is dealt"},
 {id:"shield",icon:"🔷",name:"NEON SHIELD GENERATOR",cost:1800,frags:35,desc:"A strong energy shield greatly reduces incoming damage"},
 {id:"reinforcedDoor",icon:"🚪",name:"REINFORCED SECURITY DOOR",cost:1050,frags:18,desc:"Armored entry reduces raid and bot damage"},
 {id:"alarm",icon:"🚨",name:"INTRUSION ALARM",cost:900,frags:15,desc:"Records attacks so you can review break-in alerts"}
];
const HOME_INTERIOR_ITEMS=[
 {id:"sofa",icon:"🛋️",name:"NEON SOFA",cost:220,frags:0,desc:"A comfy modular lounge"},
 {id:"table",icon:"🪑",name:"HOLO COFFEE TABLE",cost:140,frags:0,desc:"Glass table with a light core"},
 {id:"bed",icon:"🛏️",name:"CYBER BED",cost:420,frags:3,desc:"A floating bedroom centerpiece"},
 {id:"tv",icon:"📺",name:"WALL DISPLAY",cost:360,frags:5,desc:"An oversized animated-looking screen"},
 {id:"plant",icon:"🪴",name:"GLOW PLANT",cost:180,frags:2,desc:"Bioluminescent indoor greenery"},
 {id:"arcade",icon:"🕹️",name:"ARCADE CABINET",cost:620,frags:10,desc:"A retro gaming corner"},
 {id:"bookshelf",icon:"📚",name:"TECH LIBRARY",cost:480,frags:8,desc:"A wall of collectibles and books"},
 {id:"aquarium",icon:"🐠",name:"HOLO AQUARIUM",cost:900,frags:18,desc:"A glowing aquarium feature"},
 {id:"chandelier",icon:"💎",name:"CRYSTAL CHANDELIER",cost:1100,frags:25,desc:"A premium ceiling light"},
 {id:"trophy",icon:"🏆",name:"FRAG TROPHY CASE",cost:1300,frags:35,desc:"Showcase your arena legacy"}
];
let interiorRenderer=null,interiorScene=null,interiorCamera=null,interiorFrame=0,interiorDrag=null,interiorYaw=.55,interiorCleanup=null;
function buildInteriorRoom(canvas,items=[],owner="YOUR"){ 
 if(!canvas)return;
 if(interiorFrame)cancelAnimationFrame(interiorFrame);if(interiorRenderer){interiorCleanup?.();interiorCleanup=null;interiorRenderer.dispose();interiorRenderer=null;}
 const T=THREE;interiorScene=new T.Scene();interiorScene.background=new T.Color(0x080d1d);interiorScene.fog=new T.Fog(0x080d1d,18,34);
 interiorCamera=new T.PerspectiveCamera(48,1,.1,60);interiorCamera.position.set(8,6.3,9);interiorRenderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});interiorRenderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));interiorRenderer.shadowMap.enabled=true;interiorRenderer.outputColorSpace=T.SRGBColorSpace;
 interiorScene.add(new T.HemisphereLight(0x9bdfff,0x1a1738,2));const key=new T.DirectionalLight(0xffffff,2.4);key.position.set(-4,9,6);key.castShadow=true;interiorScene.add(key);
 const mat=(c,e=0x000000,ei=0,m=.25,r=.55)=>new T.MeshStandardMaterial({color:c,emissive:e,emissiveIntensity:ei,metalness:m,roughness:r});
 const floor=new T.Mesh(new T.BoxGeometry(12,.25,10),mat(0x26344c,0x101c35,.35,.35));floor.position.y=-.13;floor.receiveShadow=true;interiorScene.add(floor);
 const wallMat=mat(0x18253c,0x102b50,.38,.25),trim=mat(0x55eaff,0x32cfff,1,.45),back=new T.Mesh(new T.BoxGeometry(12,5,.22),wallMat);back.position.set(0,2.35,-4.9);interiorScene.add(back);
 for(const [x,z,rot] of [[-5.9,0,0],[5.9,0,0]]){const w=new T.Mesh(new T.BoxGeometry(.22,5,10),wallMat);w.position.set(x,2.35,z);interiorScene.add(w);}
 const ceiling=new T.Mesh(new T.BoxGeometry(12,.18,10),mat(0x101a2e));ceiling.position.y=4.9;interiorScene.add(ceiling);
 const strip=new T.Mesh(new T.BoxGeometry(11.6,.07,.08),new T.MeshBasicMaterial({color:0x55eaff}));strip.position.set(0,4.55,-4.72);interiorScene.add(strip);
 // window panels, no exterior actors or bots
 for(const x of [-3.8,3.8]){const win=new T.Mesh(new T.BoxGeometry(2.1,1.8,.08),new T.MeshBasicMaterial({color:0x1d7899,transparent:true,opacity:.48}));win.position.set(x,2.9,-4.76);interiorScene.add(win);const frame=new T.Mesh(new T.BoxGeometry(2.2,.07,.1),trim);frame.position.set(x,2,-4.68);interiorScene.add(frame);}
 const addBox=(x,y,z,sx,sy,sz,color,glow=0)=>{const o=new T.Mesh(new T.BoxGeometry(sx,sy,sz),mat(color,glow,glow?1:0,.35));o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;interiorScene.add(o);return o;};
 const addGlow=(x,y,z,rad,color)=>{const o=new T.Mesh(new T.SphereGeometry(rad,16,12),new T.MeshBasicMaterial({color}));o.position.set(x,y,z);interiorScene.add(o);};
 // starter furnishing anchors plus purchased items, arranged around the room
 const positions={sofa:[-2.5,.55,-2.1],table:[0,.28,-.2],bed:[2.3,.38,-2.4],tv:[0,2.2,-4.55],plant:[-4.7,.65,-3.3],arcade:[4.55,1,-2.8],bookshelf:[-4.8,1.35,1.3],aquarium:[4.6,1.25,1.3],chandelier:[0,4.25,0],trophy:[0,1.2,-4.5]};
 for(const id of items){const p=positions[id];if(!p)continue;const [x,y,z]=p;
  if(id==="sofa"){addBox(x,y,z,2.5,.65,1.05,0x253d5a,0x123c65);addBox(x,y+.55,z-.34,2.5,.85,.3,0x345879);for(const dx of [-.9,.9])addBox(x+dx,.2,z,.16,.4,.95,0x101827);}
  if(id==="table"){addBox(x,y,z,1.7,.13,1.05,0x243d57,0x164c6a);for(const dx of [-.65,.65])addBox(x+dx,.12,z,.08,.25,.08,0x9adfff);}
  if(id==="bed"){addBox(x,y,z,2.4,.35,2,0x293957,0x34225e);addBox(x,y+.24,z-.55,2.25,.18,.9,0x9a70ff,0x694cff);addBox(x,y+.52,z-.82,2.3,.65,.18,0x526b91);}
  if(id==="tv"){addBox(x,y,z,3.3,1.65,.18,0x020611,0x0c254c);addBox(x,y,z+.11,3.05,1.4,.035,0x1b9eb8,0x19a8df);}
  if(id==="plant"){addBox(x,.32,z,.55,.65,.55,0x30465a);for(let i=0;i<5;i++){const leaf=new T.Mesh(new T.ConeGeometry(.22,.9,7),mat(0x42e6b2,0x19bd8a,.8));leaf.position.set(x+Math.sin(i*1.25)*.25,1.05+Math.cos(i)*.12,z+Math.cos(i*1.25)*.22);leaf.rotation.z=Math.sin(i)*.3;interiorScene.add(leaf);}}
  if(id==="arcade"){addBox(x,y,z,.85,1.8,.7,0x202b48,0x4b1e86);addBox(x,y+.45,z+.37,.58,.55,.04,0x37e8ff,0x36bfff);}
  if(id==="bookshelf"){addBox(x,y,z,.45,2.6,2.4,0x263a56);for(let j=0;j<4;j++)addBox(x+.25,y-1+j*.55,z,.05,.06,2.2,0x64dfff);}
  if(id==="aquarium"){addBox(x,y,z,1.9,1.35,.75,0x123e58,0x0e8bb7);addGlow(x,y,z+.4,.38,0x46efff);}
  if(id==="chandelier"){const c=new T.Mesh(new T.OctahedronGeometry(.7),new T.MeshBasicMaterial({color:0x9f7aff}));c.position.set(x,y,z);interiorScene.add(c);}
  if(id==="trophy"){addBox(x,y-.5,z,1.7,.8,.35,0x25364c);const cup=new T.Mesh(new T.CylinderGeometry(.18,.35,.65,12),mat(0xffd46b,0xffb52e,.9,.3));cup.position.set(x,y+.15,z);interiorScene.add(cup);}
 }
 const resize=()=>{const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);interiorCamera.aspect=w/h;interiorCamera.updateProjectionMatrix();interiorRenderer.setSize(w,h,false);};resize();
 // First-person home exploration: no bots, weapons, damage, or match systems.
 let walkMode=false,walkYaw=0,walkPitch=0,walkY=1.65,verticalVelocity=0,lastStep=performance.now();
 const walkKeys=new Set();
 const controls=canvas.parentElement.querySelector('.home-walk-controls');
 const modeBtn=controls?.querySelector('[data-home-mode]');
 const help=controls?.querySelector('[data-home-help]');
 const clampPosition=()=>{interiorCamera.position.x=THREE.MathUtils.clamp(interiorCamera.position.x,-5.25,5.25);interiorCamera.position.z=THREE.MathUtils.clamp(interiorCamera.position.z,-4.25,4.25);};
 const setOrbit=()=>{walkMode=false;if(document.pointerLockElement===canvas)document.exitPointerLock();if(modeBtn)modeBtn.textContent='▶ WALK AROUND';if(help)help.textContent='DRAG TO ROTATE · CLICK WALK AROUND TO EXPLORE';interiorCamera.position.set(Math.sin(interiorYaw)*13,6.2,Math.cos(interiorYaw)*13);interiorCamera.lookAt(0,2,0);};
 const setWalk=()=>{walkMode=true;walkYaw=0;walkPitch=0;walkY=1.65;verticalVelocity=0;walkKeys.clear();interiorCamera.position.set(0,walkY,3.65);interiorCamera.rotation.order='YXZ';interiorCamera.rotation.set(0,0,0);if(modeBtn)modeBtn.textContent='◉ WALK MODE ON · EXIT';if(help)help.textContent='WASD / ARROWS MOVE · MOUSE LOOK · SPACE JUMP · ESC RELEASE MOUSE';canvas.focus();};
 modeBtn?.addEventListener('click',()=>walkMode?setOrbit():setWalk());
 const down=e=>{if(walkMode){if(e.button===0&&!document.pointerLockElement)canvas.requestPointerLock?.();return;}interiorDrag={x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);};
 const move=e=>{if(walkMode)return;if(!interiorDrag)return;interiorYaw+=(e.clientX-interiorDrag.x)*.008;interiorDrag={x:e.clientX,y:e.clientY};interiorCamera.position.set(Math.sin(interiorYaw)*13,6.2,Math.cos(interiorYaw)*13);interiorCamera.lookAt(0,2,0);};
 const up=()=>interiorDrag=null;canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);
 const keyDown=e=>{if(!walkMode||!['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))return;e.preventDefault();walkKeys.add(e.code);if(e.code==='Space'&&walkY<=1.651)verticalVelocity=4.8;};
 const keyUp=e=>walkKeys.delete(e.code);document.addEventListener('keydown',keyDown,true);document.addEventListener('keyup',keyUp,true);
 const mouseMove=e=>{if(walkMode&&document.pointerLockElement===canvas){walkYaw-=e.movementX*.0025;walkPitch=THREE.MathUtils.clamp(walkPitch-e.movementY*.0022,-1.25,1.25);interiorCamera.rotation.set(walkPitch,walkYaw,0,'YXZ');}};document.addEventListener('mousemove',mouseMove);
 const lockChange=()=>{if(walkMode&&document.pointerLockElement!==canvas&&modeBtn){modeBtn.textContent='▶ RESUME WALKING';if(help)help.textContent='CLICK RESUME WALKING · WASD / ARROWS MOVE · MOUSE LOOK';}};document.addEventListener('pointerlockchange',lockChange);
 const animate=()=>{if(!interiorRenderer)return;interiorFrame=requestAnimationFrame(animate);const now=performance.now(),dt=Math.min(.05,(now-lastStep)/1000);lastStep=now;
  if(walkMode){const f=(walkKeys.has('KeyW')||walkKeys.has('ArrowUp')?1:0)-(walkKeys.has('KeyS')||walkKeys.has('ArrowDown')?1:0),r=(walkKeys.has('KeyD')||walkKeys.has('ArrowRight')?1:0)-(walkKeys.has('KeyA')||walkKeys.has('ArrowLeft')?1:0);const len=Math.hypot(f,r)||1;const speed=4.4*dt;interiorCamera.position.x+=(-Math.sin(walkYaw)*f+Math.cos(walkYaw)*r)/len*speed;interiorCamera.position.z+=(-Math.cos(walkYaw)*f-Math.sin(walkYaw)*r)/len*speed;clampPosition();verticalVelocity-=12*dt;walkY=Math.max(1.65,walkY+verticalVelocity*dt);if(walkY<=1.65)verticalVelocity=0;interiorCamera.position.y=walkY;interiorCamera.rotation.set(walkPitch,walkYaw,0,'YXZ');}
  interiorRenderer.render(interiorScene,interiorCamera);};animate();
 interiorCleanup=()=>{walkKeys.clear();document.removeEventListener('keydown',keyDown,true);document.removeEventListener('keyup',keyUp,true);document.removeEventListener('mousemove',mouseMove);document.removeEventListener('pointerlockchange',lockChange);canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up);if(document.pointerLockElement===canvas)document.exitPointerLock();};
}
function renderHomeInterior(root,home=myHome,visitor=false){
 const section=document.createElement("section");section.className="home-interior-section";const head=document.createElement("div");head.className="home-interior-head";const title=document.createElement("h3");title.textContent=visitor?`${home.name||"PLAYER"}'S 3D INTERIOR`:"YOUR 3D INTERIOR";const sub=document.createElement("p");sub.textContent="Walk freely through this bot-free home. No combat, just exploring.";head.append(title,sub);section.append(head);
 const controls=document.createElement("div");controls.className="home-walk-controls";const mode=document.createElement("button");mode.type="button";mode.dataset.homeMode="1";mode.textContent="▶ WALK AROUND";const help=document.createElement("span");help.dataset.homeHelp="1";help.textContent="WASD / ARROWS MOVE · MOUSE LOOK · SPACE JUMP";controls.append(mode,help);section.append(controls);
 const canvas=document.createElement("canvas");canvas.className="home-interior-canvas";canvas.tabIndex=0;canvas.setAttribute("aria-label","Walkable 3D home interior. Click to capture mouse, use WASD to walk.");section.append(canvas);
 const owned=home.interior||[];const count=document.createElement("div");count.className="home-interior-count";count.textContent=`${owned.length} INTERIOR ITEMS · ${visitor?"VISITOR MODE":"DECORATION MODE"}`;section.append(count);
 if(!visitor){const catalog=document.createElement("div");catalog.className="home-interior-grid";for(const item of HOME_INTERIOR_ITEMS){const has=owned.includes(item.id),unlocked=(careerProfile.kills||0)>=item.frags;const card=document.createElement("article");card.className="home-decor-card";const icon=document.createElement("strong");icon.textContent=item.icon;const name=document.createElement("b");name.textContent=item.name;const desc=document.createElement("small");desc.textContent=has?item.desc:unlocked?`${item.desc} · ${item.cost} COINS`:`UNLOCK AT ${item.frags} FRAGS`;const btn=document.createElement("button");btn.textContent=has?"INSTALLED":unlocked?`ADD · ${item.cost}`:"🔒 LOCKED";btn.disabled=has||!unlocked||coins<item.cost;btn.addEventListener("click",()=>{if(has||!unlocked||coins<item.cost)return;coins-=item.cost;myHome.interior||=[];myHome.interior.push(item.id);saveWallet();saveHome();updateWalletUI();renderMyHome();});card.append(icon,name,desc,btn);catalog.append(card);}section.append(catalog);}
 root.append(section);requestAnimationFrame(()=>buildInteriorRoom(canvas,owned,home.name||"YOUR"));
}
async function publishMyHome(){
 
 try{const result=await homeApi("/api/homes/publish",homeSnapshot());myHome.communityId=result.id;saveHome();if(typeof feed==="function")feed("HOME PUBLISHED TO THE COMMUNITY!");await renderCommunityHomes();}
 catch(error){alert(`Could not publish your home: ${error.message}. Open the hosted multiplayer version to share homes.`);}
}
async function renderCommunityHomes(){
 const root=$("communityHomes");if(!root)return;root.replaceChildren();
 const heading=document.createElement("h3");heading.textContent="VISIT THE NEIGHBORHOOD";root.append(heading);
 const actions=document.createElement("div");actions.className="home-community-actions";
 const publish=document.createElement("button");publish.className="primary";publish.textContent="↗ PUBLISH / UPDATE MY HOME";publish.disabled=!myHome.created;publish.addEventListener("click",publishMyHome);
 const refresh=document.createElement("button");refresh.textContent="↻ REFRESH HOMES";refresh.addEventListener("click",renderCommunityHomes);actions.append(publish,refresh);root.append(actions);
 const status=document.createElement("p");status.className="home-note";status.textContent="Loading player homes from the online neighborhood…";root.append(status);
 try{
  const data=await homeApi("/api/homes");status.remove();const ownPublished=data.homes?.find(x=>String(x.ownerKey||"")===String(HOME_OWNER_KEY));if(ownPublished){myHome.health=ownPublished.health??100;if(ownPublished.destroyed){myHome={created:false,style:"starter",decor:[],interior:[],upgrades:0,health:100,lastMaintainedAt:Date.now()};}try{localStorage.setItem(HOME_KEY,JSON.stringify(myHome));}catch{}}
  if(!data.homes?.length){const empty=document.createElement("div");empty.className="home-community-empty";empty.textContent="No homes published yet. Be the first to open your doors!";root.append(empty);return;}
  for(const h of data.homes){
   const card=document.createElement("article");card.className="home-community-card";
   const preview=document.createElement("div");preview.className=`home-preview home-rank-${Math.max(0,Math.min(5,h.rank||0))}`;
   const house=document.createElement("div");house.className=`home-house home-style-${h.rank||0}`;house.innerHTML='<div class="home-roof"></div><div class="home-upper"></div><div class="home-lower"><i></i><i></i><i></i></div><div class="home-door"></div><div class="home-steps"></div>';preview.append(house);
   const icons={garden:"🌳",drive:"🚗",lights:"💡",pool:"🏊",garage:"🚘",tower:"🏙️",portal:"🌀",statue:"🏆"};
   (h.decor||[]).forEach(id=>{const prop=document.createElement("span");prop.className=`home-prop prop-${id}`;prop.textContent=icons[id]||"✦";preview.append(prop);});
   const plate=document.createElement("div");plate.className="home-nameplate";plate.textContent=`${h.name}'S HOME`;preview.append(plate);
   const info=document.createElement("div");info.className="home-community-info";
   const name=document.createElement("b");name.textContent=h.name;const meta=document.createElement("small");meta.textContent=`${h.frags||0} FRAGS · ${h.upgrades||0} UPGRADES · ${h.decor?.length||0} DECOR · ${h.health??100}% INTEGRITY · ${h.defenses?.length||0} DEFENSES`;
   const rating=document.createElement("strong");rating.textContent=`★ ${h.rating||"NEW"} (${h.ratingCount||0}) · ${h.visits||0} VISITS`;
   const controls=document.createElement("div");controls.className="home-community-controls";
   const visit=document.createElement("button");visit.textContent=h.destroyed?"DESTROYED":"VISIT HOME";visit.disabled=!!h.destroyed;visit.addEventListener("click",async()=>{try{await homeApi(`/api/homes/${h.id}/visit`,{voter:HOME_VOTER_KEY});showCommunityHome(h);}catch(e){alert(e.message);}});
   const score=document.createElement("select");score.setAttribute("aria-label",`Rate ${h.name}'s home`);score.innerHTML='<option value="5">★★★★★ 5</option><option value="4">★★★★ 4</option><option value="3">★★★ 3</option><option value="2">★★ 2</option><option value="1">★ 1</option>';
   const rate=document.createElement("button");rate.textContent="RATE";rate.addEventListener("click",async()=>{try{await homeApi(`/api/homes/${h.id}/rate`,{voter:HOME_VOTER_KEY,score:Number(score.value)});rate.textContent="RATED ✓";rate.disabled=true;await renderCommunityHomes();}catch(e){alert(e.message);}});
   const raid=document.createElement("button");raid.textContent=`⚔ RAID · ${HOME_RAID_COST} COINS`;raid.disabled=String(h.ownerKey||"")===String(HOME_OWNER_KEY)||h.destroyed;raid.addEventListener("click",()=>raidPlayerHome(h));controls.append(visit,score,rate,raid);info.append(name,meta,rating,controls);card.append(preview,info);root.append(card);
  }
 }catch(error){status.textContent=`Community homes are available on the hosted multiplayer server. ${error.message}`;}
}
function showCommunityHome(home){
 const old=$("communityVisitPreview");old?.remove();
 const panel=document.createElement("div");panel.id="communityVisitPreview";panel.className="home-visit-panel";
 const title=document.createElement("h3");title.textContent=`VISITING ${home.name.toUpperCase()}'S HOME`;
 const preview=document.createElement("div");preview.className=`home-preview home-rank-${home.rank||0}`;
 const house=document.createElement("div");house.className="home-house";house.innerHTML='<div class="home-roof"></div><div class="home-upper"></div><div class="home-lower"><i></i><i></i><i></i></div><div class="home-door"></div><div class="home-steps"></div>';preview.append(house);
 const icons={garden:"🌳",drive:"🚗",lights:"💡",pool:"🏊",garage:"🚘",tower:"🏙️",portal:"🌀",statue:"🏆"};
 (home.decor||[]).forEach(id=>{const prop=document.createElement("span");prop.className=`home-prop prop-${id}`;prop.textContent=icons[id]||"✦";preview.append(prop);});
 const close=document.createElement("button");close.textContent="BACK TO NEIGHBORHOOD";close.addEventListener("click",()=>{panel.remove();if(interiorRenderer){interiorCleanup?.();interiorCleanup=null;interiorRenderer.dispose();interiorRenderer=null;cancelAnimationFrame(interiorFrame);}});panel.append(title,preview);renderHomeInterior(panel,home,true);panel.append(close);
 $("communityHomes")?.prepend(panel);panel.scrollIntoView({behavior:"smooth",block:"nearest"});
}

const HOME_MAINTENANCE_COST=150, HOME_RAID_COST=300;
function applyHomeDecay(){if(!myHome.created)return;const now=Date.now(),last=myHome.lastMaintainedAt||now,days=Math.max(0,(now-last)/86400000);if(days>7){const defenses=myHome.defenses||[];const reduction=(defenses.includes("cameras")?1:0)+(defenses.includes("laserFence")?2:0)+(defenses.includes("shield")?3:0)+(defenses.includes("reinforcedDoor")?1:0);const damage=Math.floor((days-7)*Math.max(2,8-reduction));myHome.health=Math.max(0,100-damage);if(myHome.health<=0){myHome={created:false,style:"starter",decor:[],interior:[],upgrades:0,health:100,lastMaintainedAt:now};try{localStorage.setItem(HOME_KEY,JSON.stringify(myHome));}catch{}if(typeof feed==="function")feed("BOT RAIDERS DESTROYED YOUR UNMAINTAINED HOME · START FRESH");return;} } }
async function maintainMyHome(){applyHomeDecay();if(!myHome.created)return;if(coins<HOME_MAINTENANCE_COST){alert(`Maintenance costs ${HOME_MAINTENANCE_COST} coins.`);return;}coins-=HOME_MAINTENANCE_COST;myHome.health=100;myHome.lastMaintainedAt=Date.now();saveWallet();saveHome();updateWalletUI();if(myHome.communityId){try{await homeApi(`/api/homes/${myHome.communityId}/maintain`,{ownerKey:HOME_OWNER_KEY});}catch(e){console.warn("Home upkeep sync:",e.message);}}renderMyHome();}
async function raidPlayerHome(home){if(coins<HOME_RAID_COST){alert(`A raid costs ${HOME_RAID_COST} coins.`);return;}if(!confirm(`Raid ${home.name}'s home for ${HOME_RAID_COST} coins? A successful raid damages its structure.`))return;try{const result=await homeApi(`/api/homes/${home.id}/raid`,{raiderKey:HOME_OWNER_KEY});coins-=HOME_RAID_COST;saveWallet();updateWalletUI();alert(result.blocked?`DEFENSES HELD! ${home.name}'s guard turret repelled the raid.`:result.destroyed?`Raid successful! ${home.name}'s home was destroyed.`:`Raid successful! Home integrity is now ${result.health}%. ${result.damage||0}% damage dealt.`);await renderCommunityHomes();}catch(e){alert(`Raid failed: ${e.message}`);}}
function homeRank(){return Math.min(5,Math.floor((careerProfile.kills||0)/10)+Math.floor((myHome.upgrades||0)/2));}
function renderMyHome(){
 const root=$("myHomeContent");if(!root)return;applyHomeDecay();root.replaceChildren();const stash=myHome.buildMaterials||{wood:0,stone:0,dirt:0};const stashLine=document.createElement("div");stashLine.className="home-upgrade-strip";stashLine.textContent=`BUILD MATERIALS · WOOD ${stash.wood||0} · STONE ${stash.stone||0} · DIRT ${stash.dirt||0}`;root.append(stashLine);
 const kills=careerProfile.kills||0,rank=homeRank(),decorCount=(myHome.decor||[]).length;
 const stats=document.createElement("div");stats.className="home-stats";stats.innerHTML=`<span><b>${kills}</b><small>CAREER FRAGS</small></span><span><b>${decorCount}</b><small>DECOR ITEMS</small></span><span><b>${myHome.upgrades||0}</b><small>HOME UPGRADES</small></span><span><b>${rank+1}</b><small>HOME CLASS</small></span>`;root.append(stats);
 if(!myHome.created){const intro=document.createElement("div");intro.className="home-create-card";intro.innerHTML='<div class="home-create-icon">⌂</div><h3>YOUR OWN CORNER OF THE GRID</h3><p>Create a free starter plot. Earn frags to unlock bigger home styles, then spend match coins on decorations and upgrades.</p>';const create=document.createElement("button");create.className="primary";create.textContent="＋ CREATE MY HOME PLOT";create.addEventListener("click",()=>{myHome.created=true;saveHome();renderMyHome();});intro.append(create);root.append(intro);const community=document.createElement("div");community.id="communityHomes";root.append(community);renderCommunityHomes();return;}
 const preview=document.createElement("div");preview.className=`home-preview home-rank-${rank}`;const house=document.createElement("div");house.className=`home-house home-style-${rank}`;house.innerHTML='<div class="home-roof"></div><div class="home-upper"></div><div class="home-lower"><i></i><i></i><i></i></div><div class="home-door"></div><div class="home-steps"></div>';preview.append(house);
 const decoMap={garden:'🌳',drive:'🚗',lights:'💡',pool:'🏊',garage:'🚘',tower:'🏙️',portal:'🌀',statue:'🏆'};
 (myHome.decor||[]).forEach(id=>{const item=document.createElement("span");item.className=`home-prop prop-${id}`;item.textContent=decoMap[id]||"✦";preview.append(item);});
 const flag=document.createElement("div");flag.className="home-nameplate";flag.textContent=`${($('callsign')?.value||'PLAYER').toUpperCase()}'S HOME · ${['STARTER PLOT','NEON COTTAGE','MODERN VILLA','SKYLINE MANSION','LUXURY ESTATE','APEX PENTHOUSE'][rank]}`;preview.append(flag);root.append(preview);
 renderHomeInterior(root,myHome,false);
 const upkeep=document.createElement("div");upkeep.className="home-upgrade-strip home-upkeep-strip";const integrity=document.createElement("span");integrity.textContent=`HOUSE INTEGRITY · ${myHome.health??100}%`;const maintain=document.createElement("button");maintain.textContent=`MAINTAIN · ${HOME_MAINTENANCE_COST} COINS`;maintain.disabled=coins<HOME_MAINTENANCE_COST||(myHome.health??100)>=100&&Date.now()-(myHome.lastMaintainedAt||Date.now())<86400000;maintain.addEventListener("click",maintainMyHome);const days=Math.max(0,(Date.now()-(myHome.lastMaintainedAt||Date.now()))/86400000);const warning=document.createElement("small");warning.textContent=days<7?`BOT PATROLS: SAFE · MAINTENANCE DUE IN ${Math.ceil(7-days)} DAYS`:`BOT RAIDERS ACTIVE · ${Math.max(0,Math.floor(100-(days-7)*8))}% ESTIMATED INTEGRITY`;upkeep.append(integrity,maintain,warning);root.append(upkeep);
 const upgrades=document.createElement("div");upgrades.className="home-upgrade-strip";const upgrade=document.createElement("button");upgrade.textContent=`UPGRADE HOME · ${500+(myHome.upgrades||0)*350} COINS`;upgrade.disabled=coins<500+(myHome.upgrades||0)*350||rank>=5;upgrade.addEventListener("click",()=>{const cost=500+(myHome.upgrades||0)*350;if(coins<cost||rank>=5)return;coins-=cost;myHome.upgrades=(myHome.upgrades||0)+1;saveWallet();saveHome();updateWalletUI();renderMyHome();});const wallet=document.createElement("span");wallet.textContent=`${coins.toLocaleString()} COINS · ${kills} FRAGS`;upgrades.append(wallet,upgrade);root.append(upgrades);
 const defenseTitle=document.createElement("h3");defenseTitle.textContent="🔐 HOME SECURITY SYSTEMS";root.append(defenseTitle);
 const defenseSummary=document.createElement("p");defenseSummary.className="home-note";defenseSummary.textContent=`INSTALLED: ${(myHome.defenses||[]).length}/${HOME_DEFENSES.length} SYSTEMS · DEFENSES PROTECT AGAINST PLAYER RAIDS AND BOT ATTACKS`;root.append(defenseSummary);
 const defenseGrid=document.createElement("div");defenseGrid.className="home-decor-grid home-defense-grid";
 for(const item of HOME_DEFENSES){const owned=(myHome.defenses||[]).includes(item.id),unlocked=kills>=item.frags;const card=document.createElement("div");card.className="home-decor-card home-defense-card";const icon=document.createElement("strong");icon.textContent=item.icon;const name=document.createElement("b");name.textContent=item.name;const desc=document.createElement("small");desc.textContent=owned?`${item.desc} · ACTIVE`:unlocked?`${item.desc} · ${item.cost} COINS`:`UNLOCK AT ${item.frags} FRAGS`;const buy=document.createElement("button");buy.textContent=owned?"🟢 ACTIVE":unlocked?`INSTALL · ${item.cost} COINS`:`🔒 ${item.frags} FRAGS`;buy.disabled=owned||!unlocked||coins<item.cost;buy.addEventListener("click",()=>{if(owned||!unlocked||coins<item.cost)return;coins-=item.cost;myHome.defenses||=[];myHome.defenses.push(item.id);saveWallet();saveHome();updateWalletUI();renderMyHome();});card.append(icon,name,desc,buy);defenseGrid.append(card);}root.append(defenseGrid);
 const title=document.createElement("h3");title.textContent="DECORATE YOUR PLOT";root.append(title);const grid=document.createElement("div");grid.className="home-decor-grid";
 for(const item of HOME_DECOR){const owned=(myHome.decor||[]).includes(item.id),unlocked=kills>=item.frags;const card=document.createElement("div");card.className="home-decor-card";const icon=document.createElement("strong");icon.textContent=item.icon;const name=document.createElement("b");name.textContent=item.name;const desc=document.createElement("small");desc.textContent=unlocked?item.desc:`UNLOCK AT ${item.frags} FRAGS`;const buy=document.createElement("button");buy.textContent=owned?"INSTALLED":unlocked?`ADD · ${item.cost} COINS`:`🔒 ${item.frags} FRAGS`;buy.disabled=owned||!unlocked||coins<item.cost;buy.addEventListener("click",()=>{if(owned||!unlocked||coins<item.cost)return;coins-=item.cost;myHome.decor.push(item.id);saveWallet();saveHome();updateWalletUI();renderMyHome();});card.append(icon,name,desc,buy);grid.append(card);}root.append(grid);
 const note=document.createElement("p");note.className="home-note";note.textContent="Your home, frags, upgrades, and decorations are saved in this browser. More career frags unlock higher-end decor and improve your home's appearance.";root.append(note);const community=document.createElement("div");community.id="communityHomes";root.append(community);renderCommunityHomes();
}
function openMyHome(){renderMyHome();$("myHomeOverlay")?.classList.remove("hidden");}
function closeMyHome(){$("myHomeOverlay")?.classList.add("hidden");if(interiorRenderer){interiorCleanup?.();interiorCleanup=null;interiorRenderer.dispose();interiorRenderer=null;cancelAnimationFrame(interiorFrame);}}

let selectedSkinId=(()=>{try{return localStorage.getItem("neonArenaSkin")||"cyan";}catch{return "cyan";}})();
let matchKills=0,matchDeaths=0,matchDamage=0,matchEmotes=0;
let killFeedEnabled=(()=>{try{return localStorage.getItem("neonArenaKillFeed")!=="false";}catch{return true;}})();
function currentSkin(){return PLAYER_SKINS.find(v=>v.id===selectedSkinId)||PLAYER_SKINS[0];}
function initPlayerCustomization(){syncProfileUnlocks();const toggle=$("killFeedToggle");if(toggle){toggle.checked=killFeedEnabled;toggle.addEventListener("change",()=>{killFeedEnabled=toggle.checked;try{localStorage.setItem("neonArenaKillFeed",String(killFeedEnabled));}catch{};$("killFeed")?.classList.toggle("hidden",!killFeedEnabled);});}}
function addKillFeed(killer,victim){if(!killFeedEnabled)return;const box=$("killFeed");if(!box)return;const row=document.createElement("div");row.className=`kill-feed-row kill-effect-${careerProfile.killEffect||"classic"}`;const a=document.createElement("b"),b=document.createElement("b"),i=document.createElement("span");a.textContent=String(killer||"PLAYER").slice(0,18);b.textContent=String(victim||"RIVAL").slice(0,18);i.textContent=({ion_burst:"✹",pixel_pop:"▦",void_rift:"◉",neon_spark:"✧"})[careerProfile.killEffect]||"✦";row.append(a,i,b);box.prepend(row);while(box.children.length>5)box.lastElementChild.remove();setTimeout(()=>row.remove(),5200);}
function triggerEmote(id="wave"){const icon=({wave:"👋",gg:"GG!",dance:"♪ DANCE ♪",taunt:"⚡"})[id]||"👋";matchEmotes++;recordCareer("emotes");feed(`EMOTE · ${icon}`);if((mode==="lan"||mode==="world")&&socket?.readyState===1)sendSocket({type:"emote",emote:id});const b=$("emoteBubble");if(b){b.textContent=icon;b.classList.remove("hidden");setTimeout(()=>b.classList.add("hidden"),1400);}}
function showMvpAward(){const box=$("mvpAward");if(!box)return;box.replaceChildren();const small=document.createElement("small"),strong=document.createElement("strong"),span=document.createElement("span");small.textContent="MATCH AWARD";strong.textContent=matchKills>=10?"ARENA MVP":matchKills>=5?"TOP FRAGGER":"MATCH CONTRIBUTOR";span.textContent=`${$("callsign")?.value||"PLAYER"} · ${matchKills} ELIMINATIONS`;box.append(small,strong,span);box.classList.remove("hidden");setTimeout(()=>box.classList.add("hidden"),6500);}
let renderer, scene, camera, clock, player, running=false, mode="bots", requestedCallsign="";
let motionBlurEnabled=(()=>{try{return localStorage.getItem("neonArenaMotionBlur")==="true";}catch{return false;}})();
let fpsLimit=(()=>{try{const n=Number(localStorage.getItem("neonArenaFPS"));return [30,60,90,120,0].includes(n)?n:60;}catch{return 60;}})();
let lastRenderAt=0,wallJumpVisual=0,lastBlurPosition=null;
let graphicsPreset=(()=>{try{return ["high","medium","low"].includes(localStorage.getItem("neonArenaGraphics"))?localStorage.getItem("neonArenaGraphics"):"high";}catch{return "high";}})();
const BOT_AI_TUNING={speed:1,jump:1,reaction:1};

const UI_THEMES={
  neon:{name:"CLASSIC NEON",cyan:"#54f6ff",pink:"#ff4eaa",ink:"#070b18",panel:"rgba(12,20,39,.94)",background:0x071326,floor:0x101c2c,grid:0x1e8396,wall:0x24384d,accent:0x54f6ff},
  cyber:{name:"CYBERPUNK",cyan:"#b78cff",pink:"#ff4fc8",ink:"#100719",panel:"rgba(25,10,35,.94)",background:0x160d25,floor:0x21152f,grid:0x7140a0,wall:0x39244f,accent:0xb78cff},
  synthwave:{name:"SYNTHWAVE",cyan:"#ffb45e",pink:"#ff5d9e",ink:"#170b25",panel:"rgba(31,12,38,.94)",background:0x21102f,floor:0x302044,grid:0x9b4d86,wall:0x49304f,accent:0xffb45e},
  arctic:{name:"ARCTIC",cyan:"#8be7ff",pink:"#9affd2",ink:"#071521",panel:"rgba(8,28,43,.94)",background:0x9ac7db,floor:0x849eae,grid:0x527f96,wall:0x9fb9c7,accent:0x8be7ff}
};
let activeTheme=(()=>{try{const t=localStorage.getItem("neonArenaTheme");return UI_THEMES[t]?t:"neon";}catch{return "neon";}})();
let parkourCheckpointMeshes=[],parkourCheckpointData=[],parkourCheckpointIndex=0,parkourPreviousArena=null;
let gripHeld=false;
let voiceEnabled=false, voiceStream=null, voicePeers=new Map(), voiceAudioElements=new Map(), voicePendingIce=new Map(), voiceButton=null, voiceVolumeTimer=null;
let socket=null, myId=null, remotes=new Map(), currentMusicByPlayer=new Map(), bots=[], shots=[], particles=[], lootItems=[], obstacles=[], itemSpawners=[], keys={}, jumpPressSerial=0, touchJumpBufferedUntil=0, yaw=0, pitch=0, playerTrailTimer=0, playerTrailHue=0, lastTrailPosition=null, potatoGrid=null, potatoCell=5.8, potatoOffsetX=0, potatoOffsetZ=0;
const gamepadState={connected:false,buttons:[],moveX:0,moveY:0,lookX:0,lookY:0};
function chatIsOpenForGamepad(){return !!$("chatPanel")?.classList.contains("chat-open");}
function pollXboxController(){
  const pads=navigator.getGamepads?.()||[];
  const pad=Array.from(pads).find(item=>item&&item.connected);
  gamepadState.connected=!!pad;
  if(!pad){gamepadState.moveX=gamepadState.moveY=gamepadState.lookX=gamepadState.lookY=0;keys.GamepadJump=keys.GamepadSlide=keys.GamepadGrip=false;return;}
  const axis=value=>Math.abs(value)<.16?0:Math.sign(value)*(Math.abs(value)-.16)/.84;
  gamepadState.moveX=axis(pad.axes[0]||0);gamepadState.moveY=axis(pad.axes[1]||0);
  gamepadState.lookX=axis(pad.axes[2]||0);gamepadState.lookY=axis(pad.axes[3]||0);
  const pressed=index=>!!pad.buttons[index]?.pressed;
  const was=index=>!!gamepadState.buttons[index];
  keys.GamepadJump=pressed(0);keys.GamepadSlide=pressed(1);keys.GamepadGrip=pressed(6);
  if(keys.GamepadJump&&!was(0))jumpPressSerial++;
  if(pressed(7)&&running&&!paused&&!chatIsOpenForGamepad())fire();
  if(pressed(9)&&!was(9)&&running){paused?resumeGame():pauseGame("controller");}
  if(pressed(2)&&!was(2)&&running&&!paused){if(!$("inventoryOverlay").classList.contains("hidden"))closeInventory();else openInventory();}
  if(pressed(3)&&!was(3)&&running&&!paused){const list=Object.keys(WEAPON_CATALOG).filter(id=>unlockedWeapons.includes(id));const current=list.indexOf(activeWeaponId);if(list.length>1)equipWeapon(list[(current+1)%list.length]);}
  gamepadState.buttons=pad.buttons.map(button=>!!button.pressed);
}
window.addEventListener("gamepadconnected",()=>{if($("hint"))$("hint").textContent="XBOX CONTROLLER · LEFT STICK MOVE · RIGHT STICK LOOK · A JUMP · RT FIRE";});
window.addEventListener("gamepaddisconnected",()=>{gamepadState.connected=false;gamepadState.buttons=[];keys.GamepadJump=keys.GamepadSlide=keys.GamepadGrip=false;});

let multiplayerConfig={serverUrl:"",roomCode:"LOBBY"};
let paused=false, pauseSource=null, gameRaf=0, collectionStreak=0, collectionStreakUntil=0;
let activeMinigame=null,lastMinigameId=null,minigameStartAt=0,minigameTimeLimit=0,minigameProgress=0,minigameFinished=false,pauseStartedAt=0;
let editorSelection=null,editorUndoStack=[],editorRedoStack=[],editorSelectionRing=null;
const composerState={active:false,bpm:118,step:0,nextAt:0,timer:null,pattern:{kick:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],snare:[0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0],hat:[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],bass:[1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0],lead:[1,0,0,0,1,0,1,0,0,0,1,0,1,0,0,0]}};
const builtinMusicState={active:false,style:"synthwave",step:0,nextAt:0,timer:null,master:null,volume:.34,noiseBuffer:null};
let health=100, shield=100, stamina=100, sanity=100, score=0, lastShot=0, networkAccum=0, musicFiles=[], musicIndex=0, musicUrls=[], audioCtx=null, botSpawnTimer=0;
let consumables=readConsumables(), tacticalProjectiles=[];
let quickSlots=readQuickSlots(),pendingQuickAssign=null;
let cameraShake=0, gunKick=0, coins=readWalletNumber("neonArenaCoins"), tokens=readWalletNumber("neonArenaTokens");
let xp=readWalletNumber("neonArenaXP"), unlockedWeapons=readWalletArray("neonArenaWeapons",["pulse"]), equippedWeaponId=readStoredWeapon();
let matchStartedAt=0, lastSurvivalXpAt=0, speedBoostUntil=0, speedBoostMultiplier=1.4, magnetBoostUntil=0, damageBoostUntil=0;
let editorRenderer=null, editorScene=null, editorCamera=null, editorControls=null, editorWorld=null, editorRaf=0, editorRotation=0;
let editorDraftObstacles=[], editorDraftBotSpawners=[], editorDraftItemSpawners=[], editorDraftDirty=false, arenaSpawnerGroup=null;
let worldSeed="NEON-001",worldChunks=new Map(),worldPlacedBlocks=[],worldMaterials=(()=>{try{return {...{wood:0,stone:0,dirt:0,sand:0,crystal:0,coal:0,iron:0,copper:0},...JSON.parse(localStorage.getItem("neonWorldMaterials")||"{}")} }catch{return {wood:0,stone:0,dirt:0,sand:0,crystal:0,coal:0,iron:0,copper:0};}})(),worldBlockMeshes=[];
let worldMiningHeld=false,worldMineCooldown=0,worldBiomeLabel="PLAINS",worldSelectedBuild="wood",worldCraftingOpen=false,worldClockSeconds=0,worldWasNight=false;
let worldExpedition=(()=>{try{return {...{mined:0,biomes:["PLAINS"],crafted:0,rewardClaimed:false},...JSON.parse(localStorage.getItem("neonWorldExpedition:"+worldSeed)||"{}")} }catch{return {mined:0,biomes:["PLAINS"],crafted:0,rewardClaimed:false};}})();
let worldTools=(()=>{try{return {...{axe:false,pickaxe:false,craftingTable:0},...JSON.parse(localStorage.getItem("neonWorldTools:"+worldSeed)||"{}")} }catch{return {axe:false,pickaxe:false,craftingTable:0};}})();
let mobileModeEnabled=false, mobileLookPointer=null, mobileStickPointer=null, lastHudUpdate=0;
const PLAYER_SPEED=9.35, ARENA=56, PLAYER_RADIUS=.48, PLAYER_JUMP_VELOCITY=10.6, PLAYER_JUMP_PAD_VELOCITY=15.8, PLAYER_GRAVITY=14, BOT_SPEED=5.8, BOT_JUMP_VELOCITY=12.2, BOT_GRAVITY=14, BOT_RESPAWN=3.2, BOT_RADIUS=.62, BOT_SEPARATION=1.34;
const raycaster=new THREE.Raycaster();
const mat=(color,emissive=0x000000,roughness=.48,metalness=.25)=>new THREE.MeshStandardMaterial({color,roughness,metalness,emissive,emissiveIntensity:.65});
const concrete=0xaeb7c2, concreteDark=0x7d8998, concreteLight=0xd0d6dc;
const modularWalls=(accent)=>[
  // Tall tiled perimeter panels with deliberate openings, inspired by the reference arena.
  {x:-20,z:-29,width:17,depth:1.5,height:9,color:concrete,shape:"barrier"},{x:2,z:-29,width:18,depth:1.5,height:9,color:concreteLight,shape:"barrier"},{x:23,z:-29,width:12,depth:1.5,height:9,color:concrete,shape:"barrier"},
  {x:-24,z:29,width:14,depth:1.5,height:9,color:concreteLight,shape:"barrier"},{x:-3,z:29,width:18,depth:1.5,height:9,color:concrete,shape:"barrier"},{x:20,z:29,width:18,depth:1.5,height:9,color:concreteLight,shape:"barrier"},
  {x:-29,z:-18,width:1.5,depth:16,height:9,color:concrete,shape:"barrier"},{x:-29,z:5,width:1.5,depth:18,height:9,color:concreteLight,shape:"barrier"},
  {x:29,z:-20,width:1.5,depth:17,height:9,color:concreteLight,shape:"barrier"},{x:29,z:4,width:1.5,depth:18,height:9,color:concrete,shape:"barrier"}
];
const ARENA_PRESETS=[
  {id:"neon-grid",name:"NEON GRID",description:"Modular concrete lanes · staggered cover · open sightlines",theme:{background:0x91c9e9,floor:0x929ba5,grid:0x65717e,wall:0x8794a2,accent:0x54f6ff},obstacles:[
    ...modularWalls(0x54f6ff),
    {x:-18,z:-17,width:5,depth:5,height:5.5,color:concreteDark,shape:"pillar"},{x:18,z:-17,width:5,depth:5,height:5.5,color:concreteDark,shape:"pillar"},
    {x:-18,z:17,width:5,depth:5,height:5.5,color:concreteDark,shape:"pillar"},{x:18,z:17,width:5,depth:5,height:5.5,color:concreteDark,shape:"pillar"},
    {x:-9,z:-16,width:7,depth:2.2,height:2.1,color:concreteLight,shape:"barrier"},{x:9,z:-16,width:7,depth:2.2,height:2.1,color:concrete,shape:"barrier"},
    {x:-13,z:-5,width:3.2,depth:3.2,height:3.8,color:concreteDark,shape:"pillar"},{x:0,z:-7,width:7,depth:3.2,height:2.3,color:concreteLight,shape:"barrier"},{x:13,z:-5,width:3.2,depth:3.2,height:3.8,color:concreteDark,shape:"pillar"},
    {x:-9,z:8,width:6,depth:3,height:2.2,color:concrete,shape:"barrier"},{x:9,z:8,width:6,depth:3,height:2.2,color:concreteLight,shape:"barrier"},
    {x:0,z:18,width:3.5,depth:3.5,height:4.8,color:concreteDark,shape:"pillar"},
    {x:-19,z:0,width:4.5,depth:4.5,height:1.8,color:concreteLight},{x:19,z:0,width:4.5,depth:4.5,height:1.8,color:concrete},
    {x:-4,z:1,width:3.4,depth:3.4,height:2.4,color:concreteDark},{x:5,z:-1,width:3.4,depth:3.4,height:2.4,color:concreteLight}
  ]},
  {id:"reactor-core",name:"REACTOR CORE",description:"Central tower · tight corridors · stacked cover",theme:{background:0x9bbbd6,floor:0x89949f,grid:0x5c6b7a,wall:0x7e8c9a,accent:0xff4eaa},obstacles:[
    ...modularWalls(0xff4eaa),
    {x:0,z:0,width:7,depth:7,height:9,color:concreteDark,shape:"pillar"},
    {x:-12,z:-12,width:9,depth:2.2,height:2.8,color:concreteLight,shape:"barrier"},{x:12,z:-12,width:9,depth:2.2,height:2.8,color:concrete,shape:"barrier"},
    {x:-12,z:12,width:9,depth:2.2,height:2.8,color:concrete,shape:"barrier"},{x:12,z:12,width:9,depth:2.2,height:2.8,color:concreteLight,shape:"barrier"},
    {x:-17,z:-3,width:3.5,depth:3.5,height:6,color:concreteDark,shape:"pillar"},{x:17,z:3,width:3.5,depth:3.5,height:6,color:concreteDark,shape:"pillar"},
    {x:-7,z:-21,width:3,depth:3,height:4.5,color:concreteDark,shape:"pillar"},{x:7,z:21,width:3,depth:3,height:4.5,color:concreteDark,shape:"pillar"},
    {x:-20,z:10,width:5,depth:2.4,height:2,color:concreteLight,shape:"barrier"},{x:20,z:-10,width:5,depth:2.4,height:2,color:concrete,shape:"barrier"},
    {x:-7,z:0,width:3,depth:7,height:2.5,color:concreteLight,shape:"barrier"},{x:7,z:0,width:3,depth:7,height:2.5,color:concrete,shape:"barrier"},
    {x:0,z:-18,width:6,depth:4,height:2.2,elevation:1.2,color:concreteLight,shape:"platform"},{x:0,z:18,width:6,depth:4,height:2.2,elevation:1.2,color:concrete,shape:"platform"}
  ]},
  {id:"crossfire",name:"CROSSFIRE",description:"Long firing lanes · staggered towers · flank routes",theme:{background:0x8fc7dc,floor:0x969fa8,grid:0x596e79,wall:0x84929b,accent:0x62ffb6},obstacles:[
    ...modularWalls(0x62ffb6),
    {x:-20,z:-8,width:3,depth:15,height:6.5,color:concreteDark,shape:"barrier"},{x:20,z:8,width:3,depth:15,height:6.5,color:concreteDark,shape:"barrier"},
    {x:0,z:-18,width:13,depth:2.4,height:2.5,color:concreteLight,shape:"barrier"},{x:0,z:18,width:13,depth:2.4,height:2.5,color:concrete,shape:"barrier"},
    {x:-10,z:8,width:3.5,depth:3.5,height:5.2,color:concreteDark,shape:"pillar"},{x:10,z:-8,width:3.5,depth:3.5,height:5.2,color:concreteDark,shape:"pillar"},
    {x:-8,z:-4,width:6,depth:2.3,height:2.1,color:concreteLight,shape:"barrier"},{x:8,z:4,width:6,depth:2.3,height:2.1,color:concrete,shape:"barrier"},
    {x:-3,z:13,width:4,depth:4,height:2.2,color:concreteDark},{x:3,z:-13,width:4,depth:4,height:2.2,color:concreteLight},
    {x:-23,z:16,width:4,depth:4,height:3.6,color:concreteLight},{x:23,z:-16,width:4,depth:4,height:3.6,color:concrete},
    {x:0,z:0,width:5,depth:5,height:3.2,color:concreteDark,shape:"pillar"}
  ]},
  {id:"maze-runner",name:"MAZE RUNNER",description:"Modular wall maze · tight turns · surprise sightlines",theme:{background:0x9ebbdc,floor:0x8f99a6,grid:0x5e687b,wall:0x7c8798,accent:0x9d78ff},obstacles:[
    ...modularWalls(0x9d78ff),
    {x:-17,z:-18,width:15,depth:2.2,height:3.4,color:concreteLight,shape:"barrier"},{x:7,z:-18,width:15,depth:2.2,height:3.4,color:concrete,shape:"barrier"},
    {x:-9,z:-9,width:2.2,depth:14,height:3.5,color:concreteDark,shape:"barrier"},{x:15,z:-9,width:2.2,depth:14,height:3.5,color:concreteLight,shape:"barrier"},
    {x:-17,z:2,width:15,depth:2.2,height:3.4,color:concrete,shape:"barrier"},{x:7,z:2,width:15,depth:2.2,height:3.4,color:concreteLight,shape:"barrier"},
    {x:-9,z:12,width:2.2,depth:14,height:3.5,color:concreteLight,shape:"barrier"},{x:15,z:12,width:2.2,depth:14,height:3.5,color:concreteDark,shape:"barrier"},
    {x:0,z:-25,width:4,depth:4,height:5.2,color:concreteDark,shape:"pillar"},{x:-22,z:-8,width:4,depth:4,height:4.6,color:concreteDark,shape:"pillar"},
    {x:22,z:8,width:4,depth:4,height:4.6,color:concreteDark,shape:"pillar"},{x:0,z:23,width:4,depth:4,height:5.2,color:concreteDark,shape:"pillar"},
    {x:0,z:-7,width:6,depth:2.2,height:2,color:concreteLight,shape:"barrier"},{x:0,z:15,width:6,depth:2.2,height:2,color:concrete,shape:"barrier"}
  ]},
  {id:"skyline-parkour",name:"SKYLINE PARKOUR",description:"High-rise jumps · narrow floating platforms",theme:{background:0x8ec9e8,floor:0x8c98a5,grid:0x627487,wall:0x8494a5,accent:0x54f6ff},obstacles:[
    {x:0,z:5,width:4.8,depth:4.8,height:.6,elevation:1.3,color:concreteLight,shape:"platform"},
    {x:3,z:-2,width:4.5,depth:4.5,height:.6,elevation:2.5,color:concrete,shape:"platform"},
    {x:-2,z:-9,width:4.4,depth:4.4,height:.6,elevation:3.8,color:concreteDark,shape:"platform"},
    {x:2,z:-16,width:4.2,depth:4.2,height:.6,elevation:5,color:concreteLight,shape:"platform"},
    {x:-2,z:-23,width:4.2,depth:4.2,height:.6,elevation:6.3,color:concrete,shape:"platform"},
    {x:3,z:-30,width:4.1,depth:4.1,height:.6,elevation:5.1,color:concreteDark,shape:"platform"},
    {x:-1,z:-37,width:4.1,depth:4.1,height:.6,elevation:6.6,color:concreteLight,shape:"platform"},
    {x:2,z:-44,width:4.1,depth:4.1,height:.6,elevation:7.8,color:concrete,shape:"platform"}
  ]}
];
const cloneArena=arena=>JSON.parse(JSON.stringify(arena));
function makeParkourChallengeArena(){
  const base=cloneArena(ARENA_PRESETS.find(arena=>arena.id==="skyline-parkour")||ARENA_PRESETS[0]);
  base.id="parkour-run";base.name="PARKOUR RUN";base.description="Eight checkpoints · one clean run · beat your best time";
  // Keep the full course directly in front of the player spawn. The previous
  // diagonal route began well outside the initial camera's field of view.
  const route=[
    // A taller, more technical route: alternating broad landings, moving pads,
    // narrow balance beams, and tighter elevation changes near the summit.
    {x:0,z:5,width:4.5,depth:4.5,elevation:1.35,color:0xd0d6dc},
    {x:3.2,z:-2,width:2.8,depth:3.1,elevation:2.85,color:0xaeb7c2},
    {x:-2.6,z:-9,width:1.15,depth:5.8,elevation:4.25,color:0x7d8998,beam:true},
    {x:2.8,z:-16,width:3.0,depth:3.2,elevation:5.75,color:0xd0d6dc,movingAxis:"x",motionRange:2.15,motionSpeed:.78},
    {x:-3.1,z:-23,width:1.05,depth:6.0,elevation:7.2,color:0xaeb7c2,beam:true},
    {x:3.0,z:-30,width:3.0,depth:3.0,elevation:8.55,color:0x7d8998,movingAxis:"x",motionRange:1.85,motionSpeed:.92},
    {x:-2.5,z:-37,width:1.05,depth:5.8,elevation:9.95,color:0xd0d6dc,beam:true},
    {x:2.7,z:-44,width:3.5,depth:3.5,elevation:11.25,color:0xaeb7c2}
  ];
  base.obstacles=route.map((pad,index)=>({x:pad.x,z:pad.z,width:pad.width,depth:pad.depth,height:.62,elevation:pad.elevation,color:pad.color,shape:"platform",movingAxis:pad.movingAxis||null,motionRange:pad.motionRange||0,motionSpeed:pad.motionSpeed||0,motionPhase:index*.9,baseX:pad.x,baseZ:pad.z}));
  // Sweeping neon bars are hazards, not checkpoints. They rotate around their centers.
  base.obstacles.push(
    {x:3.2,z:-16,width:5.6,depth:.34,height:.42,elevation:7.05,color:0xff4eaa,shape:"barrier",rotation:0,rotatingSpeed:1.35},
    {x:3.0,z:-30,width:5.4,depth:.34,height:.42,elevation:9.85,color:0x54f6ff,shape:"barrier",rotation:.45,rotatingSpeed:-1.55}
  );
  base.botSpawners=[];base.itemSpawners=[];return base;
}
function clearParkourCheckpoints(){for(const marker of parkourCheckpointMeshes){scene?.remove(marker);disposeThreeObject(marker);}parkourCheckpointMeshes=[];parkourCheckpointData=[];parkourCheckpointIndex=0;}
function buildParkourCheckpoints(){
  clearParkourCheckpoints();if(activeMinigame!=="parkour-run")return;
  parkourCheckpointData=(selectedArena.obstacles||[]).filter(o=>o.shape==="platform").map((o,index)=>({x:o.x,z:o.z,y:(Number(o.elevation)||0)+(Number(o.height)||.6)+.12,index}));
  parkourCheckpointData.forEach((cp,index)=>{
    const group=new THREE.Group();
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.92,.075,10,44),new THREE.MeshBasicMaterial({color:index===0?0x62ffb6:0x54f6ff,transparent:true,opacity:index===0?.95:.42}));
    ring.rotation.x=Math.PI/2;ring.position.y=.05;group.add(ring);
    const stem=new THREE.Mesh(new THREE.CylinderGeometry(.035,.11,1.25,10),new THREE.MeshBasicMaterial({color:0x54f6ff,transparent:true,opacity:.3}));stem.position.y=.7;group.add(stem);
    const cap=new THREE.Mesh(new THREE.OctahedronGeometry(.22,0),new THREE.MeshBasicMaterial({color:index===0?0x62ffb6:0x54f6ff,emissive:index===0?0x62ffb6:0x54f6ff,emissiveIntensity:1.2}));cap.position.y=1.42;group.add(cap);
    group.position.set(cp.x,cp.y,cp.z);group.userData.ring=ring;group.userData.cap=cap;scene.add(group);parkourCheckpointMeshes.push(group);
  });
}
function updateParkourCheckpoints(now=performance.now()){
  if(activeMinigame!=="parkour-run"||minigameFinished||!player||!parkourCheckpointData.length)return;
  parkourCheckpointMeshes.forEach((marker,index)=>{
    const active=index===parkourCheckpointIndex,done=index<parkourCheckpointIndex;
    marker.userData.ring.material.color.setHex(done?0x62ffb6:active?0xffd36b:0x54f6ff);
    marker.userData.ring.material.opacity=done?.28:active?.95:.28;
    marker.userData.ring.rotation.z=active?now*.0014:0;
    marker.userData.cap.material.color.setHex(done?0x62ffb6:active?0xffd36b:0x54f6ff);
  });
  const cp=parkourCheckpointData[parkourCheckpointIndex];if(!cp)return;
  const dx=player.position.x-cp.x,dz=player.position.z-cp.z,dy=(player.position.y||0)-cp.y;
  if(Math.hypot(dx,dz)<2.25&&Math.abs(dy)<1.8){
    parkourCheckpointIndex++;minigameProgress=parkourCheckpointIndex;feed(`CHECKPOINT ${parkourCheckpointIndex}/${parkourCheckpointData.length} · ${parkourCheckpointIndex===parkourCheckpointData.length?"FINISH LINE!":"KEEP MOVING"}`);sfx("token");burst(new THREE.Vector3(cp.x,cp.y+.2,cp.z),0x62ffb6,18,3);updateMinigameHUD(now);
    if(parkourCheckpointIndex>=parkourCheckpointData.length)finishMiniGame(true,"Course cleared");
  }
}
function readWalletNumber(key){try{return Math.max(0,Math.floor(Number(localStorage.getItem(key))||0));}catch{return 0;}}
function readWalletArray(key,fallback){try{const value=JSON.parse(localStorage.getItem(key)||"null");return Array.isArray(value)?value.filter(item=>typeof item==="string").slice(0,20):fallback.slice();}catch{return fallback.slice();}}
function readStoredWeapon(){try{return localStorage.getItem("neonArenaEquippedWeapon")||"pulse";}catch{return "pulse";}}
function readConsumables(){try{const v=JSON.parse(localStorage.getItem("neonArenaConsumables")||"{}");return Object.fromEntries(["grenade","medkit","shield","overclock","magnet","pulse"].map(k=>[k,Math.max(0,Math.min(99,Number(v[k])||0))]));}catch{return {grenade:0,medkit:0,shield:0,overclock:0,magnet:0,pulse:0};}}
function readQuickSlots(){try{const v=JSON.parse(localStorage.getItem("neonArenaQuickSlots")||"null");if(!Array.isArray(v))return ["grenade","medkit","shield",null,null];return Array.from({length:5},(_,i)=>["grenade","medkit","shield","overclock","magnet","pulse"].includes(v[i])?v[i]:null);}catch{return ["grenade","medkit","shield",null,null];}}
const SHOP_ADVANTAGE_UPGRADES=[
 {id:"damage_core",name:"OVERCHARGE CORE",icon:"⚡",max:5,base:12,step:12,description:"Increase weapon damage by 8% per level.",effect:"+8% DAMAGE / LEVEL"},
 {id:"rapid_trigger",name:"RAPID TRIGGER",icon:"🔥",max:5,base:10,step:10,description:"Reduce weapon fire delay by 7% per level.",effect:"7% FASTER FIRE / LEVEL"},
 {id:"titan_plating",name:"TITAN PLATING",icon:"🛡️",max:5,base:10,step:12,description:"Add 20 starting shield per level.",effect:"+20 STARTING SHIELD / LEVEL"},
 {id:"overdrive_servo",name:"OVERDRIVE SERVO",icon:"💨",max:5,base:12,step:12,description:"Increase movement speed by 4% per level.",effect:"+4% MOVEMENT / LEVEL"},
 {id:"nanite_regen",name:"NANITE REGENERATOR",icon:"✚",max:5,base:14,step:14,description:"Regenerate 1.5 shield per second after avoiding damage for 6 seconds.",effect:"+1.5 SHIELD REGEN / LEVEL"}
];
const CROSSHAIR_CATALOG=[
 {id:"classic",name:"CLASSIC NEON",description:"The original NEONARENA reticle.",price:0},
 {id:"micro",name:"MICRO DOT",description:"Compact center mark for a cleaner view.",price:.50},
 {id:"circle",name:"ORBIT RING",description:"A bright circular aiming ring.",price:.50},
 {id:"x",name:"VOLT X",description:"Angled crosshair with a sharp center.",price:.50},
 {id:"tactical",name:"TACTICAL T",description:"Open lower sightline for precise aiming.",price:.50},
 {id:"plus",name:"PRECISION PLUS",description:"Slim, extended precision lines.",price:.50},
 {id:"bracket",name:"LOCK BRACKETS",description:"Four corner brackets frame the target.",price:.50},
 {id:"diamond",name:"DIAMOND CORE",description:"Angular diamond-inspired reticle.",price:.50},
 {id:"split",name:"SPLIT SIGNAL",description:"Separated segments with an open center.",price:.50},
 {id:"wide",name:"WIDE SCAN",description:"Wide horizontal scan lines.",price:.50},
 {id:"tiny",name:"PIXEL PIN",description:"A tiny, low-profile aiming mark.",price:.50},
 {id:"chevron",name:"NOVA CHEVRON",description:"Downward-pointing tactical chevron.",price:.50},
 {id:"double",name:"DOUBLE VISION",description:"Twin-line futuristic reticle.",price:.50},
 {id:"star",name:"STARFALL",description:"Four-point starburst reticle.",price:.50},
 {id:"box",name:"TARGET BOX",description:"Compact square target frame.",price:.50},
 {id:"halo",name:"SOLAR HALO",description:"Open center with a glowing outer halo.",price:.50},
 {id:"slant",name:"SLANT DRIVE",description:"Fast angled reticle with a sharp profile.",price:.50},
 {id:"pulse",name:"PULSE POINT",description:"A bright center point with short arms.",price:.50}
];
function ensureCrosshairProfile(){
 if(!Array.isArray(careerProfile.ownedCrosshairs))careerProfile.ownedCrosshairs=["classic"];
 if(!careerProfile.ownedCrosshairs.includes("classic"))careerProfile.ownedCrosshairs.unshift("classic");
 if(!careerProfile.equippedCrosshair||!careerProfile.ownedCrosshairs.includes(careerProfile.equippedCrosshair))careerProfile.equippedCrosshair="classic";
}
function applyEquippedCrosshair(){
 ensureCrosshairProfile();
 const el=$("crosshair");if(el)el.dataset.style=careerProfile.equippedCrosshair;
}
function renderCrosshairShop(){
 const host=$("shopCrosshairs");if(!host)return;ensureCrosshairProfile();host.replaceChildren();
 CROSSHAIR_CATALOG.forEach(item=>{
  const owned=careerProfile.ownedCrosshairs.includes(item.id),equipped=careerProfile.equippedCrosshair===item.id,pass=hasShopSeasonPass();
  const card=document.createElement("article");card.className=`crosshair-shop-card${equipped?" equipped":""}`;
  const preview=document.createElement("div");preview.className="crosshair-preview";preview.dataset.style=item.id;preview.innerHTML="<i></i><b></b>";
  const info=document.createElement("div");info.className="crosshair-shop-info";
  const name=document.createElement("strong");name.textContent=item.name;
  const desc=document.createElement("small");desc.textContent=item.description;
  const price=document.createElement("span");price.className="crosshair-price";price.textContent=item.price===0?"FREE":owned?"OWNED":"$0.50 USD";
  const action=document.createElement("button");action.type="button";action.className="shop-pack-buy";action.dataset.crosshairAction=item.id;
  action.disabled=equipped||(!owned&&!SHOP_TEST_ADMIN()&&!pass);
  action.textContent=equipped?"EQUIPPED":owned?"EQUIP":pass?"UNLOCK FREE · SEASON PASS":SHOP_TEST_ADMIN()?"TEST BUY · $0.50":"XSOLLA COMING SOON";
  info.append(name,desc,price,action);card.append(preview,info);host.append(card);
 });
}
function handleCrosshairShopAction(id){
 const item=CROSSHAIR_CATALOG.find(entry=>entry.id===id);if(!item)return;ensureCrosshairProfile();
 const owned=careerProfile.ownedCrosshairs.includes(id),pass=hasShopSeasonPass();
 if(!owned){if(!pass&&!itemPathTestAdmin()){$("crosshairShopStatus").textContent="REAL-MONEY CHECKOUT IS NOT CONNECTED YET. NO CHARGE WAS MADE.";return;}
  careerProfile.ownedCrosshairs.push(id);saveProfile();
  $("crosshairShopStatus").textContent=pass?`${item.name} unlocked free with your Season Pass.`:`TEST PURCHASE COMPLETE · ${item.name} unlocked. No real payment was processed.`;
 }else{$("crosshairShopStatus").textContent=`${item.name} equipped.`;}
 careerProfile.equippedCrosshair=id;saveProfile();applyEquippedCrosshair();renderCrosshairShop();sfx("token");
}
const SHOP_WEAPON_SKINS=[
 {id:"skin_cyber",name:"CYBER FLUX",color:0x42f5ff,cost:250,description:"Electric cyan finish."},
 {id:"skin_ember",name:"EMBERCORE",color:0xff633d,cost:350,description:"Hot orange and ember red."},
 {id:"skin_void",name:"VOID PURPLE",color:0xa879ff,cost:450,description:"Deep violet energy finish."},
 {id:"skin_frost",name:"FROSTBYTE",color:0xb8f4ff,cost:550,description:"Icy blue-white finish."},
 {id:"skin_venom",name:"VENOM CIRCUIT",color:0x83ff62,cost:650,description:"Toxic neon green finish."},
 {id:"skin_sunset",name:"SUNSET DRIVE",color:0xff9bca,cost:750,description:"Pink sunset glow."},
 {id:"skin_gold",name:"GOLD RUSH",color:0xffd15c,cost:850,description:"Polished championship gold."},
 {id:"skin_stealth",name:"STEALTH OPS",color:0x8c9bad,cost:950,description:"Cool graphite finish."},
 {id:"skin_arctic",name:"ARCTIC SHOCK",color:0x74d9ff,cost:1050,description:"Glacier-blue weapon glow."},
 {id:"skin_prism",name:"PRISM BREAK",color:0xff63e6,cost:1200,description:"Bright magenta prism finish."}
];
function ensureWeaponSkinProfile(){
 if(!Array.isArray(careerProfile.ownedWeaponSkins))careerProfile.ownedWeaponSkins=["default"];
 if(!careerProfile.ownedWeaponSkins.includes("default"))careerProfile.ownedWeaponSkins.unshift("default");
 if(careerProfile.weaponSkin&&!careerProfile.ownedWeaponSkins.includes(careerProfile.weaponSkin))careerProfile.ownedWeaponSkins.push(careerProfile.weaponSkin);
 if(!careerProfile.weaponSkin)careerProfile.weaponSkin="default";
}
function renderWeaponSkinShop(){
 const host=$("shopWeaponSkins");if(!host)return;ensureWeaponSkinProfile();host.replaceChildren();
 SHOP_WEAPON_SKINS.forEach(item=>{
  const owned=careerProfile.ownedWeaponSkins.includes(item.id),equipped=careerProfile.weaponSkin===item.id,pass=hasShopSeasonPass();
  const card=document.createElement("article");card.className=`weapon-skin-card${equipped?" equipped":""}`;
  const swatch=document.createElement("div");swatch.className="weapon-skin-swatch";swatch.style.setProperty("--skin-color",`#${item.color.toString(16).padStart(6,"0")}`);
  const info=document.createElement("div");info.className="weapon-skin-info";
  const name=document.createElement("strong");name.textContent=item.name;
  const desc=document.createElement("small");desc.textContent=item.description;
  const price=document.createElement("span");price.className="crosshair-price";price.textContent=owned?"OWNED":`${item.cost.toLocaleString()} COINS`;
  const action=document.createElement("button");action.type="button";action.className="shop-pack-buy";action.dataset.weaponSkinAction=item.id;
  action.disabled=equipped||(!owned&&!SHOP_TEST_ADMIN()&&!pass);
  action.textContent=equipped?"EQUIPPED":owned?"EQUIP":pass?"UNLOCK FREE · SEASON PASS":SHOP_TEST_ADMIN()?"TEST BUY":"TEST STORE PREVIEW";
  info.append(name,desc,price,action);card.append(swatch,info);host.append(card);
 });
}
function handleWeaponSkinShopAction(id){
 const item=SHOP_WEAPON_SKINS.find(entry=>entry.id===id);if(!item)return;ensureWeaponSkinProfile();
 const owned=careerProfile.ownedWeaponSkins.includes(id),pass=hasShopSeasonPass();
 if(!owned){
  if(!pass&&!itemPathTestAdmin()){$("weaponSkinShopStatus").textContent="SHOP TEST PREVIEW · No real payment was processed.";return;}
  if(!pass){if(coins<item.cost){$("weaponSkinShopStatus").textContent="Not enough coins. Collect more in the arena.";return;}coins-=item.cost;}
  careerProfile.ownedWeaponSkins.push(id);
  $("weaponSkinShopStatus").textContent=pass?`${item.name} unlocked free with your Season Pass.`:`TEST PURCHASE COMPLETE · ${item.name} unlocked for ${item.cost} coins.`;
 }else{$("weaponSkinShopStatus").textContent=`${item.name} equipped.`;}
 careerProfile.weaponSkin=id;saveProfile();saveWallet();updateWeaponPresentation();updateWalletUI();renderWeaponSkinShop();sfx("token");
}
function shopUpgradeLevel(id){const value=Number(careerProfile.shopUpgrades?.[id])||0;return THREE.MathUtils.clamp(Math.floor(value),0,5);}
function shopUpgradeCost(item){return item.base+shopUpgradeLevel(item.id)*item.step;}
function getMaxShield(){return 100+shopUpgradeLevel("titan_plating")*20;}
function shopDamageMultiplier(){return 1+shopUpgradeLevel("damage_core")*.08;}
function shopFireRateMultiplier(){return Math.max(.58,1-shopUpgradeLevel("rapid_trigger")*.07);}
function shopMovementMultiplier(){return 1+shopUpgradeLevel("overdrive_servo")*.04;}
function renderShopAdvantageUpgrades(){
 const host=$("shopPermanentUpgrades");if(!host)return;host.replaceChildren();
 SHOP_ADVANTAGE_UPGRADES.forEach(item=>{
  const level=shopUpgradeLevel(item.id),maxed=level>=item.max,pass=hasShopSeasonPass();
  const card=document.createElement("article");card.className="shop-advantage-card";
  const head=document.createElement("div");head.className="shop-advantage-head";
  const icon=document.createElement("span");icon.className="shop-advantage-icon";icon.textContent=item.icon;
  const title=document.createElement("strong");title.textContent=item.name;const levelTag=document.createElement("b");levelTag.className="shop-advantage-level";levelTag.textContent=`LV ${level}/${item.max}`;
  const copy=document.createElement("p");copy.textContent=item.description;
  const effect=document.createElement("small");effect.className="shop-advantage-effect";effect.textContent=item.effect;
  const action=document.createElement("button");action.type="button";action.className="shop-pack-buy";action.dataset.shopUpgrade=item.id;
  action.disabled=maxed||(!pass&&tokens<shopUpgradeCost(item));
  action.textContent=maxed?"MAX LEVEL":pass?"FREE WITH SEASON PASS":`UPGRADE · ${shopUpgradeCost(item)} TOKENS`;
  head.append(icon,title,levelTag);card.append(head,copy,effect,action);host.append(card);
 });
}
function buyShopAdvantageUpgrade(id){
 const item=SHOP_ADVANTAGE_UPGRADES.find(entry=>entry.id===id);if(!item)return;
 const level=shopUpgradeLevel(id);if(level>=item.max)return;
 const pass=hasShopSeasonPass(),cost=shopUpgradeCost(item);
 if(!pass&&tokens<cost){$("shopNote").textContent=`You need ${cost} premium tokens for ${item.name}.`;return;}
 if(!careerProfile.shopUpgrades||typeof careerProfile.shopUpgrades!=="object")careerProfile.shopUpgrades={};
 if(!pass)tokens-=cost;
 careerProfile.shopUpgrades[id]=Math.min(item.max,level+1);
 if(id==="titan_plating"&&running)shield=Math.min(getMaxShield(),shield+20);
 saveWallet();saveProfile();updateShopUI();updateHealth();
 $("shopNote").textContent=`${item.name} upgraded to level ${level+1}. ${pass?"Season Pass benefit applied.":`${cost} tokens spent.`}`;
 feed(`${item.name} · LEVEL ${level+1}`);sfx("token");
}

const WEAPON_CATALOG={
  pulse:{name:"PULSE CARBINE",className:"BALANCED",description:"Reliable energy rifle · steady damage and forgiving fire rate",currency:"coins",cost:0,cooldown:190,pellets:1,spread:.006,damage:1,speed:38,life:1.15,color:0x8cffff,size:.085},
  burst:{name:"TRI-BURST SMG",className:"RAPID FIRE",description:"Three-shot burst · excellent up close",currency:"coins",cost:180,cooldown:420,pellets:3,spread:.035,damage:1,speed:43,life:1.05,color:0x62ffb6,size:.072},
  scatter:{name:"NOVA SCATTER",className:"SPREAD SHOT",description:"Seven energy pellets · wide close-range spread",currency:"coins",cost:280,cooldown:620,pellets:7,spread:.16,damage:1,speed:31,life:.82,color:0xffb347,size:.063},
  rail:{name:"RAIL LANCE",className:"HEAVY PRECISION",description:"A piercing bolt with heavy single-shot damage",currency:"tokens",cost:3,cooldown:880,pellets:1,spread:.002,damage:3,speed:62,life:1.4,color:0xb98cff,size:.125},
  plasma:{name:"PLASMA CANNON",className:"HEAVY ENERGY",description:"Slow, powerful plasma orb · hits hard at range",currency:"tokens",cost:5,cooldown:720,pellets:1,spread:.008,damage:2,speed:23,life:1.45,color:0xff4eaa,size:.16}
};
if(!unlockedWeapons.includes("pulse"))unlockedWeapons.unshift("pulse");
if(!WEAPON_CATALOG[equippedWeaponId]||!unlockedWeapons.includes(equippedWeaponId))equippedWeaponId="pulse";
function saveWallet(){try{localStorage.setItem("neonArenaCoins",String(coins));localStorage.setItem("neonArenaTokens",String(tokens));localStorage.setItem("neonArenaXP",String(xp));localStorage.setItem("neonArenaWeapons",JSON.stringify(unlockedWeapons));localStorage.setItem("neonArenaEquippedWeapon",equippedWeaponId);localStorage.setItem("neonArenaConsumables",JSON.stringify(consumables));localStorage.setItem("neonArenaQuickSlots",JSON.stringify(quickSlots));}catch{};saveNeonPlayerData({coins,tokens,xp,unlockedWeapons,equippedWeaponId,consumables,quickSlots,careerProfile});}
function xpRequiredForLevel(level){return 100+(Math.max(1,level)-1)*50;}
function getProgressState(){let level=1,remaining=xp;while(remaining>=xpRequiredForLevel(level)&&level<9999){remaining-=xpRequiredForLevel(level);level++;}return {level,current:remaining,needed:xpRequiredForLevel(level)};}
function updateProgressUI(){
  const progress=getProgressState(),percent=Math.min(100,progress.current/progress.needed*100);
  if($("levelCount"))$("levelCount").textContent=String(progress.level);
  if($("xpBar"))$("xpBar").style.width=`${percent}%`;
  if($("xpText"))$("xpText").textContent=`${progress.current.toLocaleString()} / ${progress.needed.toLocaleString()} XP`;
  if($("shopLevel"))$("shopLevel").textContent=String(progress.level);
}
function rewardsDisabled(){return false;}
function awardXP(amount,reason="ARENA REWARD"){
  if(rewardsDisabled())return;
  const gained=Math.max(0,Math.floor(amount));if(!gained)return;
  const oldLevel=getProgressState().level;xp+=gained;const newLevel=getProgressState().level;
  if(newLevel>oldLevel){const bonus=(newLevel-oldLevel)*50;if(!rewardsDisabled())coins+=bonus;showRewardToast("LEVEL UP!",`LEVEL ${newLevel} REACHED · +${bonus} BONUS COINS`,"xp");feed(`LEVEL ${newLevel} UNLOCKED · +${bonus} COINS`);}
  careerProfile.totalXP+=gained;awardSeasonXP(gained);syncProfileUnlocks();saveWallet();updateWalletUI();updateProgressUI();renderProfile();
}
const MATCH_RANKS=[
  {min:0,name:"ROOKIE"},{min:3,name:"SCOUT"},{min:7,name:"RANGER"},
  {min:12,name:"VANGUARD"},{min:20,name:"ELITE"},{min:32,name:"MASTER"},{min:50,name:"APEX"}
];
function updateMatchRank(){
  const rank=[...MATCH_RANKS].reverse().find(item=>score>=item.min)||MATCH_RANKS[0];
  const label=$("matchRank");if(label)label.textContent=`${rank.name} RANK`;
  const card=$("matchRankCard");if(card)card.dataset.rank=rank.name.toLowerCase();
}
function updateWalletUI(){
  updateQuickUseDock();
  if($("coinCount"))$("coinCount").textContent=coins.toLocaleString();if($("tokenCount"))$("tokenCount").textContent=tokens.toLocaleString();
  if($("shopCoins"))$("shopCoins").textContent=coins.toLocaleString();if($("shopTokens"))$("shopTokens").textContent=tokens.toLocaleString();
  updateProgressUI();
}

function rewardRain(kind="coin",amount=48){
  const layer=$(kind==="token"?"tokenRainFX":"coinRainFX");if(!layer)return;
  const symbols=kind==="token"?["◆","✦","◇","✧"]:["¢","◉","✦","¢"];
  for(let i=0;i<amount;i++){
    const piece=document.createElement("span");piece.className=`reward-rain-piece ${kind}-rain-piece`;
    piece.textContent=symbols[i%symbols.length];
    piece.style.left=`${Math.random()*104-2}%`;piece.style.top=`${-10-Math.random()*38}%`;
    piece.style.setProperty("--rain-drift",`${(Math.random()-.5)*(kind==="token"?260:210)}px`);
    piece.style.setProperty("--rain-spin",`${(Math.random()-.5)*1080}deg`);
    piece.style.setProperty("--rain-scale",`${.58+Math.random()*.94}`);
    piece.style.animationDelay=`${Math.random()*.8}s`;
    piece.style.animationDuration=`${(kind==="token"?1.65:1.35)+Math.random()*(kind==="token"?1.45:1.25)}s`;
    layer.append(piece);piece.addEventListener("animationend",()=>piece.remove(),{once:true});
  }
}
function coinRainBurst(){rewardRain("coin",52);}
function tokenRainBurst(){rewardRain("token",58);}
function showRewardToast(title,detail,kind="coin"){
  const toast=$("rewardToast");if(!toast)return;
  toast.className=`show ${kind}-reward`;toast.replaceChildren();
  const heading=document.createElement("strong"),copy=document.createElement("span");
  heading.textContent=title;copy.textContent=detail;toast.append(heading,copy);
  clearTimeout(showRewardToast.timer);showRewardToast.timer=setTimeout(()=>toast.classList.remove("show"),2350);
}
function updateComboHUD(now=performance.now()){
  const remaining=Math.max(0,collectionStreakUntil-now);
  if(!remaining&&collectionStreak){collectionStreak=0;}
  const count=$("comboCount"),bar=$("comboBar");
  if(count)count.textContent=`x${collectionStreak||1}`;
  if(bar)bar.style.width=`${Math.min(100,remaining/6200*100)}%`;
}
function readCustomArenas(){
  try{
    const saved=JSON.parse(localStorage.getItem("neonArenaCustomMaps")||"[]");
    if(!Array.isArray(saved))return [];
    return saved.filter(a=>a&&typeof a==="object"&&Array.isArray(a.obstacles)).slice(0,8).map((a,index)=>({
      id:String(a.id||`custom-restored-${index}`).slice(0,40),name:String(a.name||"CUSTOM ARENA").slice(0,24),
      description:String(a.description||"Saved custom arena").slice(0,80),
      theme:{background:Number(a.theme?.background)||0x080f20,floor:Number(a.theme?.floor)||0x17233a,grid:Number(a.theme?.grid)||0x1e8396,wall:Number(a.theme?.wall)||0x1a3650,accent:Number(a.theme?.accent)||0x54f6ff},
      obstacles:a.obstacles.slice(0,100).filter(b=>b&&typeof b==="object").map(b=>({
        x:THREE.MathUtils.clamp(Number(b.x)||0,-55,55),z:THREE.MathUtils.clamp(Number(b.z)||0,-55,55),
        width:THREE.MathUtils.clamp(Number(b.width)||3,.8,18),depth:THREE.MathUtils.clamp(Number(b.depth)||3,.8,18),
        height:THREE.MathUtils.clamp(Number(b.height)||2.5,.5,14),elevation:THREE.MathUtils.clamp(Number(b.elevation)||0,0,12),color:Number(b.color)||0x174d65,
        shape:["crate","pillar","barrier","ramp","jump-pad","spire","launch-pad","speed-pad","heal-station","portal","turret","shield-dome","laser-wall","gravity-well","platform"].includes(b.shape)?b.shape:"crate",rotation:THREE.MathUtils.clamp(Number(b.rotation)||0,-Math.PI*4,Math.PI*4)
      })),
      botSpawners:Array.isArray(a.botSpawners)?a.botSpawners.slice(0,12).map(sp=>({x:THREE.MathUtils.clamp(Number(sp.x)||0,-54,54),z:THREE.MathUtils.clamp(Number(sp.z)||0,-54,54),count:THREE.MathUtils.clamp(Number(sp.count)||2,1,4)})):[],
      itemSpawners:Array.isArray(a.itemSpawners)?a.itemSpawners.slice(0,20).map(sp=>({x:THREE.MathUtils.clamp(Number(sp.x)||0,-54,54),z:THREE.MathUtils.clamp(Number(sp.z)||0,-54,54),kind:sp.kind==="token"?"token":"coin",interval:THREE.MathUtils.clamp(Number(sp.interval)||22,8,90)})):[]
    }));
  }catch{return [];}
}
let selectedArena=cloneArena(ARENA_PRESETS[0]);
let customArenas=readCustomArenas(),arenaDraftCells=new Set(),editingArenaDraft=false;
const ARENA_GRID_SIZE=17,ARENA_CELL_SPACING=7,ARENA_GRID_CENTER=(ARENA_GRID_SIZE-1)/2;
function damageFlash(){const el=$("hitFlash");if(!el)return;el.classList.remove("flash","shield-flash");void el.offsetWidth;el.classList.add("shield-flash");}
function showHitConfirm(targetName,damage,kind="HIT"){
  const crosshair=$("crosshair"),badge=$("hitConfirm");
  if(crosshair){crosshair.classList.remove("hit-confirm");void crosshair.offsetWidth;crosshair.classList.add("hit-confirm");clearTimeout(showHitConfirm.timer);showHitConfirm.timer=setTimeout(()=>crosshair.classList.remove("hit-confirm"),260);}
  if(badge){badge.textContent=damage?`${kind} · ${targetName}  -${damage}`:`${kind} · ${targetName}`;badge.classList.remove("show");void badge.offsetWidth;badge.classList.add("show");clearTimeout(showHitConfirm.badgeTimer);showHitConfirm.badgeTimer=setTimeout(()=>badge.classList.remove("show"),950);}
  triggerCameraShake(.35);
  sfx("hit");
}
function feed(text){$("feed").textContent=text;clearTimeout(feed.timer);feed.timer=setTimeout(()=>$("feed").textContent="",2200)}
function setMusicStatus(t){$("musicStatus").textContent=t}

const BUILTIN_MUSIC_PRESETS={
  synthwave:{name:"SYNTHWAVE DRIVE",bpm:112,roots:[45,41,48,43],melody:[0,7,12,10,7,3,5,7,12,15,12,10,7,3,5,3],wave:"triangle",leadVolume:.085,bassVolume:.16},
  arcade:{name:"ARCADE RUSH",bpm:132,roots:[48,43,45,40],melody:[0,12,7,15,12,7,19,15,0,12,7,17,15,12,7,3],wave:"square",leadVolume:.07,bassVolume:.18},
  chill:{name:"CYBER CHILL",bpm:92,roots:[41,38,45,40],melody:[0,null,7,null,10,7,null,3,0,null,5,null,7,10,null,7],wave:"sine",leadVolume:.055,bassVolume:.13}
};
function midiFrequency(note){return 440*Math.pow(2,(note-69)/12);}
function scheduleSynthTone(frequency,time,duration,wave,volume,filterHz=4200){
  if(!audioCtx||!builtinMusicState.master)return;
  const oscillator=audioCtx.createOscillator(),filter=audioCtx.createBiquadFilter(),gain=audioCtx.createGain();
  oscillator.type=wave;oscillator.frequency.setValueAtTime(frequency,time);
  filter.type="lowpass";filter.frequency.setValueAtTime(filterHz,time);
  gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(Math.max(.0002,volume),time+.018);
  gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
  oscillator.connect(filter);filter.connect(gain);gain.connect(builtinMusicState.master);
  oscillator.start(time);oscillator.stop(time+duration+.035);
}
function scheduleSynthDrum(time,type="hat"){
  if(!audioCtx||!builtinMusicState.master)return;
  if(type==="kick"){
    const osc=audioCtx.createOscillator(),gain=audioCtx.createGain();osc.type="sine";
    osc.frequency.setValueAtTime(125,time);osc.frequency.exponentialRampToValueAtTime(43,time+.13);
    gain.gain.setValueAtTime(.34,time);gain.gain.exponentialRampToValueAtTime(.001,time+.19);
    osc.connect(gain);gain.connect(builtinMusicState.master);osc.start(time);osc.stop(time+.2);return;
  }
  const source=audioCtx.createBufferSource(),filter=audioCtx.createBiquadFilter(),gain=audioCtx.createGain();
  if(!builtinMusicState.noiseBuffer){
    const buffer=audioCtx.createBuffer(1,Math.floor(audioCtx.sampleRate*.22),audioCtx.sampleRate),data=buffer.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
    builtinMusicState.noiseBuffer=buffer;
  }
  source.buffer=builtinMusicState.noiseBuffer;filter.type=type==="snare"?"bandpass":"highpass";filter.frequency.value=type==="snare"?1750:7200;
  const length=type==="snare"?.16:.055,volume=type==="snare"?.075:.027;
  gain.gain.setValueAtTime(volume,time);gain.gain.exponentialRampToValueAtTime(.0001,time+length);
  source.connect(filter);filter.connect(gain);gain.connect(builtinMusicState.master);source.start(time);source.stop(time+length+.01);
}
function scheduleBuiltinMusic(){
  if(!builtinMusicState.active||!audioCtx)return;
  const preset=BUILTIN_MUSIC_PRESETS[builtinMusicState.style]||BUILTIN_MUSIC_PRESETS.synthwave;
  const stepDuration=60/preset.bpm/4;
  while(builtinMusicState.nextAt<audioCtx.currentTime+.12){
    const step=builtinMusicState.step%64,bar=Math.floor(step/16),beat=step%16,root=preset.roots[bar%preset.roots.length];
    if(beat%4===0){
      const bassNote=root+(beat===8?7:0);scheduleSynthTone(midiFrequency(bassNote),builtinMusicState.nextAt,.24,"sawtooth",preset.bassVolume,780);
    }
    const melodyNote=preset.melody[beat];
    if(melodyNote!==null&&melodyNote!==undefined&&(preset.name!=="CYBER CHILL"||beat%2===0)){
      scheduleSynthTone(midiFrequency(root+12+melodyNote),builtinMusicState.nextAt,.18,preset.wave,preset.leadVolume,5200);
    }
    if(beat===0||beat===8)scheduleSynthDrum(builtinMusicState.nextAt,"kick");
    if(beat===4||beat===12)scheduleSynthDrum(builtinMusicState.nextAt,"snare");
    if(beat%2===0)scheduleSynthDrum(builtinMusicState.nextAt,"hat");
    builtinMusicState.step++;builtinMusicState.nextAt+=stepDuration;
  }
}
function stopBuiltinMusic(){
  if(builtinMusicState.timer)clearInterval(builtinMusicState.timer);builtinMusicState.timer=null;
  builtinMusicState.active=false;
  const master=builtinMusicState.master;builtinMusicState.master=null;
  if(master&&audioCtx){try{master.gain.setTargetAtTime(.0001,audioCtx.currentTime,.08);setTimeout(()=>{try{master.disconnect();}catch{}},450);}catch{}}
  $("builtinMusicToggle").textContent="▶ START BUILT-IN MUSIC";$("builtinMusicStatus").textContent="Built-in soundtrack paused.";
  document.body.classList.remove("builtin-playing");
  if($("musicPlayer").paused&&!musicUrls.length)$("hudTrack").textContent="BUILT-IN MUSIC PAUSED";
}
function startBuiltinMusic(){
  try{
    if(composerState.active)stopMusicComposer();
    if(builtinMusicState.active)stopBuiltinMusic();
    audioCtx ||= new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended")audioCtx.resume().catch(()=>{});
    if(!$("musicPlayer").paused){stopAnnouncingMusic();$("musicPlayer").pause();}
    if(builtinMusicState.timer)clearInterval(builtinMusicState.timer);
    builtinMusicState.style=$("builtinMusicStyle").value||"synthwave";builtinMusicState.step=0;builtinMusicState.nextAt=audioCtx.currentTime+.06;
    builtinMusicState.master=audioCtx.createGain();builtinMusicState.master.gain.value=builtinMusicState.volume;builtinMusicState.master.connect(audioCtx.destination);
    builtinMusicState.active=true;builtinMusicState.timer=setInterval(scheduleBuiltinMusic,25);
    $("builtinMusicToggle").textContent="Ⅱ PAUSE BUILT-IN MUSIC";
    $("builtinMusicStatus").textContent=`Now generating ${BUILTIN_MUSIC_PRESETS[builtinMusicState.style].name.toLowerCase()} · no files or downloads`;
    $("hudTrack").textContent=`BUILT-IN · ${BUILTIN_MUSIC_PRESETS[builtinMusicState.style].name}`;
    document.body.classList.add("builtin-playing");
  }catch(error){$("builtinMusicStatus").textContent="Web Audio is unavailable in this browser.";}
}
function nextBuiltinMusicStyle(){
  const styles=Object.keys(BUILTIN_MUSIC_PRESETS),current=styles.indexOf($("builtinMusicStyle").value);
  $("builtinMusicStyle").value=styles[(current+1+styles.length)%styles.length];
  if(builtinMusicState.active)startBuiltinMusic();
  else $("builtinMusicStatus").textContent=`Selected ${BUILTIN_MUSIC_PRESETS[$("builtinMusicStyle").value].name.toLowerCase()}. Press start when ready.`;
}
function initMusic(){
  $("musicZip").addEventListener("change", async e=>{
    const file=e.target.files[0];if(!file)return;
    if(file.size>1024*1024*1024){setMusicStatus("Music ZIPs must be 1 GB or smaller.");e.target.value="";return;}
    if(builtinMusicState.active)stopBuiltinMusic();
    if(!$("musicPlayer").paused){stopAnnouncingMusic();$("musicPlayer").pause();}
    try{
      const zip=await JSZip.loadAsync(file), audioEntries=Object.values(zip.files).filter(f=>!f.dir&&/\.(mp3|mpeg|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(f.name));
      if(!audioEntries.length){setMusicStatus("No supported audio files found in that ZIP.");return;}
      musicUrls.forEach(t=>{if(t.url?.startsWith("blob:"))URL.revokeObjectURL(t.url);});
      musicUrls=[];
      for(const f of audioEntries){
        const ext=f.name.toLowerCase().split(".").pop();
        const types={mp3:"audio/mpeg",mpeg:"audio/mpeg",m4a:"audio/mp4",aac:"audio/aac",wav:"audio/wav",ogg:"audio/ogg",oga:"audio/ogg",opus:"audio/ogg",flac:"audio/flac"};
        const blob=new Blob([await f.async("uint8array")],{type:types[ext]||"application/octet-stream"});
        musicUrls.push({name:f.name.split("/").pop(),url:URL.createObjectURL(blob),blob,sharedId:null});
      }
      musicIndex=0;$("musicToggle").disabled=false;$("musicNext").disabled=musicUrls.length<2;$("shareTrackBtn").disabled=false;
      $("shareTrackBtn").textContent="SHARE CURRENT TRACK WITH LAN";
      setMusicStatus(`${musicUrls.length} track(s) ready — imported locally. Share a track to make it available to LAN players.`);
      loadTrack();
    }catch(err){setMusicStatus("Could not read ZIP. Please try a standard .zip file.");}
  });
  $("musicToggle").onclick=()=>{
    const a=$("musicPlayer");
    if(a.paused){a.play().then(()=>$("musicToggle").textContent="PAUSE MUSIC").catch(()=>setMusicStatus("The browser could not play this audio file."));}
    else{a.pause();$("musicToggle").textContent="PLAY MUSIC";}
  };
  $("musicNext").onclick=nextTrack;$("musicPlayer").onended=nextTrack;
  $("musicPlayer").onplay=()=>{
    if(composerState.active)stopMusicComposer();
    if(builtinMusicState.active)stopBuiltinMusic();
    $("musicToggle").textContent="PAUSE MUSIC";
    const track=musicUrls[musicIndex];
    $("hudTrack").textContent=track?.name||"CUSTOM SOUNDTRACK";
    if(track?.sharedId)announceMusic(track);
  };
  $("musicPlayer").onpause=()=>{
    $("musicToggle").textContent="PLAY MUSIC";
    $("hudTrack").textContent="MUSIC PAUSED";
    if(musicUrls[musicIndex]?.sharedId)stopAnnouncingMusic();
  };
  $("shareTrackBtn").disabled=true;
  $("builtinMusicToggle").addEventListener("click",()=>builtinMusicState.active?stopBuiltinMusic():startBuiltinMusic());
  $("builtinMusicNext").addEventListener("click",nextBuiltinMusicStyle);
  $("builtinMusicStyle").addEventListener("change",()=>{
    if(builtinMusicState.active)startBuiltinMusic();
    else $("builtinMusicStatus").textContent=`Selected ${BUILTIN_MUSIC_PRESETS[$("builtinMusicStyle").value].name.toLowerCase()}.`;
  });
  $("builtinMusicVolume").addEventListener("input",event=>{
    builtinMusicState.volume=Number(event.target.value)/100*.75;
    if(builtinMusicState.master&&audioCtx)builtinMusicState.master.gain.setTargetAtTime(builtinMusicState.volume,audioCtx.currentTime,.04);
  });
  initDownloads();
  initArenaStudio();
}
function loadTrack(){
  if(!musicUrls.length)return;
  const t=musicUrls[musicIndex];$("musicPlayer").src=t.url;$("trackName").textContent=t.name;$("hudTrack").textContent=t.name;
  $("musicNext").disabled=musicUrls.length<2;
  $("shareTrackBtn").disabled=!t.blob&&!t.sharedId;
  $("shareTrackBtn").textContent=t.sharedId?"TRACK SHARED WITH LAN":"SHARE CURRENT TRACK WITH LAN";
}
function nextTrack(){
  if(!musicUrls.length)return;
  if(!$("musicPlayer").paused&&musicUrls[musicIndex]?.sharedId)stopAnnouncingMusic();
  musicIndex=(musicIndex+1)%musicUrls.length;loadTrack();
  $("musicPlayer").play().then(()=>$("musicToggle").textContent="PAUSE MUSIC").catch(()=>{});
}

function sendSocket(payload){
  if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(payload));
}
function announceMusic(track){
  if(!track?.sharedId)return;
  sendSocket({type:"music-playing",fileId:track.sharedId});
}
function stopAnnouncingMusic(){
  sendSocket({type:"music-stopped"});
}
function formatBytes(bytes){
  if(!Number.isFinite(bytes))return "";
  if(bytes<1024)return `${bytes} B`;
  if(bytes<1024*1024)return `${(bytes/1024).toFixed(1)} KB`;
  return `${(bytes/1024/1024).toFixed(1)} MB`;
}
function makeActionButton(label, callback){
  const button=document.createElement("button");
  button.type="button";button.textContent=label;button.addEventListener("click",callback);
  return button;
}
function renderSharedFiles(files=[]){
  const container=$("sharedFiles");if(!container)return;
  container.replaceChildren();
  if(!files.length){
    const empty=document.createElement("div");empty.className="empty-state";empty.textContent="No files have been shared on this LAN yet.";container.append(empty);return;
  }
  const nowPlayingIds=new Set([...currentMusicByPlayer.values()].map(m=>m.file?.id).filter(Boolean));
  for(const file of files){
    const row=document.createElement("div");row.className="file-row";
    if(nowPlayingIds.has(file.id))row.classList.add("now-playing");
    const info=document.createElement("div");info.className="file-info";
    const title=document.createElement("strong");title.textContent=file.name;
    const meta=document.createElement("small");
    const playing=[...currentMusicByPlayer.values()].filter(m=>m.file?.id===file.id).map(m=>m.playerName);
    meta.textContent=`${file.kind==="music"?"MUSIC":"FILE"} · ${formatBytes(file.size)} · shared by ${file.owner||"LAN USER"}${playing.length?` · NOW PLAYING: ${playing.join(", ")}`:""}`;
    info.append(title,meta);
    const actions=document.createElement("div");actions.className="file-actions";
    if(file.kind==="music"){
      actions.append(makeActionButton("PLAY",()=>playSharedMusic(file)));
    }
    if(/\.zip$/i.test(file.name)&&Number(file.size)>1024*1024*1024){
      const blocked=document.createElement("span");blocked.className="file-limit-warning";blocked.textContent="ZIP OVER 1 GB DOWNLOAD LIMIT";actions.append(blocked);
    }else{
      const link=document.createElement("a");link.href=`/api/files/${encodeURIComponent(file.id)}`;link.textContent="DOWNLOAD";link.setAttribute("download",file.name);link.rel="noopener";actions.append(link);
    }
    row.append(info,actions);container.append(row);
  }
}
async function refreshSharedFiles(){
  if(IS_STANDALONE){renderSharedFiles([]);const box=$("sharedFiles");if(box){const empty=box.querySelector(".empty-state");if(empty)empty.textContent="LAN files are unavailable in standalone mode. Open this project through its Node.js server to share files.";}return;}
  try{
    const response=await fetch("/api/files",{cache:"no-store"});
    if(!response.ok)throw new Error("Server did not return the LAN file list.");
    const data=await response.json();renderSharedFiles(data.files||[]);
  }catch(error){
    const box=$("sharedFiles");if(box){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent="Could not reach the LAN file server. Start the project server and try again.";box.append(empty);}
  }
}
function playSharedMusic(file){
  if(!$("musicPlayer").paused&&musicUrls[musicIndex]?.sharedId)stopAnnouncingMusic();
  let index=musicUrls.findIndex(t=>t.sharedId===file.id);
  if(index<0){
    musicUrls.push({name:file.name,url:`/api/files/${encodeURIComponent(file.id)}?inline=1`,blob:null,sharedId:file.id,owner:file.owner});
    index=musicUrls.length-1;
  }
  musicIndex=index;loadTrack();
  $("musicToggle").disabled=false;$("musicNext").disabled=musicUrls.length<2;
  $("musicToggle").textContent="PAUSE MUSIC";
  $("musicPlayer").play().then(()=>setMusicStatus(`Playing ${file.name} shared by ${file.owner||"a LAN player"}.`))
    .catch(()=>setMusicStatus("The browser could not play this shared audio format."));
}
async function uploadOneFile(file, kindOverride){
  if(IS_STANDALONE)throw new Error("File sharing requires the LAN server. Standalone gameplay is unaffected.");
  if(file.size>2*1024*1024*1024)throw new Error("Uploads must be 2 GB or smaller per file.");
  const kind=kindOverride||((file.type||"").startsWith("audio/")?"music":"file");
  const response=await fetch("/api/files",{
    method:"POST",
    headers:{
      "Content-Type":"application/octet-stream",
      "X-File-Name":encodeURIComponent(file.name),
      "X-File-Type":file.type||"application/octet-stream",
      "X-File-Kind":kind,
      "X-Owner":encodeURIComponent($("callsign")?.value||"PLAYER")
    },
    body:file
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||`Upload failed (${response.status}).`);
  return data.file;
}
async function shareCurrentTrack(){
  if(IS_STANDALONE){setMusicStatus("Sharing a track requires the LAN server. Your local music composer still works.");return;}
  const track=musicUrls[musicIndex];
  if(!track){setMusicStatus("Import a music ZIP before sharing a track.");return;}
  if(track.sharedId){if(!$("musicPlayer").paused)announceMusic(track);else stopAnnouncingMusic();setMusicStatus(`${track.name} is already shared with the LAN.`);return;}
  if(!track.blob){setMusicStatus("This remote track is already shared by its owner; it cannot be re-uploaded from this player.");return;}
  const button=$("shareTrackBtn");button.disabled=true;button.textContent="SHARING…";
  try{
    const file=new File([track.blob],track.name,{type:track.blob.type||"audio/mpeg"});
    const shared=await uploadOneFile(file,"music");track.sharedId=shared.id;
    setMusicStatus(`${track.name} is now available to everyone on this LAN.`);
    button.textContent="TRACK SHARED WITH LAN";
    if(!$("musicPlayer").paused)announceMusic(track);
    await refreshSharedFiles();
  }catch(error){setMusicStatus(error.message||"Could not share this track.");button.textContent="SHARE CURRENT TRACK WITH LAN";}
  finally{button.disabled=false;}
}
const COMPOSER_TRACKS=[
  {key:"kick",label:"KICK"},{key:"snare",label:"SNARE"},{key:"hat",label:"HI-HAT"},{key:"bass",label:"BASS"},{key:"lead",label:"LEAD"}
];
function normalizeComposerPattern(raw){
  const defaults={kick:[1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],snare:[0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0],hat:[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],bass:[1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0],lead:[1,0,0,0,1,0,1,0,0,0,1,0,1,0,0,0]};
  const out={};
  for(const track of COMPOSER_TRACKS){const source=Array.isArray(raw?.[track.key])?raw[track.key]:defaults[track.key];out[track.key]=Array.from({length:16},(_,i)=>source[i]?1:0);}
  return out;
}
function renderComposerGrid(){
  const grid=$("composerGrid");if(!grid)return;grid.replaceChildren();
  for(const track of COMPOSER_TRACKS){
    const row=document.createElement("div");row.className=`composer-row track-${track.key}`;
    const label=document.createElement("strong");label.className="composer-track-label";label.textContent=track.label;row.append(label);
    const steps=document.createElement("div");steps.className="composer-steps";
    for(let i=0;i<16;i++){
      const cell=document.createElement("button");cell.type="button";cell.className="composer-step";cell.dataset.track=track.key;cell.dataset.step=String(i);
      cell.setAttribute("aria-label",`${track.label}, step ${i+1}`);cell.setAttribute("aria-pressed",String(Boolean(composerState.pattern[track.key][i])));
      cell.classList.toggle("on",Boolean(composerState.pattern[track.key][i]));cell.classList.toggle("beat-start",i%4===0);
      cell.addEventListener("click",()=>{composerState.pattern[track.key][i]=composerState.pattern[track.key][i]?0:1;cell.classList.toggle("on",Boolean(composerState.pattern[track.key][i]));cell.setAttribute("aria-pressed",String(Boolean(composerState.pattern[track.key][i])));if(composerState.active&&composerState.pattern[track.key][i])playComposerVoice(track.key,audioCtx.currentTime+.015);});
      steps.append(cell);
    }
    row.append(steps);grid.append(row);
  }
}
function composerTone(frequency,time,duration,wave,volume,filterHz=4200){
  if(!audioCtx||!composerState.master)return;const osc=audioCtx.createOscillator(),filter=audioCtx.createBiquadFilter(),gain=audioCtx.createGain();
  osc.type=wave;osc.frequency.setValueAtTime(frequency,time);filter.type="lowpass";filter.frequency.setValueAtTime(filterHz,time);
  gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(Math.max(.0002,volume),time+.012);gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
  osc.connect(filter);filter.connect(gain);gain.connect(composerState.master);osc.start(time);osc.stop(time+duration+.025);
}
function composerNoise(time,kind="hat"){
  if(!audioCtx||!composerState.master)return;
  if(!builtinMusicState.noiseBuffer){const buffer=audioCtx.createBuffer(1,Math.floor(audioCtx.sampleRate*.22),audioCtx.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;builtinMusicState.noiseBuffer=buffer;}
  const source=audioCtx.createBufferSource(),filter=audioCtx.createBiquadFilter(),gain=audioCtx.createGain();source.buffer=builtinMusicState.noiseBuffer;
  filter.type=kind==="snare"?"bandpass":"highpass";filter.frequency.value=kind==="snare"?1800:7600;const duration=kind==="snare"?.17:.055;
  gain.gain.setValueAtTime(kind==="snare"?.12:.045,time);gain.gain.exponentialRampToValueAtTime(.0001,time+duration);source.connect(filter);filter.connect(gain);gain.connect(composerState.master);source.start(time);source.stop(time+duration+.015);
}
function playComposerVoice(track,time){
  const beat=composerState.step%16;
  if(track==="kick"){const osc=audioCtx.createOscillator(),gain=audioCtx.createGain();osc.type="sine";osc.frequency.setValueAtTime(145,time);osc.frequency.exponentialRampToValueAtTime(48,time+.14);gain.gain.setValueAtTime(.34,time);gain.gain.exponentialRampToValueAtTime(.0001,time+.2);osc.connect(gain);gain.connect(composerState.master);osc.start(time);osc.stop(time+.22);return;}
  if(track==="snare"){composerNoise(time,"snare");return;}if(track==="hat"){composerNoise(time,"hat");return;}
  if(track==="bass"){const notes=[36,36,41,38,43,38,41,36,36,36,43,38,41,38,45,43];composerTone(midiFrequency(notes[beat]),time,.22,"sawtooth",.12,720);return;}
  const notes=[72,75,79,82,84,79,75,70,72,75,79,84,82,79,75,72];composerTone(midiFrequency(notes[beat]),time,.16,"triangle",.075,4600);
}
function scheduleComposer(){
  if(!composerState.active||!audioCtx)return;const stepSeconds=60/composerState.bpm/4;let latestScheduledStep=-1;
  while(composerState.nextAt<audioCtx.currentTime+.12){latestScheduledStep=composerState.step;for(const track of COMPOSER_TRACKS)if(composerState.pattern[track.key][composerState.step])playComposerVoice(track.key,composerState.nextAt);composerState.step=(composerState.step+1)%16;composerState.nextAt+=stepSeconds;}
  if(latestScheduledStep>=0){const grid=$("composerGrid");if(grid){grid.querySelectorAll(".composer-step.current").forEach(el=>el.classList.remove("current"));grid.querySelectorAll(`.composer-step[data-step="${latestScheduledStep}"]`).forEach(el=>el.classList.add("current"));}}
}
function stopMusicComposer(){
  if(composerState.timer)clearInterval(composerState.timer);composerState.timer=null;composerState.active=false;const master=composerState.master;composerState.master=null;
  if(master&&audioCtx){try{master.gain.setTargetAtTime(.0001,audioCtx.currentTime,.07);setTimeout(()=>{try{master.disconnect();}catch{}},400);}catch{}}
  const play=$("composerPlayBtn");if(play)play.textContent="▶ PLAY LOOP";if($("composerStatus"))$("composerStatus").textContent="Loop stopped. Your pattern remains in the editor.";
  $("composerGrid")?.querySelectorAll(".composer-step.current").forEach(el=>el.classList.remove("current"));
}
function startMusicComposer(){
  try{
    if(builtinMusicState.active)stopBuiltinMusic();if(!$("musicPlayer").paused){stopAnnouncingMusic();$("musicPlayer").pause();}
    audioCtx ||= new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==="suspended")audioCtx.resume().catch(()=>{});
    if(composerState.timer)clearInterval(composerState.timer);if(composerState.master){try{composerState.master.disconnect();}catch{}}
    composerState.master=audioCtx.createGain();composerState.master.gain.value=.34;composerState.master.connect(audioCtx.destination);composerState.step=0;composerState.nextAt=audioCtx.currentTime+.06;composerState.active=true;
    composerState.timer=setInterval(scheduleComposer,25);$("composerPlayBtn").textContent="Ⅱ PLAYING";$("composerStatus").textContent=`Playing your ${composerState.bpm} BPM loop. Edit steps live while it runs.`;$("hudTrack").textContent="NEON STEP COMPOSER";
  }catch(error){$("composerStatus").textContent="Web Audio is unavailable in this browser.";stopMusicComposer();}
}
function initMusicComposer(){
  try{composerState.pattern=normalizeComposerPattern(JSON.parse(localStorage.getItem("neonArenaComposerPattern")||"null"));}catch{composerState.pattern=normalizeComposerPattern(null);}
  renderComposerGrid();$("composerBpm").value=String(composerState.bpm);$("composerBpmValue").textContent=`${composerState.bpm} BPM`;
  $("composerBpm").addEventListener("input",event=>{composerState.bpm=Number(event.target.value)||118;$("composerBpmValue").textContent=`${composerState.bpm} BPM`;});
  $("composerPlayBtn").addEventListener("click",()=>composerState.active?stopMusicComposer():startMusicComposer());$("composerStopBtn").addEventListener("click",stopMusicComposer);
  $("composerRandomBtn").addEventListener("click",()=>{for(const track of COMPOSER_TRACKS)composerState.pattern[track.key]=Array.from({length:16},(_,i)=>track.key==="kick"?(i%4===0?1:(Math.random()<.08?1:0)):track.key==="hat"?(i%2===0?1:(Math.random()<.22?1:0)):track.key==="snare"?([4,12].includes(i)||Math.random()<.08?1:0):Math.random()<(track.key==="bass"?.34:.2)?1:0);renderComposerGrid();$("composerStatus").textContent="Fresh 16-step pattern generated. Press play to preview it.";});
  $("composerClearBtn").addEventListener("click",()=>{for(const track of COMPOSER_TRACKS)composerState.pattern[track.key].fill(0);renderComposerGrid();$("composerStatus").textContent="Pattern cleared.";});
  $("composerSaveBtn").addEventListener("click",()=>{try{localStorage.setItem("neonArenaComposerPattern",JSON.stringify(composerState.pattern));$("composerStatus").textContent="Pattern saved in this browser.";}catch{$("composerStatus").textContent="Browser storage is unavailable. Pattern remains available until you close this page.";}});
}

async function copyRoomInvite(){
  const code=running&&mode==="lan"?multiplayerConfig.roomCode:String($("roomCode")?.value||"").trim().toUpperCase();
  if(!code){if($("roomStatus"))$("roomStatus").textContent="Create or enter a room code first.";return;}
  const server=$("serverAddress")?.value.trim()||`${location.origin}${location.pathname}`;
  const invite=`NEONARENA by GamerDAC ONLINE MATCH\nServer: ${server}\nRoom code: ${code}`;
  let copied=false;
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(invite);copied=true;}}catch{}
  if(!copied){
    const field=document.createElement("textarea");field.value=invite;field.setAttribute("readonly","");field.style.position="fixed";field.style.opacity="0";document.body.append(field);field.select();
    try{copied=document.execCommand("copy");}catch{}field.remove();
  }
  if($("roomStatus"))$("roomStatus").textContent=copied?`Room invite copied · ${code}`:`Share server ${server} and room code ${code}.`;
  if(running&&mode==="lan")feed(copied?`ROOM INVITE COPIED · ${code}`:`ROOM CODE · ${code}`);
}

function initDownloads(){
  const rememberedServer=(()=>{try{return localStorage.getItem("neonArenaServerUrl")||"";}catch{return "";}})();
  if($("serverAddress"))$("serverAddress").value=rememberedServer;
  const serverAddressLabel=$("serverAddress")?.closest("label");
  if(serverAddressLabel&&location.protocol!=="file:"){serverAddressLabel.classList.add("hidden");$("roomStatus").textContent="Server connection is automatic on this website. Create a room or enter a room code to play online.";}
  const normalizeRoom=value=>String(value||"").toUpperCase().replace(/[^A-Z0-9-]/g,"").slice(0,12);
  const startRoom=async create=>{
    const serverUrl=$("serverAddress").value.trim(),roomInput=$("roomCode");
    if(location.protocol==="file:"&&!serverUrl){$("roomStatus").textContent="Standalone HTML needs a public game server address for online play.";return;}
    let code=normalizeRoom(roomInput.value);
    if(create){const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";code=Array.from({length:8},()=>alphabet[Math.floor(Math.random()*alphabet.length)]).join("");roomInput.value=code;}
    if(!code){$("roomStatus").textContent="Enter a room code or create a new room.";return;}
    if(!(await requireNeonAuth())) return;
    multiplayerConfig={serverUrl,roomCode:code};
    try{localStorage.setItem("neonArenaServerUrl",serverUrl);}catch{}
    $("roomStatus").textContent=`Connecting to ${code}…`;
    start("lan");
  };
  $("createRoomBtn")?.addEventListener("click",()=>startRoom(true));
  $("joinRoomBtn")?.addEventListener("click",()=>startRoom(false));
  $("copyRoomInviteBtn")?.addEventListener("click",copyRoomInvite);
  $("roomCode")?.addEventListener("input",event=>{event.target.value=normalizeRoom(event.target.value);});
  $("roomCode")?.addEventListener("keydown",event=>{if(event.key==="Enter")startRoom(false);});
  $("musicTabBtn").addEventListener("click",()=>switchHubTab("music"));
  $("minigamesTabBtn").addEventListener("click",()=>switchHubTab("minigames"));
  $("archiveTabBtn").addEventListener("click",()=>switchHubTab("archive"));
  $("arenaTabBtn").addEventListener("click",()=>switchHubTab("arena"));
  $("searchTabBtn").addEventListener("click",()=>switchHubTab("search"));
  $("downloadsTabBtn").addEventListener("click",()=>switchHubTab("downloads"));
  $("shareTrackBtn").addEventListener("click",shareCurrentTrack);
  $("refreshFilesBtn").addEventListener("click",refreshSharedFiles);
  document.querySelectorAll("[data-minigame]").forEach(button=>button.addEventListener("click",()=>{startMiniGame(button.dataset.minigame);}));
  $("minigameReplayBtn").addEventListener("click",()=>{const id=lastMinigameId;$("minigameEndOverlay").classList.add("hidden");startMiniGame(id);});
  $("minigameLeaveBtn").addEventListener("click",stop);
  initMusicComposer();
  if(IS_STANDALONE){
    $("standaloneNotice").classList.remove("hidden");
    $("connectionNote").textContent="Standalone mode: solo works offline; enter a public server address below to play online.";
    $("lanBtn").disabled=false;$("lanBtn").title="Connect to the LOBBY on the server address in the multiplayer panel.";
    $("uploadFilesBtn").disabled=true;$("refreshFilesBtn").disabled=true;$("lanFiles").disabled=true;$("shareTrackBtn").disabled=true;
    $("fileStatus").textContent="File sharing requires the LAN server. Standalone gameplay is available.";
  }
  $("uploadFilesBtn").addEventListener("click",async()=>{
    const files=[...$("lanFiles").files];if(!files.length){$("fileStatus").textContent="Choose one or more files first.";return;}
    const button=$("uploadFilesBtn");button.disabled=true;
    let uploaded=0;
    try{
      for(const file of files){
        $("fileStatus").textContent=`Sharing ${file.name}…`;
        await uploadOneFile(file);uploaded++;
      }
      $("fileStatus").textContent=`Shared ${uploaded} file(s) with everyone on this LAN.`;
      $("lanFiles").value="";await refreshSharedFiles();
    }catch(error){$("fileStatus").textContent=`${uploaded} file(s) shared. ${error.message||"Upload failed."}`;await refreshSharedFiles();}
    finally{button.disabled=false;}
  });
  $("webMusicSearch").addEventListener("click",searchOpenMusic);
  $("webMusicQuery").addEventListener("keydown",e=>{if(e.key==="Enter")searchOpenMusic();});
  $("archiveSearchBtn").addEventListener("click",searchInternetArchive);
  $("archiveQuery").addEventListener("keydown",e=>{if(e.key==="Enter")searchInternetArchive();});
  $("webSearchBtn").addEventListener("click",searchWeb);
  $("webSearchQuery").addEventListener("keydown",e=>{if(e.key==="Enter")searchWeb();});
  $("generalFileSearchBtn").addEventListener("click",searchGeneralFiles);
  $("generalFileQuery").addEventListener("keydown",e=>{if(e.key==="Enter")searchGeneralFiles();});
  $("archiveItemBtn").addEventListener("click",listArchiveItemFiles);
  $("archiveItemId").addEventListener("keydown",e=>{if(e.key==="Enter")listArchiveItemFiles();});
  refreshSharedFiles();
}
function switchHubTab(which){
  const panels={music:"musicPanel",minigames:"minigamesPanel",archive:"archivePanel",arena:"arenaPanel",search:"searchPanel",downloads:"downloadsPanel"};
  const buttons={music:"musicTabBtn",minigames:"minigamesTabBtn",archive:"archiveTabBtn",arena:"arenaTabBtn",search:"searchTabBtn",downloads:"downloadsTabBtn"};
  Object.entries(panels).forEach(([key,id])=>{
    const active=key===which;
    $(id).classList.toggle("hidden",!active);
    $(buttons[key]).classList.toggle("active",active);
    $(buttons[key]).setAttribute("aria-selected",String(active));
  });
  if(which==="downloads")refreshSharedFiles();
  if(which==="arena")renderArenaStudio();
}
function archiveFileURL(item,file){
  if(IS_STANDALONE)return `https://archive.org/download/${encodeURIComponent(item.id)}/${encodeURIComponent(file.name).replace(/%2F/gi,"/")}`;
  return `/api/archive/file?identifier=${encodeURIComponent(item.id)}&file=${encodeURIComponent(file.name)}`;
}
function makeArchiveLink(label,url,filename){
  const link=document.createElement("a");link.className="archive-action";link.href=url;link.textContent=label;link.rel="noopener";
  if(filename)link.setAttribute("download",filename);
  return link;
}
function renderArchiveResults(items=[]){
  const box=$("archiveResults");box.replaceChildren();
  if(!items.length){const empty=document.createElement("div");empty.className="empty-state";empty.textContent="No matching items with downloadable audio were found. Try a broader search.";box.append(empty);return;}
  for(const item of items){
    const row=document.createElement("div");row.className="file-row archive-row";
    const info=document.createElement("div");info.className="file-info";
    const title=document.createElement("strong");title.textContent=item.title||item.id;
    const meta=document.createElement("small");
    const parts=[item.creator,item.year,item.mediatype].filter(Boolean);
    meta.textContent=`${parts.join(" · ")||item.id} · ${item.zipFiles?.length||0} ZIP · ${item.audioFiles?.length||0} audio files`;
    info.append(title,meta);
    if(item.description){const desc=document.createElement("small");desc.textContent=item.description;info.append(desc);}
    const actions=document.createElement("div");actions.className="file-actions";
    (item.zipFiles||[]).slice(0,3).forEach((file,index)=>{
      const zipName=file.name.split("/").pop()||"music.zip";
      actions.append(makeArchiveLink(item.zipFiles.length>1?`ZIP ${index+1}`:"DOWNLOAD ZIP",archiveFileURL(item,file),zipName));
    });
    if(item.audioFiles?.length){
      const build=makeActionButton(`BUILD ZIP (${item.audioFiles.length})`,()=>buildArchiveZip(item,build));
      actions.append(build);
    }
    const source=makeArchiveLink("ITEM / RIGHTS",item.pageUrl);
    source.target="_blank";source.rel="noopener noreferrer";actions.append(source);
    row.append(info,actions);box.append(row);
  }
}
async function standaloneArchiveSearch(query,mode="audio"){
  const q=mode==="audio"?`(${query}) AND (mediatype:audio OR mediatype:etree)`:`(${query}) AND NOT mediatype:audio`;
  const params=new URLSearchParams({q,fl:["identifier","title","creator","date","mediatype"].join(","),rows:"12",page:"1",output:"json",sort:"downloads desc"});
  const response=await fetch(`https://archive.org/advancedsearch.php?${params.toString()}`,{mode:"cors",cache:"no-store"});
  if(!response.ok)throw new Error(`Internet Archive search failed (${response.status}).`);
  const data=await response.json(),docs=data.response?.docs||[];
  const items=await Promise.all(docs.slice(0,10).map(async doc=>{
    const id=doc.identifier;try{
      const metaResponse=await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`,{mode:"cors",cache:"no-store"});
      if(!metaResponse.ok)return null;const meta=await metaResponse.json();
      const files=(meta.files||[]).filter(f=>f.name&&!f.name.endsWith("/"));
      const audioFiles=files.filter(f=>/\.(mp3|ogg|oga|opus|wav|flac|m4a)$/i.test(f.name)&&Number(f.size||0)<=1024*1024*1024).slice(0,30).map(f=>({name:f.name,size:Number(f.size)||0,format:f.format||"Audio"}));
      const zipFiles=files.filter(f=>/\.zip$/i.test(f.name)&&Number(f.size||0)<=1024*1024*1024).slice(0,3).map(f=>({name:f.name,size:Number(f.size)||0}));
      const generalFiles=files.filter(f=>!(/\.(mp3|ogg|oga|opus|wav|flac|m4a)$/i.test(f.name))&&Number(f.size||0)<=1024*1024*1024).slice(0,12).map(f=>({name:f.name,size:Number(f.size)||0,format:f.format||"Public file"}));
      return {id,title:doc.title||id,creator:Array.isArray(doc.creator)?doc.creator.join(", "):doc.creator||"",year:String(doc.date||"").slice(0,4),mediatype:doc.mediatype||"",description:typeof meta.metadata?.description==="string"?meta.metadata.description.slice(0,240):"",pageUrl:`https://archive.org/details/${encodeURIComponent(id)}`,audioFiles,zipFiles,files:generalFiles};
    }catch{return null;}
  }));
  return {items:items.filter(item=>item&&(mode!=="audio"||item.audioFiles.length||item.zipFiles.length)),total:Number(data.response?.numFound)||0};
}
async function searchInternetArchive(){
  if(IS_STANDALONE){
    const query=$("archiveQuery").value.trim(),button=$("archiveSearchBtn"),box=$("archiveResults");
    if(query.length<2){$("archiveStatus").textContent="Enter at least two characters to search.";return;}
    button.disabled=true;button.textContent="SEARCHING…";box.replaceChildren();
    try{const data=await standaloneArchiveSearch(query,"audio");renderArchiveResults(data.items||[]);$("archiveStatus").textContent=`${(data.items||[]).length} result(s) from Internet Archive. Direct downloads open from archive.org.`;}
    catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=`${error.message||"Archive search unavailable."} If your browser blocks cross-origin access, open Internet Archive search directly.`;box.append(empty);$("archiveStatus").textContent="Standalone archive search could not reach Internet Archive.";}
    finally{button.disabled=false;button.textContent="SEARCH ARCHIVE";}return;
  }
  const query=$("archiveQuery").value.trim();
  if(query.length<2){$("archiveStatus").textContent="Enter at least two characters to search.";return;}
  const button=$("archiveSearchBtn"),box=$("archiveResults");button.disabled=true;button.textContent="SEARCHING…";
  box.replaceChildren();const loading=document.createElement("div");loading.className="empty-state";loading.textContent="Searching Internet Archive and checking downloadable files…";box.append(loading);
  $("archiveStatus").textContent=`Searching for “${query}”…`;
  try{
    const response=await fetch(`/api/archive/search?q=${encodeURIComponent(query)}`,{cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||`Archive search failed (${response.status}).`);
    renderArchiveResults(data.items||[]);
    $("archiveStatus").textContent=`${(data.items||[]).length} result(s) shown${data.total?` · ${Number(data.total).toLocaleString()} catalog matches`:""}. ZIPs can be downloaded directly; audio files can be bundled below.`;
  }catch(error){
    box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"Could not reach Internet Archive.";box.append(empty);
    $("archiveStatus").textContent="Search is temporarily unavailable. Check your connection and try again.";
  }finally{button.disabled=false;button.textContent="SEARCH ARCHIVE";}
}
async function buildArchiveZip(item,button){
  if(!window.JSZip){$("archiveStatus").textContent="The ZIP library did not load. Reload the game and try again.";return;}
  const files=(item.audioFiles||[]).filter(file=>!file.size||file.size<=1024*1024*1024).slice(0,20);
  if(!files.length){$("archiveStatus").textContent="This item has no downloadable audio files within the 1 GB ZIP limit.";return;}
  button.disabled=true;const original=button.textContent;button.textContent="BUILDING…";
  const zip=new JSZip();let total=0,added=0;
  try{
    for(const file of files){
      $("archiveStatus").textContent=`Bundling ${added+1}/${files.length}: ${file.name.split("/").pop()}…`;
      const response=await fetch(archiveFileURL(item,file));
      if(!response.ok)throw new Error(`Could not download ${file.name.split("/").pop()} (${response.status}).`);
      const blob=await response.blob();total+=blob.size;
      if(total>1024*1024*1024)throw new Error("The combined ZIP would exceed the 1 GB in-browser bundle limit.");
      zip.file(file.name,blob);added++;
    }
    const blob=await zip.generateAsync({type:"blob",compression:"STORE"},meta=>{
      $("archiveStatus").textContent=`Building ZIP… ${Math.round(meta.percent)}%`;
    });
    if(blob.size>1024*1024*1024)throw new Error("The generated ZIP exceeds the 1 GB download limit.");
    const url=URL.createObjectURL(blob),anchor=document.createElement("a");
    anchor.href=url;anchor.download=`${(item.id||"archive-music").replace(/[^a-z0-9_-]/gi,"_")}-music.zip`;
    document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    $("archiveStatus").textContent=`Built ${added} track(s) into ${anchor.download}. You can import this ZIP in SOUNDTRACK.`;
  }catch(error){$("archiveStatus").textContent=error.message||"Could not build a music ZIP from this item.";}
  finally{button.disabled=false;button.textContent=original;}
}
function cellKey(row,col){return `${row}:${col}`;}
function safeSpawnCell(row,col){return row>=8&&row<=10&&col>=7&&col<=9;}
function arenaCellsFromLayout(arena){
  const cells=new Set();
  for(const block of (arena.obstacles||[]).filter(item=>item&&typeof item==="object")){
    const bx=Number(block.x)||0,bz=Number(block.z)||0;
    const halfW=Math.max(.4,Number(block.width)||3)/2,halfD=Math.max(.4,Number(block.depth)||3)/2;
    let cols=[],rows=[];
    for(let col=0;col<ARENA_GRID_SIZE;col++)if(Math.abs((col-ARENA_GRID_CENTER)*ARENA_CELL_SPACING-bx)<=halfW)cols.push(col);
    for(let row=0;row<ARENA_GRID_SIZE;row++)if(Math.abs((row-ARENA_GRID_CENTER)*ARENA_CELL_SPACING-bz)<=halfD)rows.push(row);
    if(!cols.length)cols=[THREE.MathUtils.clamp(Math.round(bx/ARENA_CELL_SPACING+ARENA_GRID_CENTER),0,ARENA_GRID_SIZE-1)];
    if(!rows.length)rows=[THREE.MathUtils.clamp(Math.round(bz/ARENA_CELL_SPACING+ARENA_GRID_CENTER),0,ARENA_GRID_SIZE-1)];
    for(const row of rows)for(const col of cols)if(!safeSpawnCell(row,col))cells.add(cellKey(row,col));
  }
  return cells;
}
function getDraftColor(){return Number.parseInt(($("arenaColor")?.value||"0x28d7ff").replace(/^0x/i,""),16)||0x28d7ff;}
function makeDraftArena(){
  const name=($("arenaName")?.value||"MY CUSTOM ARENA").trim().slice(0,24)||"MY CUSTOM ARENA";
  return {...cloneArena(selectedArena),id:"custom-draft",name,description:"Player-built 3D arena",
    obstacles:editorDraftObstacles.map(item=>({...item})),
    botSpawners:editorDraftBotSpawners.map(item=>({...item})),
    itemSpawners:editorDraftItemSpawners.map(item=>({...item}))};
}
function cloneDraftObjects(arena){
  editorDraftObstacles=(arena.obstacles||[]).map(item=>({...item,shape:item.shape||"crate",rotation:Number(item.rotation)||0}));
  editorDraftBotSpawners=(arena.botSpawners||[]).map(item=>({...item}));
  editorDraftItemSpawners=(arena.itemSpawners||[]).map(item=>({...item}));
  arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});
  editorDraftDirty=false;
}
function updateActiveArenaLabel(){
  const label=$("activeArenaLabel");if(label)label.textContent=`ACTIVE ARENA · ${selectedArena.name}`;
  const modeLabel=$("modeLabel");if(modeLabel){modeLabel.style.display=running?"none":"";if(!running)modeLabel.textContent=`${mode==="bots"?"BOT SKIRMISH":"ONLINE FREE-FOR-ALL"} · ${selectedArena.name}`;}
}
function updateArenaStudioCount(){
  const total=editorDraftObstacles.length+editorDraftBotSpawners.length+editorDraftItemSpawners.length;
  const count=$("arenaBlockCount");if(count)count.textContent=`${String(total).padStart(2,"0")} OBJECTS`;
  const status=$("arenaEditorCounts");if(status)status.textContent=`OBSTACLES ${editorDraftObstacles.length} · BOT SPAWNERS ${editorDraftBotSpawners.length} · ITEM SPAWNERS ${editorDraftItemSpawners.length}`;
}
function renderArenaGrid(){
  const grid=$("arenaGrid");if(!grid)return;grid.replaceChildren();
  for(let row=0;row<ARENA_GRID_SIZE;row++)for(let col=0;col<ARENA_GRID_SIZE;col++){
    const safe=safeSpawnCell(row,col),key=cellKey(row,col),filled=arenaDraftCells.has(key);
    const tile=document.createElement("button");tile.type="button";tile.className=`arena-cell${safe?" safe":""}${filled?" filled":""}`;
    tile.disabled=safe;tile.setAttribute("aria-label",safe?"Reserved player spawn zone":`${filled?"Remove":"Place"} cover at grid ${row+1}, ${col+1}`);
    tile.title=safe?"Reserved player spawn":"Click to place or remove cover";
    if(!safe)tile.addEventListener("click",()=>{
      const x=(col-ARENA_GRID_CENTER)*ARENA_CELL_SPACING,z=(row-ARENA_GRID_CENTER)*ARENA_CELL_SPACING;
      pushEditorHistory();
      if(filled){editorDraftObstacles=editorDraftObstacles.filter(item=>!(Math.abs(item.x-x)<=Math.max(1.5,item.width/2)&&Math.abs(item.z-z)<=Math.max(1.5,item.depth/2)));}
      else if(editorDraftObstacles.length>=100){$("arenaStudioNote").textContent="This arena already has the maximum of 100 obstacles.";return;}
      else editorDraftObstacles.push({x,z,width:3.8,depth:3.8,height:2.6,color:getDraftColor(),shape:"crate",rotation:0});
      editorDraftDirty=true;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});
      updateArenaStudioCount();renderArenaGrid();renderArenaEditorWorld();
      $("arenaStudioNote").textContent="Unsaved layout edit. Continue building in 3D, then save or use the arena.";
    });
    grid.append(tile);
  }
  updateArenaStudioCount();
}
function makeEditorObstacleMesh(item){
  const group=new THREE.Group(),color=Number(item.color)||0x28d7ff;
  const w=Number(item.width)||3,d=Number(item.depth)||3,h=Number(item.height)||2.5,shape=item.shape||"crate",elevation=Number(item.elevation)||0;
  const solidMat=mat(color,color,.42,.42),glow=new THREE.MeshBasicMaterial({color}),glass=new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.55,transparent:true,opacity:.24,metalness:.35,roughness:.18,side:THREE.DoubleSide});
  const add=(geometry,material,y=0,rotation=null)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.y=y;if(rotation)mesh.rotation.set(...rotation);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;};
  if(shape==="pillar"||shape==="spire")add(new THREE.CylinderGeometry(w*.42,w*.5,h,shape==="spire"?6:12),solidMat,elevation+h/2);
  else if(shape==="gravity-well"){
    add(new THREE.CylinderGeometry(w*.48,w*.56,.42,16),solidMat,elevation+.21);
    const core=add(new THREE.SphereGeometry(Math.min(w,d)*.22,20,16),glow,elevation+h*.46);core.scale.y=1.35;
    const ringA=add(new THREE.TorusGeometry(Math.min(w,d)*.34,.09,10,48),glow,elevation+h*.46,[Math.PI/2,0,0]);
    const ringB=add(new THREE.TorusGeometry(Math.min(w,d)*.44,.045,8,48),solidMat,elevation+h*.46,[.55,.35,.2]);
    ringA.userData.gravityRing=true;ringB.userData.gravityRing=true;
  }else if(shape==="shield-dome"){
    const dome=add(new THREE.SphereGeometry(1,24,16),glass,elevation+h*.45);dome.scale.set(w*.5,h*.48,d*.5);
    const ring=add(new THREE.TorusGeometry(Math.max(w,d)*.38,.055,8,36),glow,elevation+.12,[Math.PI/2,0,0]);ring.scale.set(1,Math.min(w,d)/Math.max(w,d),1);
  }else if(shape==="portal"){
    const frame=add(new THREE.TorusGeometry(Math.min(w,h)*.43,.18,10,40),solidMat,elevation+h*.55,[0,0,0]);frame.scale.set(1,h/Math.max(.1,w),1);
    const core=add(new THREE.CircleGeometry(Math.min(w,h)*.37,32),glass,elevation+h*.55,[0,0,0]);core.scale.set(1,h/Math.max(.1,w),1);
    add(new THREE.BoxGeometry(w,.2,.35),solidMat,elevation+.12);
  }else if(shape==="turret"){
    add(new THREE.CylinderGeometry(w*.44,w*.5,.48,12),solidMat,elevation+.24);
    const head=add(new THREE.CylinderGeometry(w*.28,w*.34,h*.58,10),solidMat,elevation+.48+h*.29);head.userData.turretHead=true;
    const barrel=add(new THREE.BoxGeometry(.26,.28,w*.72),glow,elevation+.48+h*.48);barrel.position.z=-w*.34;head.add(barrel);group.userData.turretHead=head;
    const lens=add(new THREE.SphereGeometry(.28,12,10),glow,elevation+h*.84);lens.position.z=-.25;
  }else if(shape==="laser-wall"){
    const beam=add(new THREE.BoxGeometry(w,h,d),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.55}),elevation+h/2);
    const edge=add(new THREE.EdgesGeometry(beam.geometry),new THREE.LineBasicMaterial({color:0xffffff}),elevation+h/2);edge.material.transparent=true;edge.material.opacity=.7;
  }else{
    const geometry=new THREE.BoxGeometry(w,h,d),mesh=add(geometry,shape==="speed-pad"||shape==="heal-station"?glass:solidMat,elevation+h/2);
    if(shape==="platform"){
      const under=add(new THREE.BoxGeometry(w*.82,.18,d*.82),solidMat,elevation-.08);
      const topGlow=add(new THREE.BoxGeometry(w*.94,.035,d*.94),glow,elevation+h*.52);
      topGlow.position.y=elevation+h*.52;
    }
    if(shape==="ramp")mesh.rotation.z=-.22;
    if(shape==="jump-pad"||shape==="launch-pad"||shape==="speed-pad"||shape==="heal-station"){
      const ring=add(new THREE.TorusGeometry(Math.min(w,d)*.34,.06,7,32),glow,elevation+h+.08,[Math.PI/2,0,0]);
      if(shape==="heal-station")add(new THREE.OctahedronGeometry(.55,0),glow,elevation+h+1.0);
      if(shape==="speed-pad")for(let i=-1;i<=1;i++)add(new THREE.BoxGeometry(.12,.07,d*.72),glow,elevation+h+.05).position.x=i*w*.23;
      if(shape==="launch-pad")add(new THREE.ConeGeometry(.35,.8,8),glow,elevation+h+.42,[0,0,0]);
    }
  }
  if(["crate","pillar","barrier","ramp","spire","turret","platform"].includes(shape)){
    const bounds=new THREE.BoxGeometry(w,h,d),edge=new THREE.LineSegments(new THREE.EdgesGeometry(bounds),new THREE.LineBasicMaterial({color:0xc8faff,transparent:true,opacity:.42}));edge.position.y=elevation+h/2;if(shape==="ramp")edge.rotation.z=-.22;group.add(edge);bounds.dispose();
  }
  group.position.set(item.x,0,item.z);group.rotation.y=Number(item.rotation)||0;return group;
}
function makeEditorSpawnerMesh(x,z,kind){
  const group=new THREE.Group(),isBot=kind==="bot"||kind==="bot-spawner",color=isBot?0xff4eaa:kind==="token"?0xb98cff:0xffd36a;
  const base=new THREE.Mesh(new THREE.CylinderGeometry(.85,.95,.15,24),mat(0x10263c,color,.3,.5));base.position.y=.08;group.add(base);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.95,.055,7,36),new THREE.MeshBasicMaterial({color}));ring.rotation.x=Math.PI/2;ring.position.y=.18;group.add(ring);
  const beacon=new THREE.Mesh(new THREE.CylinderGeometry(.12,.18,.9,8),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.8}));beacon.position.y=.62;group.add(beacon);
  group.position.set(x,0,z);return group;
}
function disposeThreeObject(object){object.traverse(child=>{if(child.geometry)child.geometry.dispose();if(child.material){if(Array.isArray(child.material))child.material.forEach(m=>m.dispose());else child.material.dispose();}});}
function initArena3DEditor(){
  const host=$("arena3dEditor");if(!host||editorRenderer)return;
  try{
    editorScene=new THREE.Scene();editorScene.background=new THREE.Color(0x071321);editorScene.fog=new THREE.Fog(0x071321,72,150);
    editorCamera=new THREE.PerspectiveCamera(48,Math.max(1,host.clientWidth)/Math.max(1,host.clientHeight),.1,320);
    editorCamera.position.set(66,49,66);
    editorRenderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:"default",stencil:false});
    editorRenderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6));editorRenderer.setSize(host.clientWidth,host.clientHeight);
    editorRenderer.outputColorSpace=THREE.SRGBColorSpace;host.append(editorRenderer.domElement);
    editorControls=new OrbitControls(editorCamera,editorRenderer.domElement);editorControls.target.set(0,0,0);editorControls.enableDamping=true;editorControls.dampingFactor=.08;editorControls.maxPolarAngle=Math.PI/2.08;editorControls.minDistance=22;editorControls.maxDistance=155;
    editorScene.add(new THREE.HemisphereLight(0x9deaff,0x132239,2));
    const light=new THREE.DirectionalLight(0xffffff,2.1);light.position.set(14,28,12);editorScene.add(light);
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(116,116),new THREE.MeshStandardMaterial({color:0x14283e,roughness:.82,metalness:.18}));floor.rotation.x=-Math.PI/2;floor.userData.editorFloor=true;editorScene.add(floor);
    const grid=new THREE.GridHelper(116,116,0x54f6ff,0x29465e);grid.position.y=.018;editorScene.add(grid);
    const spawn=new THREE.Mesh(new THREE.CylinderGeometry(2.5,2.5,.12,40),new THREE.MeshStandardMaterial({color:0x173d49,emissive:0x1a9bb3,emissiveIntensity:.25,metalness:.5}));spawn.position.set(0,.07,8);editorScene.add(spawn);
    const spawnRing=new THREE.Mesh(new THREE.TorusGeometry(3.05,.06,8,50),new THREE.MeshBasicMaterial({color:0x62ffb6}));spawnRing.rotation.x=Math.PI/2;spawnRing.position.set(0,.15,8);editorScene.add(spawnRing);
    editorWorld=new THREE.Group();editorScene.add(editorWorld);
    editorSelectionRing=new THREE.Mesh(new THREE.TorusGeometry(1.6,.055,8,48),new THREE.MeshBasicMaterial({color:0xffdf87}));editorSelectionRing.rotation.x=Math.PI/2;editorSelectionRing.position.y=.06;editorSelectionRing.visible=false;editorScene.add(editorSelectionRing);
    let down=null;
    editorRenderer.domElement.addEventListener("pointerdown",event=>{if(event.button!==0)return;down={x:event.clientX,y:event.clientY};});
    editorRenderer.domElement.addEventListener("pointerup",event=>{
      if(!down||event.button!==0)return;const moved=Math.hypot(event.clientX-down.x,event.clientY-down.y);down=null;if(moved>6)return;
      const rect=editorRenderer.domElement.getBoundingClientRect(),pointer=new THREE.Vector2(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
      const pickRay=new THREE.Raycaster();pickRay.setFromCamera(pointer,editorCamera);
      const tool=$("editorTool")?.value||"crate";
      const objectHits=pickRay.intersectObjects(editorWorld.children,true);
      if(objectHits.length){
        let root=objectHits[0].object;while(root.parent&&root.parent!==editorWorld)root=root.parent;
        const ref=root.userData.editorRef;
        if(ref&&(tool==="select"||tool==="move")){selectEditorObject(ref.kind,ref.index);return;}
      }
      const floorHit=pickRay.intersectObjects(editorScene.children.filter(child=>child.userData.editorFloor),false)[0];if(!floorHit)return;
      const x=THREE.MathUtils.clamp(Math.round(floorHit.point.x),-55,55),z=THREE.MathUtils.clamp(Math.round(floorHit.point.z),-55,55);
      if(tool==="move"&&editorSelection){moveSelectedEditorObject(x,z);return;}
      if(tool==="select"){selectEditorObject(null,-1);return;}
      placeEditorItem(x,z);
    });
    editorRenderer.domElement.addEventListener("contextmenu",event=>event.preventDefault());
    renderArenaEditorWorld();
  }catch(error){host.textContent=`3D editor unavailable: ${error.message||"WebGL could not be initialized."}`;}
}
function renderArenaEditorWorld(){
  if(!editorWorld)return;
  while(editorWorld.children.length){const child=editorWorld.children[0];editorWorld.remove(child);disposeThreeObject(child);}
  editorDraftObstacles.forEach((item,index)=>{const mesh=makeEditorObstacleMesh(item);mesh.userData.editorRef={kind:"obstacle",index};if(editorSelection?.kind==="obstacle"&&editorSelection.index===index)mesh.scale.setScalar(1.045);editorWorld.add(mesh);});
  editorDraftBotSpawners.forEach((item,index)=>{const mesh=makeEditorSpawnerMesh(item.x,item.z,"bot");mesh.userData.editorRef={kind:"bot",index};if(editorSelection?.kind==="bot"&&editorSelection.index===index)mesh.scale.setScalar(1.12);editorWorld.add(mesh);});
  editorDraftItemSpawners.forEach((item,index)=>{const mesh=makeEditorSpawnerMesh(item.x,item.z,item.kind);mesh.userData.editorRef={kind:"item",index};if(editorSelection?.kind==="item"&&editorSelection.index===index)mesh.scale.setScalar(1.12);editorWorld.add(mesh);});
  if(editorSelectionRing){const selected=getSelectedEditorObject();if(selected){editorSelectionRing.position.set(selected.x,.07,selected.z);editorSelectionRing.scale.setScalar(Math.max(1,Math.min(4,selected.width?Math.max(selected.width,selected.depth)/3:1)));editorSelectionRing.visible=true;}else editorSelectionRing.visible=false;}
  updateEditorSelectionUI();updateArenaStudioCount();
}
function getSelectedEditorObject(){
  if(!editorSelection)return null;
  const list=editorSelection.kind==="obstacle"?editorDraftObstacles:editorSelection.kind==="bot"?editorDraftBotSpawners:editorDraftItemSpawners;
  return list[editorSelection.index]||null;
}
function updateEditorSelectionUI(){
  const selected=getSelectedEditorObject(),label=$("editorSelectionInfo");
  if(label)label.textContent=selected?`${editorSelection.kind.toUpperCase()} SELECTED · X ${Number(selected.x).toFixed(1)} · Z ${Number(selected.z).toFixed(1)}${selected.height?` · HEIGHT ${Number(selected.height).toFixed(1)}`:""}`:"NO OBJECT SELECTED · CHOOSE SELECT OBJECT";
  for(const id of ["duplicateEditorBtn","deleteEditorBtn","raiseEditorBtn","lowerEditorBtn","rotateSelectedEditorBtn","nudgeLeftBtn","nudgeRightBtn","nudgeUpBtn","nudgeDownBtn"]){const button=$(id);if(button)button.disabled=!selected;}
  if($("undoEditorBtn"))$("undoEditorBtn").disabled=!editorUndoStack.length;
  if($("redoEditorBtn"))$("redoEditorBtn").disabled=!editorRedoStack.length;
}
function editorSnapshot(){return JSON.stringify({obstacles:editorDraftObstacles,botSpawners:editorDraftBotSpawners,itemSpawners:editorDraftItemSpawners});}
function pushEditorHistory(){
  editorUndoStack.push(editorSnapshot());if(editorUndoStack.length>40)editorUndoStack.shift();editorRedoStack=[];updateEditorSelectionUI();
}
function restoreEditorSnapshot(snapshot){
  const data=JSON.parse(snapshot);editorDraftObstacles=(data.obstacles||[]).map(item=>({...item}));editorDraftBotSpawners=(data.botSpawners||[]).map(item=>({...item}));editorDraftItemSpawners=(data.itemSpawners||[]).map(item=>({...item}));
  editorSelection=null;editorDraftDirty=true;editingArenaDraft=true;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});renderArenaEditorWorld();renderArenaGrid();
}
function undoEditorAction(){if(!editorUndoStack.length)return;editorRedoStack.push(editorSnapshot());restoreEditorSnapshot(editorUndoStack.pop());$("arenaStudioNote").textContent="Undo complete.";}
function redoEditorAction(){if(!editorRedoStack.length)return;editorUndoStack.push(editorSnapshot());restoreEditorSnapshot(editorRedoStack.pop());$("arenaStudioNote").textContent="Redo complete.";}
function selectEditorObject(kind,index){
  editorSelection=kind&&index>=0?{kind,index}:null;renderArenaEditorWorld();
  const selected=getSelectedEditorObject();$("arenaStudioNote").textContent=selected?`Selected ${kind} at X ${selected.x.toFixed(1)}, Z ${selected.z.toFixed(1)}. Use the editor controls to refine it.`:"Selection cleared.";
}
function moveSelectedEditorObject(x,z){
  const selected=getSelectedEditorObject();if(!selected)return;
  if(Math.hypot(x,z-8)<3.2){$("arenaStudioNote").textContent="That area is reserved for the player spawn.";return;}
  pushEditorHistory();selected.x=x;selected.z=z;editorDraftDirty=true;editingArenaDraft=true;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});renderArenaEditorWorld();renderArenaGrid();$("arenaStudioNote").textContent="Selected object moved. Save or use this arena to keep the change.";
}
function mutateSelectedEditorObject(mutator,message){
  const selected=getSelectedEditorObject();if(!selected)return;
  pushEditorHistory();mutator(selected);selected.x=THREE.MathUtils.clamp(Number(selected.x)||0,-55,55);selected.z=THREE.MathUtils.clamp(Number(selected.z)||0,-55,55);
  editorDraftDirty=true;editingArenaDraft=true;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});renderArenaEditorWorld();renderArenaGrid();$("arenaStudioNote").textContent=message;
}
function duplicateSelectedEditorObject(){
  const selected=getSelectedEditorObject();if(!selected)return;
  const target=editorSelection.kind==="obstacle"?editorDraftObstacles:editorSelection.kind==="bot"?editorDraftBotSpawners:editorDraftItemSpawners;
  const limit=editorSelection.kind==="obstacle"?100:editorSelection.kind==="bot"?12:20;if(target.length>=limit){$("arenaStudioNote").textContent=`This object type has reached its limit of ${limit}.`;return;}
  pushEditorHistory();const copy={...selected,x:THREE.MathUtils.clamp(selected.x+2.6,-55,55),z:THREE.MathUtils.clamp(selected.z+2.6,-55,55)};target.push(copy);editorSelection={kind:editorSelection.kind,index:target.length-1};editorDraftDirty=true;editingArenaDraft=true;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});renderArenaEditorWorld();renderArenaGrid();$("arenaStudioNote").textContent="Object duplicated.";
}
function deleteSelectedEditorObject(){
  if(!getSelectedEditorObject())return;pushEditorHistory();
  const target=editorSelection.kind==="obstacle"?editorDraftObstacles:editorSelection.kind==="bot"?editorDraftBotSpawners:editorDraftItemSpawners;target.splice(editorSelection.index,1);editorSelection=null;editorDraftDirty=true;editingArenaDraft=true;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});renderArenaEditorWorld();renderArenaGrid();$("arenaStudioNote").textContent="Selected object deleted.";
}
function bindEditorSelectionControls(){
  $("undoEditorBtn").addEventListener("click",undoEditorAction);$("redoEditorBtn").addEventListener("click",redoEditorAction);
  $("duplicateEditorBtn").addEventListener("click",duplicateSelectedEditorObject);$("deleteEditorBtn").addEventListener("click",deleteSelectedEditorObject);
  $("raiseEditorBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.elevation=Math.min(12,(Number(item.elevation)||0)+1);},"Selected object raised by one unit."));
  $("lowerEditorBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.elevation=Math.max(0,(Number(item.elevation)||0)-1);},"Selected object lowered by one unit."));
  $("rotateSelectedEditorBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.rotation=(Number(item.rotation)||0)+Math.PI/4;},"Selected object rotated 45 degrees."));
  $("nudgeLeftBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.x-=1.5;},"Selected object nudged left."));
  $("nudgeRightBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.x+=1.5;},"Selected object nudged right."));
  $("nudgeUpBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.z-=1.5;},"Selected object nudged forward."));
  $("nudgeDownBtn").addEventListener("click",()=>mutateSelectedEditorObject(item=>{item.z+=1.5;},"Selected object nudged backward."));
  updateEditorSelectionUI();
}
function animateArenaEditor(){
  if(!editorRenderer||!editorScene||$("arenaPanel")?.classList.contains("hidden")){editorRaf=0;return;}
  editorRaf=requestAnimationFrame(animateArenaEditor);editorControls?.update();editorRenderer.render(editorScene,editorCamera);
}
function activateArenaEditor(){
  initArena3DEditor();
  if(editorRenderer){const host=$("arena3dEditor");editorCamera.aspect=Math.max(1,host.clientWidth)/Math.max(1,host.clientHeight);editorCamera.updateProjectionMatrix();editorRenderer.setSize(host.clientWidth,host.clientHeight);renderArenaEditorWorld();if(!editorRaf)animateArenaEditor();}
}
function placeEditorItem(x,z){
  const tool=$("editorTool")?.value||"crate",size=$("editorSize")?.value||"medium",scale=size==="small"?.72:size==="large"?1.35:1,color=getDraftColor();
  if(["select","move"].includes(tool))return;
  if(tool!=="erase"&&Math.hypot(x,z-8)<3.2){$("arenaStudioNote").textContent="That area is reserved for the player spawn.";return;}
  if(tool==="erase"){
    pushEditorHistory();
    let target={kind:"obstacle",index:-1,distance:Infinity};
    const inspect=(items,kind)=>items.forEach((item,index)=>{const distance=Math.hypot(item.x-x,item.z-z);if(distance<target.distance)target={kind,index,distance};});
    inspect(editorDraftObstacles,"obstacle");inspect(editorDraftBotSpawners,"bot");inspect(editorDraftItemSpawners,"item");
    if(target.distance>4.2||target.index<0){$("arenaStudioNote").textContent="No nearby object to erase. Click closer to an object.";return;}
    if(target.kind==="obstacle")editorDraftObstacles.splice(target.index,1);else if(target.kind==="bot")editorDraftBotSpawners.splice(target.index,1);else editorDraftItemSpawners.splice(target.index,1);
  }else if(tool==="bot-spawner"){
    pushEditorHistory();
    if(editorDraftBotSpawners.length>=12){$("arenaStudioNote").textContent="This arena already has the maximum of 12 bot spawners.";return;}
    editorDraftBotSpawners.push({x,z,count:size==="small"?1:size==="large"?4:2});
  }else if(tool==="coin-spawner"||tool==="token-spawner"){
    pushEditorHistory();
    if(editorDraftItemSpawners.length>=20){$("arenaStudioNote").textContent="This arena already has the maximum of 20 item spawners.";return;}
    editorDraftItemSpawners.push({x,z,kind:tool==="token-spawner"?"token":"coin",interval:size==="small"?32:size==="large"?14:22});
  }else{
    pushEditorHistory();
    if(editorDraftObstacles.length>=100){$("arenaStudioNote").textContent="This arena already has the maximum of 100 obstacles.";return;}
    const dimensions={crate:[2.8,2.8,2.5],pillar:[1.7,1.7,5.5],barrier:[7.2,1.2,2.5],ramp:[4.2,3.2,1.5],platform:[6.2,5.2,.65],"jump-pad":[3.2,3.2,.65],spire:[3.2,3.2,11],"launch-pad":[3.8,3.8,.8],"speed-pad":[5.6,2.1,.35],"heal-station":[2.6,2.6,3.2],portal:[3.2,.7,5.6],turret:[2.8,2.8,3.2],"shield-dome":[8,8,7],"laser-wall":[8,.35,4.2],"gravity-well":[7.6,7.6,5.8]}[tool]||[3,3,2.5];
    editorDraftObstacles.push({x,z,width:dimensions[0]*scale,depth:dimensions[1]*scale,height:dimensions[2]*scale,elevation:0,color,shape:tool,rotation:editorRotation});
  }
  editorDraftDirty=true;editingArenaDraft=true;editorSelection=null;arenaDraftCells=arenaCellsFromLayout({obstacles:editorDraftObstacles});
  renderArenaEditorWorld();renderArenaGrid();
  $("arenaStudioNote").textContent=`Placed ${tool.replaceAll("-"," ").toUpperCase()} at ${x}, ${z}. Save or use the arena to keep your changes.`;
}
function updateArenaEditorRotation(){editorRotation+=Math.PI/4;$("rotateEditorBtn").textContent=`ROTATE ${Math.round(editorRotation*180/Math.PI)%360}°`;$("arenaStudioNote").textContent="Next placed obstacle will use the updated rotation.";}
function renderArenaPresets(){
  const holder=$("arenaPresets");if(!holder)return;holder.replaceChildren();
  [...ARENA_PRESETS,...customArenas].forEach(arena=>{
    const card=document.createElement("button");card.type="button";
    card.className=`arena-card${arena.id===selectedArena.id?" active":""}${arena.id.startsWith("custom-")?" saved-arena-card":""}`;
    card.setAttribute("aria-pressed",String(arena.id===selectedArena.id));
    const title=document.createElement("strong");title.textContent=arena.name;
    const desc=document.createElement("small");desc.textContent=arena.description||`${arena.obstacles.length} objects`;
    const mini=document.createElement("span");mini.className="arena-mini";
    for(let row=0;row<3;row++)for(let col=0;col<7;col++){
      const cell=document.createElement("i"),x=(col-3)*6,z=(row-1)*12;
      if((arena.obstacles||[]).some(block=>Math.abs(block.x-x)<Math.max(2.5,block.width*.55)&&Math.abs(block.z-z)<Math.max(3,block.depth*.55)))cell.classList.add("block");
      else if(row===2&&col===3)cell.classList.add("spawn");mini.append(cell);
    }
    card.append(title,desc,mini);card.addEventListener("click",()=>selectArena(arena));holder.append(card);
  });
}
function renderArenaStudio(){renderArenaPresets();renderArenaGrid();renderArenaEditorWorld();updateActiveArenaLabel();activateArenaEditor();}
function selectArena(arena){
  selectedArena=cloneArena(arena);cloneDraftObjects(selectedArena);editingArenaDraft=false;
  editorSelection=null;editorUndoStack=[];editorRedoStack=[];updateEditorSelectionUI();
  $("arenaName").value=selectedArena.id.startsWith("custom-")?selectedArena.name:`${selectedArena.name.slice(0,17)} CUSTOM`;
  $("arenaStudioNote").textContent=`${selectedArena.name} loaded in the 3D builder. Click the floor to add objects or spawners.`;
  renderArenaPresets();renderArenaGrid();renderArenaEditorWorld();updateActiveArenaLabel();
}
function initArenaStudio(){
  $("clearArenaBtn").addEventListener("click",()=>{
    pushEditorHistory();editorSelection=null;editorDraftObstacles=[];editorDraftBotSpawners=[];editorDraftItemSpawners=[];arenaDraftCells=new Set();editingArenaDraft=true;editorDraftDirty=true;
    renderArenaGrid();renderArenaEditorWorld();$("arenaStudioNote").textContent="Empty arena created. Place geometry and spawners in the 3D viewport.";
  });
  $("rotateEditorBtn").addEventListener("click",updateArenaEditorRotation);
  bindEditorSelectionControls();
  $("useArenaBtn").addEventListener("click",()=>{
    if(editingArenaDraft){selectedArena=makeDraftArena();editingArenaDraft=false;}
    updateActiveArenaLabel();renderArenaPresets();renderArenaGrid();renderArenaEditorWorld();
    $("arenaStudioNote").textContent=`${selectedArena.name} is active with ${selectedArena.obstacles.length} obstacles, ${selectedArena.botSpawners?.length||0} bot spawners, and ${selectedArena.itemSpawners?.length||0} item spawners. Start a match to play it.`;
    if(mode==="lan"&&socket?.readyState===WebSocket.OPEN)sendSocket({type:"arena-config",arena:selectedArena});
  });
  $("saveArenaBtn").addEventListener("click",()=>{
    const custom=makeDraftArena();custom.id=`custom-${Date.now().toString(36)}`;
    customArenas=[custom,...customArenas.filter(item=>item.name!==custom.name)].slice(0,8);
    try{localStorage.setItem("neonArenaCustomMaps",JSON.stringify(customArenas));$("savedArenaNote").textContent="Saved in this browser with all 3D objects and spawners.";}
    catch{$("savedArenaNote").textContent="Could not save to browser storage. Your current draft can still be used this session.";}
    selectedArena=cloneArena(custom);cloneDraftObjects(custom);editingArenaDraft=false;
    editorSelection=null;editorUndoStack=[];editorRedoStack=[];updateEditorSelectionUI();
    $("arenaName").value=custom.name;updateActiveArenaLabel();renderArenaPresets();renderArenaGrid();renderArenaEditorWorld();
    $("arenaStudioNote").textContent=`${custom.name} saved and set as the active arena.`;
  });
  $("arenaName").addEventListener("input",()=>{editingArenaDraft=true;$("arenaStudioNote").textContent="Arena name updated. Save or use this arena to apply the name.";});
  selectArena(selectedArena);
}
function stripMarkup(value){
  return String(value||"").replace(/<br\s*\/?\s*>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/\s+/g," ").trim();
}
function renderWebSearchResults(results=[]){
  const box=$("webSearchResults");box.replaceChildren();
  if(!results.length){const empty=document.createElement("div");empty.className="empty-state";empty.textContent="No web results were returned. Try a different query.";box.append(empty);return;}
  for(const result of results){
    const row=document.createElement("div");row.className="file-row search-result-row";
    const info=document.createElement("div");info.className="file-info";
    const title=document.createElement("strong");title.textContent=result.title||result.url;
    const snippet=document.createElement("small");snippet.textContent=result.snippet||result.url;
    const domain=document.createElement("small");try{domain.textContent=new URL(result.url).hostname;}catch{domain.textContent="Web result";}
    info.append(title,snippet,domain);
    const actions=document.createElement("div");actions.className="file-actions";
    const link=document.createElement("a");link.href=result.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent="OPEN";
    actions.append(link);row.append(info,actions);box.append(row);
  }
}
async function searchWeb(){
  const query=$("webSearchQuery").value.trim(),button=$("webSearchBtn"),box=$("webSearchResults");
  if(IS_STANDALONE){
    if(query.length<2){$("webSearchStatus").textContent="Enter at least two characters to search.";return;}
    const url=`https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
    const opened=window.open(url,"_blank","noopener,noreferrer");
    renderWebSearchResults([{title:`Search the web for “${query}”`,snippet:"Open live search results in DuckDuckGo.",url}]);
    $("webSearchStatus").textContent=opened?"Live search opened in a new tab.":"Your browser blocked the new tab. Use the OPEN result below.";return;
  }
  if(query.length<2){$("webSearchStatus").textContent="Enter at least two characters to search.";return;}
  button.disabled=true;button.textContent="SEARCHING…";box.replaceChildren();
  const loading=document.createElement("div");loading.className="empty-state";loading.textContent=`Searching the web for “${query}”…`;box.append(loading);
  try{
    const response=await fetch(`/api/search/web?q=${encodeURIComponent(query)}`,{cache:"no-store"});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`Web search failed (${response.status}).`);
    renderWebSearchResults(data.results||[]);$("webSearchStatus").textContent=`${(data.results||[]).length} live web result(s) for “${query}”.`;
  }catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"Web search is unavailable.";box.append(empty);$("webSearchStatus").textContent="Search could not be completed. Check your connection and try again.";}
  finally{button.disabled=false;button.textContent="SEARCH WEB";}
}
function generalFileDownloadURL(identifier,file){
  if(IS_STANDALONE)return `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(file.name).replace(/%2F/gi,"/")}`;
  return `/api/archive/general-file?identifier=${encodeURIComponent(identifier)}&file=${encodeURIComponent(file.name)}`;
}
function renderGeneralArchiveItems(items=[],targetId="generalFileResults"){
  const box=$(targetId);box.replaceChildren();
  if(!items.length){const empty=document.createElement("div");empty.className="empty-state";empty.textContent="No matching public files were found. Try a broader phrase.";box.append(empty);return;}
  for(const item of items){
    const row=document.createElement("div");row.className="file-row archive-row";
    const info=document.createElement("div");info.className="file-info";
    const title=document.createElement("strong");title.textContent=item.title||item.id;
    const meta=document.createElement("small");meta.textContent=[item.creator,item.year,item.mediatype].filter(Boolean).join(" · ")||item.id;
    info.append(title,meta);
    if(item.description){const description=document.createElement("small");description.textContent=item.description;info.append(description);}
    const actions=document.createElement("div");actions.className="file-actions";
    (item.files||[]).slice(0,5).forEach(file=>{
      const label=`GET ${file.name.split("/").pop()} · ${formatBytes(file.size)}`;
      actions.append(makeArchiveLink(label,generalFileDownloadURL(item.id,file),file.name.split("/").pop()));
    });
    const source=makeArchiveLink("ITEM PAGE",item.pageUrl);source.target="_blank";source.rel="noopener noreferrer";actions.append(source);
    row.append(info,actions);box.append(row);
  }
}
function renderGeneralFileList(item,targetId){
  const box=$(targetId);box.replaceChildren();
  if(!item.files?.length){const empty=document.createElement("div");empty.className="empty-state";empty.textContent="No supported public general files within 1 GB were found in this item.";box.append(empty);return;}
  item.files.forEach(file=>{
    const row=document.createElement("div");row.className="file-row";
    const info=document.createElement("div");info.className="file-info";
    const title=document.createElement("strong");title.textContent=file.name;
    const meta=document.createElement("small");meta.textContent=`${file.format||"Public file"} · ${formatBytes(file.size)} · 1 GB helper limit`;
    info.append(title,meta);
    const actions=document.createElement("div");actions.className="file-actions";
    actions.append(makeArchiveLink("DOWNLOAD",generalFileDownloadURL(item.id,file),file.name.split("/").pop()));
    row.append(info,actions);box.append(row);
  });
}
async function searchGeneralFiles(){
  if(IS_STANDALONE){
    const query=$("generalFileQuery").value.trim(),button=$("generalFileSearchBtn"),box=$("generalFileResults");
    if(query.length<2){$("generalFileStatus").textContent="Enter at least two characters to search.";return;}
    button.disabled=true;button.textContent="SEARCHING…";box.replaceChildren();
    try{const data=await standaloneArchiveSearch(query,"general");renderGeneralArchiveItems(data.items||[]);$("generalFileStatus").textContent=`${(data.items||[]).length} public Archive item(s). Direct file links open from archive.org.`;}
    catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"Public file search unavailable.";box.append(empty);$("generalFileStatus").textContent="Could not reach Internet Archive.";}
    finally{button.disabled=false;button.textContent="FIND FILES";}return;
  }
  const query=$("generalFileQuery").value.trim(),button=$("generalFileSearchBtn"),box=$("generalFileResults");
  if(query.length<2){$("generalFileStatus").textContent="Enter at least two characters to search.";return;}
  button.disabled=true;button.textContent="SEARCHING…";box.replaceChildren();
  const loading=document.createElement("div");loading.className="empty-state";loading.textContent="Searching public file collections…";box.append(loading);
  try{
    const response=await fetch(`/api/archive/general-search?q=${encodeURIComponent(query)}`,{cache:"no-store"});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`File search failed (${response.status}).`);
    renderGeneralArchiveItems(data.items||[]);$("generalFileStatus").textContent=`${(data.items||[]).length} item(s) shown from ${Number(data.total||0).toLocaleString()} catalog matches. Only public, supported non-audio files up to 1 GB are offered.`;
  }catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"File search is unavailable.";box.append(empty);$("generalFileStatus").textContent="The public file catalog could not be reached.";}
  finally{button.disabled=false;button.textContent="FIND FILES";}
}
async function listArchiveItemFiles(){
  if(IS_STANDALONE){
    const raw=$("archiveItemId").value.trim(),button=$("archiveItemBtn"),box=$("archiveItemResults");
    if(!raw){$("archiveItemStatus").textContent="Paste an Internet Archive item ID or item URL first.";return;}
    const id=raw.match(/(?:details|download)\/([^/?#]+)/i)?.[1]||raw;
    button.disabled=true;button.textContent="CHECKING…";box.replaceChildren();
    try{const response=await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`,{mode:"cors",cache:"no-store"});if(!response.ok)throw new Error(`Archive item lookup failed (${response.status}).`);const meta=await response.json();const files=(meta.files||[]).filter(f=>f.name&&!f.name.endsWith("/")&&Number(f.size||0)<=1024*1024*1024&&!/\.(mp3|ogg|oga|opus|wav|flac|m4a)$/i.test(f.name)).slice(0,80).map(f=>({name:f.name,size:Number(f.size)||0,format:f.format||"Public file"}));renderGeneralFileList({id,title:meta.metadata?.title||id,files},"archiveItemResults");$("archiveItemStatus").textContent=`${meta.metadata?.title||id}: ${files.length} supported file(s).`;}
    catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"Could not inspect that item.";box.append(empty);$("archiveItemStatus").textContent="Check the item ID or URL and try again.";}
    finally{button.disabled=false;button.textContent="LIST FILES";}return;
  }
  const raw=$("archiveItemId").value.trim(),button=$("archiveItemBtn"),box=$("archiveItemResults");
  if(!raw){$("archiveItemStatus").textContent="Paste an Internet Archive item ID or item URL first.";return;}
  button.disabled=true;button.textContent="CHECKING…";box.replaceChildren();
  const loading=document.createElement("div");loading.className="empty-state";loading.textContent="Checking public item metadata and supported files…";box.append(loading);
  try{
    const response=await fetch(`/api/archive/general-item?identifier=${encodeURIComponent(raw)}`,{cache:"no-store"});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`Could not inspect item (${response.status}).`);
    renderGeneralFileList(data,"archiveItemResults");$("archiveItemStatus").textContent=`${data.title||data.id}: ${(data.files||[]).length} supported general file(s).`;
  }catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"Could not inspect that item.";box.append(empty);$("archiveItemStatus").textContent="Check the item ID or URL and try again.";}
  finally{button.disabled=false;button.textContent="LIST FILES";}
}
async function searchOpenMusic(){
  const query=$("webMusicQuery").value.trim();
  if(!query){$("webMusicResults").textContent="Enter an artist, title, or genre to search.";return;}
  const box=$("webMusicResults");box.replaceChildren();
  const loading=document.createElement("div");loading.className="empty-state";loading.textContent="Searching openly licensed audio…";box.append(loading);
  try{
    const params=new URLSearchParams({
      action:"query",format:"json",generator:"search",gsrsearch:`filemime:audio ${query}`,
      gsrnamespace:"6",gsrlimit:"30",prop:"imageinfo",iiprop:"url|extmetadata",
      iiextmetadatafilter:"Artist|LicenseShortName|LicenseUrl|ImageDescription",origin:"*"
    });
    const response=await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
    if(!response.ok)throw new Error("Wikimedia Commons search is unavailable.");
    const data=await response.json();
    const pages=Object.values(data.query?.pages||{});
    const allowed=pages.map(page=>{
      const info=page.imageinfo?.[0];if(!info?.url)return null;
      const ext=(info.url.split("?")[0].match(/\.[a-z0-9]+$/i)||[])[0]?.toLowerCase()||"";
      if(![".mp3",".ogg",".oga",".opus",".wav",".flac",".m4a",".mid",".midi"].includes(ext))return null;
      const meta=info.extmetadata||{};
      const license=stripMarkup(meta.LicenseShortName?.value||"");
      if(!/^(CC\b|CC0\b|Public domain\b|PD\b|Free Art License\b|GPL\b)/i.test(license))return null;
      return {
        name:page.title.replace(/^File:/i,""),url:info.url,
        source:`https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g,"_"))}`,
        artist:stripMarkup(meta.Artist?.value||""),
        license,licenseUrl:meta.LicenseUrl?.value||""
      };
    }).filter(Boolean);
    box.replaceChildren();
    if(!allowed.length){const empty=document.createElement("div");empty.className="empty-state";empty.textContent="No matching openly licensed audio files were found. Try a broader search term.";box.append(empty);return;}
    allowed.slice(0,15).forEach(item=>{
      const row=document.createElement("div");row.className="file-row";
      const info=document.createElement("div");info.className="file-info";
      const title=document.createElement("strong");title.textContent=item.name;
      const meta=document.createElement("small");meta.className="license-tag";
      meta.textContent=`${item.artist?`${item.artist} · `:""}${item.license}`;
      info.append(title,meta);
      const actions=document.createElement("div");actions.className="file-actions";
      actions.append(makeActionButton("DOWNLOAD",()=>downloadWebAudio(item)));
      const source=document.createElement("a");source.href=item.source;source.target="_blank";source.rel="noopener noreferrer";source.textContent="SOURCE / LICENSE";
      actions.append(source);row.append(info,actions);box.append(row);
    });
  }catch(error){box.replaceChildren();const empty=document.createElement("div");empty.className="empty-state";empty.textContent=error.message||"Could not search Wikimedia Commons.";box.append(empty);}
}
async function downloadWebAudio(item){
  $("fileStatus").textContent=`Downloading ${item.name} from Wikimedia Commons…`;
  try{
    const response=await fetch(item.url);
    if(!response.ok)throw new Error("The source did not allow a direct file request.");
    const blob=await response.blob();
    if(blob.size>1024*1024*1024)throw new Error("This file exceeds the browser's 1 GB download limit.");
    const objectUrl=URL.createObjectURL(blob),anchor=document.createElement("a");
    anchor.href=objectUrl;anchor.download=item.name;document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
    $("fileStatus").textContent=`Downloaded ${item.name}. License: ${item.license}.`;
  }catch(error){
    $("fileStatus").textContent=`Direct download was blocked by the source. Use the LICENSE link beside this result to open its file page. Check the ${item.license} terms before reuse.`;
  }
}

function sfx(kind="shot"){
  try{
    audioCtx ||= new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended")audioCtx.resume().catch(()=>{});
    const now=audioCtx.currentTime, osc=audioCtx.createOscillator(), gain=audioCtx.createGain();
    osc.connect(gain);gain.connect(audioCtx.destination);
    const presets={shot:[620,150,.09,.13],hit:[180,65,.16,.18],boom:[110,35,.32,.22],hurt:[95,55,.2,.16],jump:[240,520,.12,.08],respawn:[180,740,.38,.12],coin:[760,1280,.13,.095],token:[460,1180,.25,.12],drop:[420,260,.1,.07]};
    const p=presets[kind]||presets.shot;osc.type=["hit","coin","token"].includes(kind)?"sine":"sawtooth";
    osc.frequency.setValueAtTime(p[0],now);osc.frequency.exponentialRampToValueAtTime(p[1],now+p[2]);
    gain.gain.setValueAtTime(p[3],now);gain.gain.exponentialRampToValueAtTime(.001,now+p[2]);
    osc.start(now);osc.stop(now+p[2]+.02);
    if(kind==="token"){
      const overtone=audioCtx.createOscillator(),toneGain=audioCtx.createGain();overtone.type="triangle";overtone.frequency.setValueAtTime(880,now);
      overtone.frequency.exponentialRampToValueAtTime(1760,now+.28);toneGain.gain.setValueAtTime(.045,now);toneGain.gain.exponentialRampToValueAtTime(.001,now+.28);
      overtone.connect(toneGain);toneGain.connect(audioCtx.destination);overtone.start(now);overtone.stop(now+.3);
    }
  }catch{}
}
function burst(pos,color=0x54f6ff,count=14,power=4){
  if(!scene)return;
  for(let i=0;i<count;i++){const mesh=new THREE.Mesh(new THREE.SphereGeometry(.035+Math.random()*.045,5,5),new THREE.MeshBasicMaterial({color,transparent:true}));mesh.position.copy(pos);scene.add(mesh);
    const v=new THREE.Vector3(Math.random()-.5,Math.random()-.15,Math.random()-.5).normalize().multiplyScalar(power*(.35+Math.random()*.8));particles.push({mesh,v,life:.28+Math.random()*.4,max:.7});}
}
function spawnHitSpray(targetId){
  // The spray is rendered on the opponent's remote avatar, never on the local shooter.
  const remote=remotes.get(targetId);
  if(!remote||!scene)return;
  const torso=remote.group.position.clone().add(new THREE.Vector3(0,1.08,0));
  // Stylized arcade hit spray: brief red droplets and sparks, with no persistent decals.
  burst(torso,0xb91f4b,9,2.15);
  burst(torso,0xff526f,5,1.45);
  for(let i=0;i<7;i++){
    const mesh=new THREE.Mesh(
      new THREE.SphereGeometry(.052+Math.random()*.025,6,5),
      new THREE.MeshBasicMaterial({color:i%2?0xff526f:0xb91f4b,transparent:true,opacity:.92})
    );
    mesh.scale.set(.72,1.65,.72);
    mesh.position.copy(torso).add(new THREE.Vector3((Math.random()-.5)*.34,(Math.random()-.5)*.3,(Math.random()-.5)*.3));
    scene.add(mesh);
    const v=new THREE.Vector3((Math.random()-.5)*2.8,.5+Math.random()*2.2,(Math.random()-.5)*2.8);
    particles.push({mesh,v,life:.38+Math.random()*.22,max:.6});
  }
}
function triggerCameraShake(amount=.3){cameraShake=Math.min(2.4,cameraShake+amount);}
function spawnPickup(kind="coin",x=null,z=null){
  if(!scene)return;
  let px=Number.isFinite(x)?x:0,pz=Number.isFinite(z)?z:0;
  if(!Number.isFinite(x)||!Number.isFinite(z)||collides(px,pz,.55)||Math.hypot(px-(player?.position.x||0),pz-(player?.position.z||0))<2.2){
    let placed=false;
    for(let attempt=0;attempt<35;attempt++){
      const tx=(Math.random()-.5)*100,tz=(Math.random()-.5)*100;
      if(!collides(tx,tz,.55)&&Math.hypot(tx-(player?.position.x||0),tz-(player?.position.z||0))>3){px=tx;pz=tz;placed=true;break;}
    }
    if(!placed)return;
  }
  const group=new THREE.Group();
  if(kind==="token"){
    const gem=new THREE.Mesh(new THREE.OctahedronGeometry(.42,0),new THREE.MeshStandardMaterial({color:0xc8a4ff,emissive:0x8a42ef,emissiveIntensity:1.8,metalness:.68,roughness:.16}));
    gem.rotation.y=Math.PI/4;group.add(gem);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.58,.045,8,32),new THREE.MeshBasicMaterial({color:0xf0dcff}));ring.rotation.x=Math.PI/2;group.add(ring);
    const halo=new THREE.Mesh(new THREE.TorusGeometry(.72,.018,6,36),new THREE.MeshBasicMaterial({color:0xa77aff,transparent:true,opacity:.78}));halo.rotation.set(Math.PI/2,.28,0);group.add(halo);
    const core=new THREE.Mesh(new THREE.OctahedronGeometry(.16,0),new THREE.MeshBasicMaterial({color:0xffffff}));group.add(core);
  }else{
    const coin=new THREE.Mesh(new THREE.CylinderGeometry(.37,.37,.12,32),new THREE.MeshStandardMaterial({color:0xffc947,emissive:0xd88713,emissiveIntensity:1.25,metalness:.86,roughness:.16}));
    coin.rotation.x=Math.PI/2;group.add(coin);
    const face=new THREE.Mesh(new THREE.TorusGeometry(.23,.045,8,28),new THREE.MeshBasicMaterial({color:0xfff0ae}));face.position.z=.075;group.add(face);
    const halo=new THREE.Mesh(new THREE.TorusGeometry(.59,.018,6,36),new THREE.MeshBasicMaterial({color:0xffd56b,transparent:true,opacity:.78}));halo.rotation.x=Math.PI/2;group.add(halo);
  }
  group.position.set(px,.82,pz);scene.add(group);
  lootItems.push({group,kind,phase:Math.random()*Math.PI*2,baseY:.82});
}
function spawnInitialLoot(){
  for(let i=0;i<5;i++)spawnPickup("coin");
  spawnPickup("token");
}
function disposeLootGroup(group){
  scene?.remove(group);group.traverse(object=>{object.geometry?.dispose();if(Array.isArray(object.material))object.material.forEach(material=>material.dispose());else object.material?.dispose();});
}
function collectPickup(item){
  const position=item.group.position.clone(),now=performance.now();
  collectionStreak=now<collectionStreakUntil?collectionStreak+1:1;collectionStreakUntil=now+6200;
  const streakBonus=Math.min(20,(collectionStreak-1)*2),bonusToken=collectionStreak%5===0;
  if(item.kind==="token"){
    if(!rewardsDisabled())tokens++;if(!rewardsDisabled())coins+=streakBonus;sfx("token");burst(position,0xc49aff,28,4.1);tokenRainBurst();
    if(streakBonus)coinRainBurst();
    showRewardToast("RARE TOKEN ACQUIRED",`+1 TOKEN${streakBonus?` · +${streakBonus} BONUS COINS`:""} · STREAK x${collectionStreak}`,"token");
    feed("RARE TOKEN +1 · NICE FIND");
  }else{
    const reward=10+streakBonus;if(!rewardsDisabled())coins+=reward;sfx("coin");burst(position,0xffd36a,24,3.6);coinRainBurst();
    showRewardToast("COIN SHOWER!",`+${reward} COINS · LOOT STREAK x${collectionStreak}`,"coin");
    feed(`+${reward} COINS · LOOT COLLECTED`);
  }
  if(bonusToken){if(!rewardsDisabled())tokens++;tokenRainBurst();sfx("token");showRewardToast("5X STREAK BONUS!","BONUS TOKEN DROPPED INTO YOUR WALLET","token");feed("5 PICKUPS CHAINED · BONUS TOKEN +1");}
  awardXP(item.kind==="token"?30:10,item.kind==="token"?"RARE TOKEN":"COIN PICKUP");
  
  updateComboHUD(now);saveWallet();updateWalletUI();
}
const SHOP_CATALOG={
  grenade:{name:"PULSE GRENADE",currency:"coins",cost:45,description:"Explodes after a short fuse · damages nearby rivals and bots"},
  medkit:{name:"MED KIT",currency:"coins",cost:35,description:"Restore 45 shield when used"},
  shield:{name:"SHIELD CELL",currency:"coins",cost:30,description:"Restore 35 shield when used"},
  overclock:{name:"OVERCLOCK",currency:"coins",cost:50,description:"40% movement speed for 30 seconds"},
  magnet:{name:"LOOT MAGNET",currency:"tokens",cost:1,description:"Extended pickup range for 35 seconds"},
  pulse:{name:"HEAVY PULSE",currency:"tokens",cost:2,description:"Double weapon damage for 25 seconds"}
};
function getActiveWeapon(){
  if(!WEAPON_CATALOG[equippedWeaponId]||!unlockedWeapons.includes(equippedWeaponId))equippedWeaponId="pulse";
  return WEAPON_CATALOG[equippedWeaponId];
}
function updateWeaponPresentation(){
  const weapon=getActiveWeapon(),gun=player?.userData?.gun;
  const seasonWeaponMatch=(careerProfile.weaponSkin||"").match(/^s(\d{2})_/);const shopSkin=SHOP_WEAPON_SKINS?.find(item=>item.id===careerProfile.weaponSkin);const passTint=shopSkin?.color||({pulse_blue:0x43d9ff,hazard:0xff9b35,arctic:0x9cecff,goldline:0xffd15c})[careerProfile.weaponSkin]||(seasonWeaponMatch?SEASON_PALETTES[(Number(seasonWeaponMatch[1])-1)%SEASON_PALETTES.length]:weapon.color);
  if($("ammo"))$("ammo").textContent=weapon.name;
  if(gun?.userData?.weaponMat){gun.userData.weaponMat.color.setHex(passTint);gun.userData.weaponMat.emissive.setHex(passTint);}
  if(gun?.userData?.muzzle)gun.userData.muzzle.color.setHex(passTint);
  if(gun?.userData?.barrel){const scale=weapon.size/.085;gun.userData.barrel.scale.setScalar(.9+Math.min(.8,scale)*.12);}
}
function hasShopSeasonPass(){return careerProfile.shopSeasonPass===true&&Number(careerProfile.shopPassSeason||0)===activeSeasonNumber();}
function renderWeaponShop(){
  const host=$("shopWeapons");if(!host)return;host.replaceChildren();
  Object.entries(WEAPON_CATALOG).forEach(([id,weapon])=>{
    const owned=unlockedWeapons.includes(id),equipped=equippedWeaponId===id;
    const card=document.createElement("button");card.type="button";card.className=`shop-item weapon-shop-item${equipped?" equipped":""}`;card.dataset.weapon=id;card.setAttribute("aria-pressed",String(equipped));
    const title=document.createElement("strong"),detail=document.createElement("small"),action=document.createElement("b");
    title.textContent=`${weapon.name} · ${weapon.className}`;detail.textContent=weapon.description;
    action.textContent=equipped?"EQUIPPED":owned?"EQUIP":hasShopSeasonPass()?"UNLOCK FREE · SEASON PASS":`UNLOCK · ${weapon.cost} ${weapon.currency.toUpperCase()}`;
    card.append(title,detail,action);card.disabled=equipped;host.append(card);
  });
}
const ITEM_PATH_STEPS=[
 {name:"STARTER CACHE",detail:"A free welcome drop",price:"FREE",reward:"100 COINS",kind:"free",coins:100},
 {name:"NEON BOOST",detail:"Premium path unlock",price:"$1.99",reward:"500 COINS + 25 TOKENS",kind:"paid",coins:500,tokens:25},
 {name:"CREDIT DROP",detail:"A little more arena currency",price:"FREE",reward:"150 COINS",kind:"free",coins:150},
 {name:"TOKEN SPARK",detail:"Premium currency reward",price:"FREE",reward:"1 TOKEN",kind:"free",tokens:1},
 {name:"COIN CRATE",detail:"Keep your loadout growing",price:"FREE",reward:"250 COINS",kind:"free",coins:250},
 {name:"FINAL CACHE",detail:"The last gift before the path loops",price:"FREE",reward:"300 COINS + 1 TOKEN",kind:"free",coins:300,tokens:1}
];
function itemPathTestAdmin(){return typeof SHOP_TEST_ADMIN==="function"&&SHOP_TEST_ADMIN();}
function itemPathState(){const raw=careerProfile.itemPath&&typeof careerProfile.itemPath==="object"?careerProfile.itemPath:{};return {step:Math.max(0,Math.min(5,Math.floor(Number(raw.step)||0))),cycle:Math.max(1,Math.floor(Number(raw.cycle)||1))};}
function renderItemPath(){const host=$("shopItemPath");if(!host)return;host.replaceChildren();const state=itemPathState(),item=ITEM_PATH_STEPS[state.step];ITEM_PATH_STEPS.forEach((entry,index)=>{const card=document.createElement("article");card.className=`item-path-card${index===state.step?" current":""}${index<state.step?" done":""}`;const step=document.createElement("span");step.className="path-step";step.textContent=`CYCLE ${state.cycle} · STEP ${index+1}`;const name=document.createElement("strong");name.textContent=entry.name;const detail=document.createElement("small");detail.textContent=`${entry.detail} · ${entry.reward}`;const action=document.createElement("button");action.type="button";action.dataset.itemPathStep=String(index);if(index<state.step){action.textContent="CLAIMED ✓";action.disabled=true;}else if(index>state.step){action.textContent="LOCKED";action.disabled=true;}else if(entry.kind==="paid"){action.textContent=itemPathTestAdmin()?"TEST UNLOCK · $1.99":"$1.99 · CHECKOUT COMING SOON";action.disabled=!itemPathTestAdmin();}else action.textContent="CLAIM FREE";card.append(step,name,detail,action);host.append(card);});const status=$("itemPathStatus");if(status)status.textContent=`CYCLE ${state.cycle} · STEP ${state.step+1} OF ${ITEM_PATH_STEPS.length}${item.kind==="paid"&&!itemPathTestAdmin()?" · REAL-MONEY CHECKOUT IS NOT CONNECTED, SO THIS STEP CANNOT BE PURCHASED YET.":" · Progress saves with your player profile."}`;}
function claimItemPathStep(index){const state=itemPathState(),entry=ITEM_PATH_STEPS[state.step];if(index!==state.step||!entry)return;if(entry.kind==="paid"&&!itemPathTestAdmin()){const status=$("itemPathStatus");if(status)status.textContent="REAL-MONEY CHECKOUT IS NOT CONNECTED. No charge was made and this reward was not unlocked.";return;}if(entry.coins)coins+=entry.coins;if(entry.tokens)tokens+=entry.tokens;state.step++;if(state.step>=ITEM_PATH_STEPS.length){state.step=0;state.cycle++;}careerProfile.itemPath=state;saveWallet();saveProfile();updateWalletUI();renderItemPath();showRewardToast("ITEM PATH REWARD",`${entry.reward} CLAIMED` ,"xp");}
function updateShopUI(){
  updateWalletUI();renderItemPath();renderWeaponShop();renderShopAdvantageUpgrades();renderCrosshairShop();renderWeaponSkinShop();
  const noAds=careerProfile.shopNoAds===true,pass=hasShopSeasonPass();
  $("shopOverlay")?.classList.toggle("shop-no-promos",noAds);
  const noAdsState=$("noAdsPackageState"),passState=$("seasonPassPackageState"),perks=$("shopPerksStatus");
  if(noAdsState)noAdsState.textContent=noAds?"OWNED · SHOP PROMOTIONS HIDDEN":"NOT OWNED";
  if(passState)passState.textContent=pass?"ACTIVE · ALL SHOP GEAR FREE":"NOT OWNED";
  if(perks)perks.textContent=[noAds?"NO SHOP PROMOTIONS":"",pass?"SEASON PASS ACTIVE · GEAR AND UPGRADES FREE":""].filter(Boolean).join("  ·  ");
  document.querySelectorAll("#shopItems [data-item] b").forEach(node=>{node.textContent=pass?"FREE WITH PASS":"BUY";});
  document.querySelectorAll("[data-shop-entitlement]").forEach(button=>{const owned=button.dataset.shopEntitlement==="no_ads"?noAds:pass;button.textContent=owned?"OWNED":SHOP_TEST_ADMIN()?"TEST BUY":"XSOLLA COMING SOON";button.disabled=owned||!SHOP_TEST_ADMIN();});
}
function openShop(){
  if(running&&!paused)pauseGame("shop");
  document.exitPointerLock?.();
  // The shop is also available from the main menu, before a match starts.
  const overlay=$("shopOverlay");
  if(overlay&&overlay.parentElement!==document.body)document.body.append(overlay);
  overlay?.classList.remove("hidden");
  updateShopUI();
  $("shopNote").textContent=running?"Weapons and consumable stock persist in this browser. Buy field items, then use them from inventory.":"SHOP TEST PREVIEW · Purchases use your test wallet. No real payments are processed.";
}
function closeShop(){
  const wasOpen=!$("shopOverlay").classList.contains("hidden");$("shopOverlay").classList.add("hidden");
  if(wasOpen&&running&&paused&&pauseSource==="shop"&&!document.hidden)resumeGame();
}
function renderInventory(){
  const weaponsHost=$("inventoryWeapons"),wallet=$("inventoryWallet"),status=$("inventoryStatus"),itemsHost=$("inventoryItems"),hotbar=$("inventoryHotbar");
  if(!weaponsHost)return;
  wallet.textContent=`${coins} COINS  ·  ${tokens} TOKENS  ·  LEVEL ${Math.floor(xp/100)+1}`;
  const weaponIcons={pulse:"⚡",burst:"▤",scatter:"✹",rail:"➤",plasma:"✺"};weaponsHost.replaceChildren();
  Object.entries(WEAPON_CATALOG).forEach(([id,weapon])=>{if(!unlockedWeapons.includes(id))return;const equipped=equippedWeaponId===id,cell=document.createElement("button");cell.type="button";cell.className=`inventory-slot${equipped?" equipped":""}`;cell.dataset.inventoryWeapon=id;cell.title=`${weapon.name} · ${weapon.description}`;const icon=document.createElement("span"),name=document.createElement("small"),tag=document.createElement("b");icon.className="slot-icon";icon.textContent=weaponIcons[id]||"✦";name.textContent=weapon.name;tag.textContent=equipped?"IN HAND":"EQUIP";cell.append(icon,name,tag);cell.disabled=equipped;weaponsHost.append(cell);});
  const itemIcons={grenade:"✹",medkit:"✚",shield:"⬡",overclock:"➤",magnet:"◉",pulse:"ϟ"};
  if(itemsHost){itemsHost.replaceChildren();Object.keys(SHOP_CATALOG).filter(id=>(consumables[id]||0)>0).forEach(id=>{const item=SHOP_CATALOG[id],count=consumables[id]||0,cell=document.createElement("button");cell.type="button";cell.draggable=true;cell.className="inventory-slot item-slot";cell.dataset.useItem=id;cell.dataset.dragItem=id;cell.title=`${item.name} · Drag to a hotbar cell to assign · ${item.description}`;const icon=document.createElement("span"),name=document.createElement("small"),qty=document.createElement("b");icon.className="slot-icon";icon.textContent=itemIcons[id]||"✦";name.textContent=item.name;qty.className="slot-qty";qty.textContent=`×${count}`;cell.append(icon,name,qty);itemsHost.append(cell);});while(itemsHost.children.length<27){const emptySlot=document.createElement("div");emptySlot.className="inventory-empty-slot";emptySlot.setAttribute("aria-hidden","true");itemsHost.append(emptySlot);}}
  if(hotbar){hotbar.replaceChildren();quickSlots.forEach((id,index)=>{const cell=document.createElement("button");cell.type="button";cell.className="inventory-slot quick-slot";cell.dataset.quickSlot=String(index);cell.dataset.dropSlot=String(index);cell.title=id?`${SHOP_CATALOG[id]?.name||id} · Click to use · Drag to rearrange`:`QUICK SLOT ${index+1} · Drop an item here`;if(id){const icon=document.createElement("span"),name=document.createElement("small"),qty=document.createElement("b");icon.className="slot-icon";icon.textContent=itemIcons[id]||"✦";name.textContent=SHOP_CATALOG[id]?.name||id;qty.className="slot-qty";qty.textContent=`×${consumables[id]||0}`;cell.append(icon,name,qty);cell.draggable=true;cell.dataset.dragSlot=String(index);cell.classList.toggle("empty-stock",!(consumables[id]>0));}else{cell.innerHTML=`<span class="slot-icon">＋</span><small>SLOT ${index+1}</small><b>EMPTY</b>`;}hotbar.append(cell);});}
  for(const id of ["grenade","medkit","shield"]){const label=$("quick"+id[0].toUpperCase()+id.slice(1)+"Count");if(label)label.textContent=String(consumables[id]||0);const button=document.querySelector(`[data-quick-item="${id}"]`);if(button)button.disabled=(consumables[id]||0)<=0;}
  updateQuickUseDock();
  const now=performance.now(),active=[];if(health<100)active.push(`HEALTH ${health}/100`);if(shield<getMaxShield())active.push(`SHIELD ${Math.ceil(shield)}/${getMaxShield()}`);if(speedBoostUntil>now)active.push(`OVERCLOCK ${Math.ceil((speedBoostUntil-now)/1000)}s`);if(magnetBoostUntil>now)active.push(`LOOT MAGNET ${Math.ceil((magnetBoostUntil-now)/1000)}s`);if(damageBoostUntil>now)active.push(`HEAVY PULSE ${Math.ceil((damageBoostUntil-now)/1000)}s`);status.textContent=active.length?active.join("  ·  "):"NO ACTIVE FIELD BOOSTS";
}
function updateQuickUseDock(){
  const names={grenade:"GRENADE",medkit:"MED KIT",shield:"SHIELD",overclock:"OVERCLOCK",magnet:"MAGNET",pulse:"HEAVY PULSE"};
  document.querySelectorAll("[data-quick-slot]").forEach(button=>{const index=Number(button.dataset.quickSlot),id=quickSlots[index],count=id?(consumables[id]||0):0;const label=button.querySelector("[data-quick-name]"),qty=button.querySelector("[data-quick-count]");if(label)label.textContent=id?(names[id]||id.toUpperCase()):"EMPTY SLOT";if(qty)qty.textContent=String(count);button.disabled=!id||count<=0;});
}
function assignQuickSlot(index,id){if(index<0||index>=quickSlots.length||!SHOP_CATALOG[id])return;quickSlots[index]=id;saveWallet();renderInventory();feed(`${SHOP_CATALOG[id].name} ASSIGNED TO QUICK SLOT ${index+1}`);}
function swapQuickSlots(a,b){if(a===b||a<0||b<0||a>=5||b>=5)return;[quickSlots[a],quickSlots[b]]=[quickSlots[b],quickSlots[a]];saveWallet();renderInventory();}

function openInventory(){
  if(!running||paused||!$("shopOverlay").classList.contains("hidden"))return;
  pauseGame("inventory");document.exitPointerLock?.();$("pauseOverlay").classList.add("hidden");
  $("inventoryOverlay").classList.remove("hidden");renderInventory();
}
function closeInventory(){
  const wasOpen=!$("inventoryOverlay").classList.contains("hidden");$("inventoryOverlay").classList.add("hidden");
  if(wasOpen&&running&&paused&&pauseSource==="inventory")resumeGame();
}
function equipWeapon(key){
  if(!WEAPON_CATALOG[key]||!unlockedWeapons.includes(key))return;
  equippedWeaponId=key;saveWallet();updateWeaponPresentation();renderWeaponShop();
  $("shopNote").textContent=`${WEAPON_CATALOG[key].name} equipped.`;feed(`${WEAPON_CATALOG[key].name} EQUIPPED`);sfx("token");
}
function buyWeapon(key){
  const weapon=WEAPON_CATALOG[key];if(!weapon)return;
  if(unlockedWeapons.includes(key)){equipWeapon(key);return;}
  const pass=hasShopSeasonPass(),wallet=weapon.currency==="coins"?coins:tokens;
  if(!pass&&wallet<weapon.cost){$("shopNote").textContent=`Not enough ${weapon.currency}. Collect more ${weapon.currency} in the arena.`;return;}
  if(!pass){if(weapon.currency==="coins")coins-=weapon.cost;else tokens-=weapon.cost;}
  unlockedWeapons.push(key);equippedWeaponId=key;saveWallet();updateShopUI();updateWeaponPresentation();
  $("shopNote").textContent=pass?`${weapon.name} unlocked free with your Season Pass and equipped.`:`${weapon.name} unlocked and equipped. It is yours permanently in this browser.`;
  feed(`${weapon.name} UNLOCKED`);showRewardToast("NEW WEAPON UNLOCKED",weapon.name,"xp");sfx("token");
}
function buyShopItem(key){
  const item=SHOP_CATALOG[key];if(!item)return;
  const pass=hasShopSeasonPass(),wallet=item.currency==="coins"?coins:tokens;
  if(!pass&&wallet<item.cost){$("shopNote").textContent=`Not enough ${item.currency}. Collect more ${item.currency} in the arena.`;return;}
  if((consumables[key]||0)>=99){$("shopNote").textContent="Inventory stack is full (99).";return;}
  if(!pass){if(item.currency==="coins")coins-=item.cost;else tokens-=item.cost;}
  consumables[key]=(consumables[key]||0)+1;saveWallet();updateShopUI();renderInventory();
  $("shopNote").textContent=pass?`${item.name} added free with your Season Pass · ${consumables[key]} owned.`:`${item.name} added to inventory · ${consumables[key]} owned. Open inventory with E to use it.`;
  feed(`${item.name} STORED · ×${consumables[key]}`);sfx("token");
}
function useInventoryItem(key){
  if(!SHOP_CATALOG[key]||!(consumables[key]>0)||!running||(paused&&pauseSource!=="inventory"))return;
  if((key==="shield"||key==="medkit")&&health>=100){feed("SHIELDS ALREADY FULL");return;}
  consumables[key]--;const now=performance.now();
  if(key==="grenade"){throwPulseGrenade();}
  if(key==="medkit"){health=Math.min(100,health+45);updateHealth();burst(player.position.clone().add(new THREE.Vector3(0,1,0)),0x62ffb6,22,3.1);sfx("token");feed("MED KIT USED · +45 HEALTH");}
  if(key==="shield"){shield=Math.min(getMaxShield(),shield+35);updateHealth();burst(player.position.clone().add(new THREE.Vector3(0,1,0)),0x54f6ff,18,2.8);sfx("token");feed("SHIELD CELL USED · +35 SHIELD");}
  if(key==="overclock"){speedBoostUntil=Math.max(speedBoostUntil,now+30000);sfx("jump");feed("OVERCLOCK ACTIVE · 30 SECONDS");}
  if(key==="magnet"){magnetBoostUntil=Math.max(magnetBoostUntil,now+35000);sfx("coin");feed("LOOT MAGNET ACTIVE · 35 SECONDS");}
  if(key==="pulse"){damageBoostUntil=Math.max(damageBoostUntil,now+25000);sfx("token");feed("HEAVY PULSE ACTIVE · 25 SECONDS");}
  saveWallet();updateShopUI();renderInventory();
}
function throwPulseGrenade(){
  if(!scene||!player||!camera)return;
  const direction=new THREE.Vector3();camera.getWorldDirection(direction);
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(.22,12,10),new THREE.MeshStandardMaterial({color:0x75ffb7,emissive:0x19b96d,emissiveIntensity:1.8,metalness:.5,roughness:.25}));
  const origin=camera.getWorldPosition(new THREE.Vector3());mesh.position.copy(origin).addScaledVector(direction,.8);scene.add(mesh);
  tacticalProjectiles.push({mesh,velocity:direction.multiplyScalar(13).add(new THREE.Vector3(0,4.5,0)),life:.82});sfx("shot");feed("PULSE GRENADE OUT!");
}
function explodePulseGrenade(position){
  if(!scene)return;burst(position,0x62ffb6,48,8);burst(position,0xc8fff0,24,5);triggerCameraShake(.42);sfx("boom");
  if(mode==="bots"){
    for(const bot of bots){if(!bot.alive||bot.friendly)continue;const center=bot.group.position.clone().add(new THREE.Vector3(0,1,0));const d=center.distanceTo(position);if(d<=6){bot.hp-=Math.max(1,Math.round(4*(1-d/8)));burst(center,0xffb347,12,3);if(bot.hp<=0){bot.alive=false;bot.respawnAt=performance.now()+BOT_RESPAWN*1000;clearBotSpawn(bot);scene.remove(bot.group);score++;recordCareer("kills");$("score").textContent=String(score).padStart(2,"0");updateMatchRank();addKillFeed($("callsign")?.value||"YOU",b.name||"BOT");awardXP(50,"GRENADE ELIMINATION");feed("PULSE GRENADE · BOT DISABLED");}}}
  }else if((mode==="lan"||mode==="world")&&socket?.readyState===1){sendSocket({type:"grenade",position:{x:position.x,y:position.y,z:position.z},radius:6,damage:22});}
}

async function requestFullscreen(){
  if(document.fullscreenElement)return true;
  const target=document.documentElement;
  if(!target.requestFullscreen)return false;
  try{await target.requestFullscreen({navigationUI:"hide"});return true;}
  catch{return false;}
}
function updateFullscreenButtons(){
  const active=Boolean(document.fullscreenElement);
  [$("fullscreenBtn"),$("gameFullscreenBtn")].forEach(button=>{if(button)button.textContent=active?"EXIT FULLSCREEN":"ENTER FULLSCREEN";});
  if($("displayStatus"))$("displayStatus").textContent=active?"Fullscreen is on. Click the button again to exit.":"Fullscreen is optional. Click the button whenever you want it.";
}
async function enterRequiredFullscreen(){
  const ok=await requestFullscreen();
  if(!ok&&$("displayStatus"))$("displayStatus").textContent="Fullscreen isn't available here. You can keep playing in the normal window.";
  updateFullscreenButtons();
  return ok;
}


const DEVICE_FORM_FACTOR_KEY="neonArenaDeviceFormFactorV1";
function detectMobileOperatingSystem(){
  const ua=navigator.userAgent||"";
  const platform=navigator.userAgentData?.platform||navigator.platform||"";
  const isAndroid=/Android/i.test(ua);
  const isIOS=/iPhone|iPad|iPod/i.test(ua)||(/MacIntel/i.test(platform)&&navigator.maxTouchPoints>1);
  return isAndroid?"android":isIOS?"ios":null;
}
function applyDeviceFormFactor(choice){
  document.body.classList.toggle("phone-view",choice==="phone");
  document.body.classList.toggle("tablet-view",choice==="tablet");
}
function detectMobileFormFactor(){
  const os=detectMobileOperatingSystem();
  const ua=navigator.userAgent||"";
  const coarse=window.matchMedia?.("(pointer: coarse)").matches||navigator.maxTouchPoints>0;
  if(!os||!coarse&&!/Android|iPhone|iPad|iPod/i.test(ua))return null;
  const width=Math.min(window.innerWidth||screen.width||768,window.innerHeight||screen.height||1024);
  const tablet=/iPad/i.test(ua)||(/MacIntel/i.test(navigator.platform||"")&&navigator.maxTouchPoints>1)||width>=700;
  return {os,formFactor:tablet?"tablet":"phone"};
}
function initDeviceFormFactor(){
  const device=detectMobileFormFactor();
  if(!device)return;
  // Phone/tablet layout and touch controls are automatic on detected mobile devices.
  applyDeviceFormFactor(device.formFactor);
  setMobileMode(true);
  const prompt=$("deviceFormFactorPrompt");if(prompt)prompt.classList.add("hidden");
  // Fullscreen must be initiated by a user gesture in most browsers. Android browsers
  // support the standard Fullscreen API; iOS Safari does not expose it for ordinary pages.
  if(device.os==="android"){
    let attempted=false;
    const enterOnGesture=()=>{
      if(attempted)return;attempted=true;
      const target=document.documentElement;
      if(!document.fullscreenElement&&target.requestFullscreen){
        try{const result=target.requestFullscreen({navigationUI:"hide"});if(result&&typeof result.catch==="function")result.catch(()=>{});}catch{}
      }
      updateFullscreenButtons();
    };
    document.addEventListener("pointerdown",enterOnGesture,{capture:true,once:true});
    document.addEventListener("keydown",enterOnGesture,{capture:true,once:true});
  }else if(device.os==="ios"){
    document.body.classList.add("ios-browser-immersive");
    if($("displayStatus"))$("displayStatus").textContent="Mobile controls are on. For the most immersive iPhone/iPad experience, use Safari Share → Add to Home Screen. iOS Safari does not allow automatic fullscreen for regular webpages.";
  }
}

function setMobileMode(enabled){
  if(!enabled){keys.ShiftLeft=false;gripHeld=false;$("touchGrip")?.classList.remove("is-held");$("touchSlide")?.classList.remove("is-held");}
  mobileModeEnabled=Boolean(enabled);document.body.classList.toggle("mobile-mode",mobileModeEnabled);
  if(mobileModeEnabled&&document.pointerLockElement)document.exitPointerLock();
  const labels=mobileModeEnabled?"EXIT MOBILE MODE":"MOBILE MODE";
  [$("mobileModeBtn"),$("gameMobileModeBtn")].forEach(button=>{if(button)button.textContent=labels;});
  const controls=$("mobileControls");if(controls)controls.classList.toggle("hidden",!mobileModeEnabled||!running);
  if($("displayStatus"))$("displayStatus").textContent=mobileModeEnabled?"Mobile touch controls enabled.":"Mobile touch controls are off.";
}
function initMobileControls(){
  const pad=$("movePad"),knob=$("moveKnob"),look=$("lookPad");
  const releaseStick=()=>{mobileStickPointer=null;keys.KeyW=keys.KeyA=keys.KeyS=keys.KeyD=false;if(knob)knob.style.transform="translate(0,0)";};
  pad?.addEventListener("pointerdown",event=>{mobileStickPointer=event.pointerId;pad.setPointerCapture?.(event.pointerId);updateStick(event);});
  pad?.addEventListener("pointermove",event=>{if(event.pointerId===mobileStickPointer)updateStick(event);});
  pad?.addEventListener("pointerup",releaseStick);pad?.addEventListener("pointercancel",releaseStick);
  function updateStick(event){
    if(!pad)return;const rect=pad.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,dx=event.clientX-cx,dy=event.clientY-cy,max=rect.width*.31,len=Math.hypot(dx,dy),scale=len>max?max/(len||1):1,nx=dx*scale,ny=dy*scale;
    if(knob)knob.style.transform=`translate(${nx}px,${ny}px)`;
    keys.KeyA=nx< -max*.24;keys.KeyD=nx>max*.24;keys.KeyW=ny< -max*.24;keys.KeyS=ny>max*.24;
  }
  look?.addEventListener("pointerdown",event=>{if(!mobileModeEnabled)return;mobileLookPointer={id:event.pointerId,x:event.clientX,y:event.clientY};look.setPointerCapture?.(event.pointerId);});
  look?.addEventListener("pointermove",event=>{if(!mobileLookPointer||event.pointerId!==mobileLookPointer.id||!running)return;const dx=event.clientX-mobileLookPointer.x,dy=event.clientY-mobileLookPointer.y;mobileLookPointer.x=event.clientX;mobileLookPointer.y=event.clientY;yaw-=dx*.0062;pitch=THREE.MathUtils.clamp(pitch-dy*.0058,-1.3,1.3);});
  const clearLook=event=>{if(mobileLookPointer?.id===event.pointerId)mobileLookPointer=null;};look?.addEventListener("pointerup",clearLook);look?.addEventListener("pointercancel",clearLook);
  $("touchFire")?.addEventListener("pointerdown",event=>{event.preventDefault();if(running)fire();});
  const jumpButton=$("touchJump");
  const releaseJump=()=>{keys.Space=false;if(player?.userData)player.userData.wallJumpReady=true;jumpButton?.classList.remove("is-held");};
  jumpButton?.addEventListener("pointerdown",event=>{
    event.preventDefault();event.stopPropagation();
    if(!running||paused||!player)return;
    jumpButton.setPointerCapture?.(event.pointerId);
    if(!keys.Space)jumpPressSerial++;
    touchJumpBufferedUntil=performance.now()+180;
    keys.Space=true;jumpButton.classList.add("is-held");
  });
  ["pointerup","pointercancel","lostpointercapture"].forEach(type=>jumpButton?.addEventListener(type,releaseJump));
  jumpButton?.addEventListener("contextmenu",event=>event.preventDefault());
  const gripButton=$("touchGrip");
  const releaseGrip=()=>{gripHeld=false;gripButton?.classList.remove("is-held");};
  gripButton?.addEventListener("pointerdown",event=>{event.preventDefault();event.stopPropagation();if(!running||paused)return;gripButton.setPointerCapture?.(event.pointerId);gripHeld=true;gripButton.classList.add("is-held");});
  ["pointerup","pointercancel","lostpointercapture"].forEach(type=>gripButton?.addEventListener(type,releaseGrip));
  const slideButton=$("touchSlide");
  const releaseSlide=()=>{keys.ShiftLeft=false;slideButton?.classList.remove("is-held");};
  slideButton?.addEventListener("pointerdown",event=>{event.preventDefault();if(!running||paused)return;slideButton.setPointerCapture?.(event.pointerId);keys.ShiftLeft=true;slideButton.classList.add("is-held");});
  ["pointerup","pointercancel","lostpointercapture"].forEach(type=>slideButton?.addEventListener(type,releaseSlide));
}
let shopAdElapsedMs=0,shopAdShowing=false,shopAdSchedulerStarted=false;
function hideShopAd(resume=true){
  const overlay=$("shopAdOverlay");if(!overlay)return;
  overlay.classList.add("hidden");shopAdShowing=false;shopAdElapsedMs=0;
  if(resume&&running&&paused&&pauseSource==="shop-ad")resumeGame();
}
function showShopAd(){
  if(!running||mode!=="bots"||paused||careerProfile.shopNoAds===true||shopAdShowing)return;
  const overlay=$("shopAdOverlay");if(!overlay)return;
  pauseGame("shop-ad");shopAdShowing=true;overlay.classList.remove("hidden");
}
function initShopAdScheduler(){
  if(shopAdSchedulerStarted)return;shopAdSchedulerStarted=true;
  window.setInterval(()=>{
    if(!running||mode!=="bots"||paused||careerProfile.shopNoAds===true){if(careerProfile.shopNoAds===true)shopAdElapsedMs=0;return;}
    shopAdElapsedMs+=1000;
    if(shopAdElapsedMs>=300000)showShopAd();
  },1000);
  $("shopAdCloseBtn")?.addEventListener("click",()=>hideShopAd(true));
  $("shopAdVisitBtn")?.addEventListener("click",()=>{
    hideShopAd(false);if(running&&paused&&pauseSource==="shop-ad")pauseSource="shop";openShop();
  });
}
async function runShopAdminTest(payload, statusNode, button){
  if(!SHOP_TEST_ADMIN()||!statusNode||!button)return;
  button.disabled=true;statusNode.textContent="Updating your test wallet…";
  try{
    const result=await runNeonShopTestAction(payload);
    coins=Math.max(0,Math.floor(Number(result.coins)||0));tokens=Math.max(0,Math.floor(Number(result.tokens)||0));
    if(typeof result.shopNoAds==="boolean")careerProfile.shopNoAds=result.shopNoAds;
    if(typeof result.shopSeasonPass==="boolean")careerProfile.shopSeasonPass=result.shopSeasonPass;
    if(result.shopPassSeason!==undefined)careerProfile.shopPassSeason=Math.max(0,Math.floor(Number(result.shopPassSeason)||0));
    saveWallet();saveProfile();updateShopUI();renderInventory();
    statusNode.textContent=`TEST STORE UPDATED · ${coins.toLocaleString()} COINS · ${tokens.toLocaleString()} TOKENS${careerProfile.shopNoAds?" · NO ADS":""}${hasShopSeasonPass()?" · SEASON PASS ACTIVE":""}`;
  }catch(error){statusNode.textContent=error.message||"Could not update test wallet.";}
  finally{button.disabled=false;}
}
let shopAdminTestHandlersBound=false;
function initShopAdminTestTools(){
  const packButtons=[...document.querySelectorAll("[data-shop-pack-coins], [data-shop-pack-tokens]")];
  packButtons.forEach(button=>{button.disabled=!SHOP_TEST_ADMIN();button.textContent=SHOP_TEST_ADMIN()?"TEST BUY":"XSOLLA COMING SOON";});
  document.querySelectorAll("[data-shop-entitlement]").forEach(button=>{button.disabled=!SHOP_TEST_ADMIN();button.textContent=SHOP_TEST_ADMIN()?"TEST BUY":"XSOLLA COMING SOON";});
  const panel=$("shopTestAdminPanel");
  if(panel)panel.classList.toggle("hidden",!SHOP_TEST_ADMIN());
  if(shopAdminTestHandlersBound)return;
  shopAdminTestHandlersBound=true;
  document.querySelectorAll(".shop-pack-grid").forEach(packGrid=>{
    packGrid.addEventListener("click",event=>{
      const button=event.target.closest("[data-shop-pack-coins], [data-shop-pack-tokens]");if(!button||button.disabled||!SHOP_TEST_ADMIN())return;
      const isTokenPack=button.hasAttribute("data-shop-pack-tokens");
      const status=$(isTokenPack?"tokenPackStatus":"shopPackStatus");
      runShopAdminTest({action:"grant",coins:isTokenPack?0:Number(button.dataset.shopPackCoins||0),tokens:isTokenPack?Number(button.dataset.shopPackTokens||0):0},status,button);
    });
  });
  document.querySelector(".shop-special-grid")?.addEventListener("click",event=>{
    const button=event.target.closest("[data-shop-entitlement]");if(!button||button.disabled||!SHOP_TEST_ADMIN())return;
    const action=button.dataset.shopEntitlement==="no_ads"?"grant_no_ads":"grant_season_pass";
    runShopAdminTest({action,season:activeSeasonNumber()},$("specialPackageStatus"),button);
  });
  if(!panel)return;
  panel.addEventListener("click",event=>{
    const button=event.target.closest("[data-shop-test-action]");if(!button||button.disabled||!SHOP_TEST_ADMIN())return;
    const action=button.dataset.shopTestAction;
    const status=$("shopTestStatus");
    if(action==="reset"){
      if(!window.confirm("Reset your NEONARENA test wallet to zero coins and tokens?"))return;
      runShopAdminTest({action:"reset"},status,button);return;
    }
    if(action==="reset_shop_items"){
      if(!window.confirm("Remove the test No Shop Ads and Season Pass entitlements?"))return;
      runShopAdminTest({action:"reset_shop_items"},status,button);return;
    }
    runShopAdminTest({action:"grant",coins:Number(button.dataset.coins||0),tokens:Number(button.dataset.tokens||0)},status,button);
  });
}

// Original, self-contained rhythm minigame. No copyrighted tracks or character assets.
const rhythmRushState={active:false,sequence:[],index:0,score:0,combo:0,bestCombo:0,hits:0,judged:0,startAt:0,beatMs:620,timer:null,audio:null,started:false};
const RHYTHM_CUES=[{key:"d",word:"KICK",freq:92,type:"sine"},{key:"f",word:"SNAP",freq:440,type:"triangle"},{key:"j",word:"CLAP",freq:660,type:"square"},{key:"k",word:"HEY!",freq:523,type:"sawtooth"}];
function rhythmAudioTone(freq,duration=.11,type="sine",volume=.07){const a=rhythmRushState.audio;if(!a)return;try{const o=a.createOscillator(),g=a.createGain();o.type=type;o.frequency.setValueAtTime(freq,a.currentTime);g.gain.setValueAtTime(volume,a.currentTime);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+duration);o.connect(g);g.connect(a.destination);o.start();o.stop(a.currentTime+duration);}catch{}}
function rhythmSetStatus(message){const el=$("rhythmStatus");if(el)el.textContent=message;}
function rhythmRender(){const st=rhythmRushState,call=$("rhythmCallout"),hint=$("rhythmKeyHint");$("rhythmScore").textContent=String(st.score).padStart(6,"0");$("rhythmCombo").textContent=`${st.combo}×`;$("rhythmAccuracy").textContent=st.judged?`${Math.round(st.hits/st.judged*100)}%`:"100%";$("rhythmProgressFill").style.width=`${st.sequence.length?st.judged/st.sequence.length*100:0}%`;const cue=st.sequence[st.index];if(cue){call.textContent=cue.word;hint.textContent=`PRESS ${cue.key.toUpperCase()} ON THE BEAT`;}else if(st.started){call.textContent="ROUND CLEAR!";hint.textContent="NICE RHYTHM";}else{call.textContent="READY?";hint.textContent="PRESS START TO DROP IN";}}
function rhythmJudge(key){const st=rhythmRushState;if(!st.active)return;const cue=st.sequence[st.index];if(!cue||cue.done)return;const delta=Math.abs(performance.now()-(st.startAt+st.index*st.beatMs));if(key!==cue.key){rhythmShowJudgement("WRONG PAD",false);st.combo=0;rhythmRender();return;}if(delta>260){rhythmShowJudgement("TOO EARLY / LATE",false);return;}cue.done=true;st.judged++;st.hits++;st.combo++;st.bestCombo=Math.max(st.bestCombo,st.combo);const perfect=delta<=105;st.score+=perfect?300:150;rhythmShowJudgement(perfect?"PERFECT!":"GOOD!",true,perfect);rhythmAudioTone(cue.freq,.12,cue.type,perfect?.11:.075);st.index++;rhythmRender();if(st.index>=st.sequence.length)rhythmFinish();}
function rhythmShowJudgement(text,hit,perfect=false){const el=$("rhythmJudgement"),stage=document.querySelector(".rhythm-stage");if(el)el.textContent=text;if(stage){stage.classList.remove("hit-perfect","hit-good","hit-miss");stage.classList.add(hit?(perfect?"hit-perfect":"hit-good"):"hit-miss");setTimeout(()=>stage.classList.remove("hit-perfect","hit-good","hit-miss"),180);}}
function rhythmFinish(){const st=rhythmRushState;st.active=false;st.started=true;if(st.timer)clearInterval(st.timer);st.timer=null;const accuracy=st.judged?Math.round(st.hits/st.judged*100):0;$("rhythmCallout").textContent=accuracy>=90?"ON FIRE!":accuracy>=65?"NICE RUN!":"KEEP PRACTICING";$("rhythmKeyHint").textContent=`${st.score.toLocaleString()} POINTS · ${accuracy}% ACCURACY`;$("rhythmStartBtn").textContent="↻ PLAY AGAIN";rhythmSetStatus(`Round complete · Best combo ${st.bestCombo} · ${st.hits}/${st.sequence.length} hits`);rhythmRender();}
function rhythmStart(){const st=rhythmRushState;if(st.timer)clearInterval(st.timer);const sequence=[];for(let i=0;i<24;i++){let pick=Math.floor(Math.random()*RHYTHM_CUES.length);if(i&&Math.random()<.22){const previous=sequence[i-1].key;const alternatives=RHYTHM_CUES.map((cue,index)=>cue.key!==previous?index:-1).filter(index=>index>=0);pick=alternatives[Math.floor(Math.random()*alternatives.length)];}sequence.push({...RHYTHM_CUES[pick],done:false,beatSounded:false});}st.sequence=sequence;st.index=0;st.score=0;st.combo=0;st.bestCombo=0;st.hits=0;st.judged=0;st.beatMs=620;st.startAt=performance.now()+1700;st.active=true;st.started=true;try{const AC=window.AudioContext||window.webkitAudioContext;if(AC){if(!st.audio)st.audio=new AC();if(st.audio.state==="suspended")st.audio.resume();}}catch{st.audio=null;}$("rhythmStartBtn").textContent="ROUND IN PROGRESS";rhythmSetStatus("Get ready… follow each callout and hit its matching pad.");rhythmRender();rhythmAudioTone(220,.18,"sine",.035);st.timer=setInterval(()=>{if(!st.active)return;const now=performance.now(),cue=st.sequence[st.index];if(cue&&now>st.startAt+st.index*st.beatMs+260){cue.done=true;st.judged++;st.combo=0;st.index++;rhythmShowJudgement("MISS",false);rhythmRender();if(st.index>=st.sequence.length){rhythmFinish();return;}}if(cue&&!cue.beatSounded&&now>=st.startAt+st.index*st.beatMs-95&&now<st.startAt+st.index*st.beatMs+100){cue.beatSounded=true;rhythmAudioTone(70,.07,"sine",.018);} },24);}
function openRhythmRush(){$("rhythmGameOverlay")?.classList.remove("hidden");document.body.style.overflow="hidden";rhythmRushState.active=false;rhythmRushState.started=false;rhythmRender();rhythmSetStatus("24 beats · Original generated soundtrack · No account required");$("rhythmStartBtn").textContent="▶ START ROUND";}
function closeRhythmRush(){const st=rhythmRushState;st.active=false;if(st.timer)clearInterval(st.timer);st.timer=null;$("rhythmGameOverlay")?.classList.add("hidden");document.body.style.overflow="";if(st.audio){try{st.audio.close();}catch{}st.audio=null;}}
function initRhythmRush(){ $("rhythmModeBtn")?.addEventListener("click",openRhythmRush);$("rhythmCloseBtn")?.addEventListener("click",closeRhythmRush);$("rhythmStartBtn")?.addEventListener("click",rhythmStart);document.querySelectorAll("[data-rhythm-key]").forEach(button=>button.addEventListener("pointerdown",event=>{event.preventDefault();if(!rhythmRushState.active)return;const key=button.dataset.rhythmKey;button.classList.add("active");setTimeout(()=>button.classList.remove("active"),120);rhythmJudge(key);}));window.addEventListener("keydown",event=>{if($("rhythmGameOverlay")?.classList.contains("hidden"))return;if(event.key==="Escape"){event.preventDefault();closeRhythmRush();return;}const key=event.key.toLowerCase();if(["d","f","j","k"].includes(key)){event.preventDefault();rhythmJudge(key);const button=document.querySelector(`[data-rhythm-key="${key}"]`);button?.classList.add("active");setTimeout(()=>button?.classList.remove("active"),120);}},true);}

function initGameOverlays(){
  window.addEventListener("neon-auth-ready",()=>{initShopAdminTestTools();updateShopUI();});
  window.addEventListener("neon-auth-signout",()=>{initShopAdminTestTools();updateShopUI();});
  initShopAdScheduler();
  const shopOverlay=$("shopOverlay");
  if(shopOverlay&&shopOverlay.parentElement!==document.body)document.body.append(shopOverlay);
  initShopAdminTestTools();
  $("battlePassBtn")?.addEventListener("click",openBattlePass);$("battlePassCloseBtn")?.addEventListener("click",closeBattlePass);
  $("profileBtn")?.addEventListener("click",openProfile);$("profileCloseBtn")?.addEventListener("click",closeProfile);
  $("myHomeBtn")?.addEventListener("click",openMyHome);$("myHomeCloseBtn")?.addEventListener("click",closeMyHome);
  $("profileContent")?.addEventListener("click",event=>{const button=event.target.closest("[data-profile-skin]");if(!button||button.disabled)return;selectedSkinId=button.dataset.profileSkin;try{localStorage.setItem("neonArenaSkin",selectedSkinId);}catch{};renderProfile();});
  $("shopBtn")?.addEventListener("click",openShop);$("menuShopBtn")?.addEventListener("click",openShop);$("closeShopBtn")?.addEventListener("click",closeShop);
  $("inventoryBtn")?.addEventListener("click",openInventory);$("mobileInventoryBtn")?.addEventListener("click",openInventory);$("closeInventoryBtn")?.addEventListener("click",closeInventory);
  $("inventoryWeapons")?.addEventListener("click",event=>{const button=event.target.closest("[data-inventory-weapon]");if(button){equipWeapon(button.dataset.inventoryWeapon);renderInventory();}});
  $("inventoryItems")?.addEventListener("click",event=>{const button=event.target.closest("[data-use-item]");if(button){const key=button.dataset.useItem;if(mobileModeEnabled||matchMedia("(pointer: coarse)").matches){pendingQuickAssign=key;$("inventoryStatus").textContent=`${SHOP_CATALOG[key].name} SELECTED · TAP A QUICK SLOT TO ASSIGN`;$("inventoryItems").querySelectorAll("[data-use-item]").forEach(cell=>cell.classList.toggle("selected-for-quick",cell===button));}else{closeInventory();useInventoryItem(key);}}});
  let draggedInventoryItem=null,draggedQuickSlot=null;
  $("inventoryItems")?.addEventListener("dragstart",event=>{const cell=event.target.closest("[data-drag-item]");if(!cell)return;draggedInventoryItem=cell.dataset.dragItem;draggedQuickSlot=null;if(event.dataTransfer){event.dataTransfer.setData("text/plain",draggedInventoryItem);event.dataTransfer.effectAllowed="copy";}});
  $("inventoryHotbar")?.addEventListener("dragstart",event=>{const cell=event.target.closest("[data-drag-slot]");if(!cell)return;draggedQuickSlot=Number(cell.dataset.dragSlot);draggedInventoryItem=null;if(event.dataTransfer){event.dataTransfer.setData("text/plain",`slot:${draggedQuickSlot}`);event.dataTransfer.effectAllowed="move";}});
  $("inventoryHotbar")?.addEventListener("dragover",event=>{if(draggedInventoryItem||draggedQuickSlot!==null)event.preventDefault();});
  $("inventoryHotbar")?.addEventListener("drop",event=>{const cell=event.target.closest("[data-drop-slot]");if(!cell)return;event.preventDefault();const target=Number(cell.dataset.dropSlot);if(draggedInventoryItem)assignQuickSlot(target,draggedInventoryItem);else if(draggedQuickSlot!==null)swapQuickSlots(draggedQuickSlot,target);draggedInventoryItem=null;draggedQuickSlot=null;});
  $("inventoryHotbar")?.addEventListener("click",event=>{const cell=event.target.closest("[data-quick-slot]");if(!cell)return;const index=Number(cell.dataset.quickSlot);if(pendingQuickAssign){assignQuickSlot(index,pendingQuickAssign);pendingQuickAssign=null;$("inventoryStatus").textContent="QUICK SLOT UPDATED";$("inventoryItems").querySelectorAll("[data-use-item]").forEach(item=>item.classList.remove("selected-for-quick"));return;}const id=quickSlots[index];if(id){closeInventory();useInventoryItem(id);}});
  document.querySelectorAll(".mobile-quick-use [data-quick-slot]").forEach(button=>button.addEventListener("click",()=>{const id=quickSlots[Number(button.dataset.quickSlot)];if(id)useInventoryItem(id);}));
  $("pauseBtn").addEventListener("click",pauseGame);$("resumeBtn").addEventListener("click",resumeGame);$("pauseLeaveBtn").addEventListener("click",stop);
  initPlayerCustomization();$("settingsBtn")?.addEventListener("click",openSettings);$("pauseSettingsBtn")?.addEventListener("click",openSettings);$("closeSettingsBtn")?.addEventListener("click",closeSettings);$("motionBlurToggle")?.addEventListener("change",event=>applyMotionBlur(event.target.checked));$("fpsLimitSelect")?.addEventListener("change",event=>applyFPSLimit(Number(event.target.value)));
  $("settingsOverlay")?.addEventListener("click",event=>{if(event.target.id==="settingsOverlay")closeSettings();});
  document.querySelectorAll("[data-quality]").forEach(button=>button.addEventListener("click",()=>applyGraphicsPreset(button.dataset.quality)));
  // Delegation survives overlay re-rendering and works with mouse, touch, and keyboard.
  document.addEventListener("click",event=>{const button=event.target.closest("[data-theme]");if(button){event.preventDefault();applyTheme(button.dataset.theme);}});
  applyTheme(activeTheme);
  $("copyRoomInvitePauseBtn")?.addEventListener("click",copyRoomInvite);
  $("shopItems").addEventListener("click",event=>{const button=event.target.closest("[data-item]");if(button)buyShopItem(button.dataset.item);});
  $("shopWeapons").addEventListener("click",event=>{const button=event.target.closest("[data-weapon]");if(button&&!button.disabled)buyWeapon(button.dataset.weapon);});
  $("shopItemPath")?.addEventListener("click",event=>{const button=event.target.closest("[data-item-path-step]");if(button&&!button.disabled)claimItemPathStep(Number(button.dataset.itemPathStep));});
  $("shopPermanentUpgrades")?.addEventListener("click",event=>{const button=event.target.closest("[data-shop-upgrade]");if(button&&!button.disabled)buyShopAdvantageUpgrade(button.dataset.shopUpgrade);});
  $("shopCrosshairs")?.addEventListener("click",event=>{const button=event.target.closest("[data-crosshair-action]");if(button&&!button.disabled)handleCrosshairShopAction(button.dataset.crosshairAction);});
  $("shopWeaponSkins")?.addEventListener("click",event=>{const button=event.target.closest("[data-weapon-skin-action]");if(button&&!button.disabled)handleWeaponSkinShopAction(button.dataset.weaponSkinAction);});
  applyEquippedCrosshair();
  $("fullscreenBtn").addEventListener("click",async()=>{if(document.fullscreenElement)await document.exitFullscreen?.();else await enterRequiredFullscreen();updateFullscreenButtons();});
  $("gameFullscreenBtn").addEventListener("click",async()=>{if(document.fullscreenElement)await document.exitFullscreen?.();else await enterRequiredFullscreen();updateFullscreenButtons();});
  $("mobileModeBtn").addEventListener("click",()=>setMobileMode(!mobileModeEnabled));
  $("gameMobileModeBtn").addEventListener("click",()=>setMobileMode(!mobileModeEnabled));
  document.addEventListener("fullscreenchange",updateFullscreenButtons);
  initMobileControls();
  updateFullscreenButtons();
}

function clearLobbySparringBots(){
  for(let i=bots.length-1;i>=0;i--){const bot=bots[i];if(!bot.lobbyBot)continue;clearBotSpawn(bot);scene?.remove(bot.group);disposeThreeObject(bot.group);bots.splice(i,1);}
}
function ensureLobbySparringBot(){
  if(mode!=="lan"||remotes.size>0||!running||!scene)return;
  if(bots.some(bot=>bot.lobbyBot))return;
  const before=bots.length;spawnBots(1);
  const bot=bots.slice(before).find(item=>item&&!item.friendly);
  if(bot){bot.lobbyBot=true;bot.name="LOBBY BOT";bot.hp=3;feed("LOBBY EMPTY · SPARRING BOT JOINED");}
}
function updateRoster(){const list=$("rosterList"),count=$("rosterCount");if(!list)return;const players=[{name:$("callsign")?.value||"YOU",local:true},...Array.from(remotes.values()).map(r=>({name:r.name||"PLAYER",speaking:r.speaking}))];list.innerHTML="";players.forEach(p=>{const row=document.createElement("div");row.className="roster-row";const n=document.createElement("span");n.textContent=p.name+(p.local?" · YOU":"");const state=document.createElement("span");state.textContent=p.speaking?"◖))":"";state.style.color="#8dff7a";row.append(n,state);list.append(row);});if(count)count.textContent=players.length;}
let chatToastTimer=null;
function showChatNotification(name,message){
  const toast=$("chatToast");if(!toast)return;
  const title=document.createElement("strong");title.textContent=`NEW CHAT MESSAGE · ${String(name||"PLAYER").slice(0,24)}`;
  const body=document.createElement("span");body.textContent=String(message||"").replace(/\s+/g," ").slice(0,180);
  toast.replaceChildren(title,body);toast.classList.add("show");
  if(chatToastTimer)clearTimeout(chatToastTimer);
  chatToastTimer=setTimeout(()=>{toast.classList.remove("show");chatToastTimer=null;},4200);
}
function chatLog(message,kind="system"){
  const log=$("chatLog");if(!log)return;const row=document.createElement("div");row.className=`chat-line ${kind}`;row.textContent=message;log.append(row);while(log.children.length>60)log.firstChild.remove();log.scrollTop=log.scrollHeight;
}
function setChatOpen(open){
  const panel=$("chatPanel"),input=$("chatInput"),toggle=$("chatToggleBtn");if(!panel)return;
  const isOpen=!!open;panel.classList.toggle("chat-open",isOpen);panel.setAttribute("aria-hidden",isOpen?"false":"true");
  toggle?.setAttribute("aria-expanded",isOpen?"true":"false");
  if(isOpen){
    // Opening chat must release every movement key so typing never moves the avatar.
    for(const key of Object.keys(keys))keys[key]=false;
    if(document.pointerLockElement===renderer?.domElement)document.exitPointerLock?.();
    setTimeout(()=>{input?.focus({preventScroll:true});input?.setSelectionRange?.(input.value.length,input.value.length);},30);
  }else{
    input?.blur();for(const key of Object.keys(keys))keys[key]=false;
    if(!mobileModeEnabled&&running&&!paused&&document.pointerLockElement!==renderer?.domElement)renderer?.domElement.requestPointerLock?.();
  }
}
function sendChat(){
  const input=$("chatInput"),value=(input?.value||"").trim();
  if(!value){setChatOpen(false);return;}
  if(socket?.readyState===1)sendSocket({type:"chat",text:value});
  else chatLog(`${$("callsign")?.value||"YOU"}: ${value}`,"player");
  input.value="";
  // Sending always dismisses chat immediately. Click the CHAT button or press T to reopen.
  setChatOpen(false);
}
function ensureVoiceButton(){
  if(voiceButton||!$("gameUI"))return;
  voiceButton=document.createElement("button");voiceButton.id="voiceChatToggle";voiceButton.type="button";voiceButton.textContent="🎙 VOICE: OFF";voiceButton.setAttribute("aria-pressed","false");
  voiceButton.style.cssText="position:absolute;top:44px;left:18px;z-index:40;pointer-events:auto;background:#071a2cdd;border:1px solid #54f6ff;color:#6df7ff;border-radius:8px;padding:8px 12px;font:800 10px Orbitron,sans-serif;cursor:pointer;touch-action:manipulation";
  voiceButton.addEventListener("click",toggleProximityVoice);$("gameUI").appendChild(voiceButton);
  if(document.body.classList.contains("mobile-mode")){voiceButton.style.top="88px";voiceButton.style.left="10px";}
}
function updateVoiceButton(){if(!voiceButton)return;voiceButton.textContent=voiceEnabled?"🎙 VOICE: ON":"🎙 VOICE: OFF";voiceButton.style.borderColor=voiceEnabled?"#62ffb6":"#54f6ff";voiceButton.style.color=voiceEnabled?"#aaffc8":"#6df7ff";voiceButton.setAttribute("aria-pressed",String(voiceEnabled));}
async function toggleProximityVoice(){
  if(voiceEnabled){disableProximityVoice("Microphone turned off.");return;}
  if(!socket||socket.readyState!==1){feed("Join an online room before using proximity voice.");return;}
  if(!navigator.mediaDevices?.getUserMedia){feed("Voice chat needs a secure browser connection and microphone support.");return;}
  try{
    voiceStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    voiceEnabled=true;updateVoiceButton();sendSocket({type:"voice-status",enabled:true});
    for(const [id,remote] of remotes){if(remote.voiceEnabled)createVoiceOffer(id);}
    feed("Proximity voice enabled. Speak near other players.");
    if(!voiceVolumeTimer)voiceVolumeTimer=setInterval(updateProximityVolumes,180);
  }catch(error){voiceEnabled=false;voiceStream=null;updateVoiceButton();feed(error?.name==="NotAllowedError"?"Microphone permission was denied. Allow microphone access in your browser settings.":"Could not start your microphone.");}
}
function disableProximityVoice(message="Voice chat disabled."){
  if(voiceEnabled&&socket?.readyState===1)sendSocket({type:"voice-status",enabled:false});voiceEnabled=false;
  for(const [id,pc] of voicePeers){try{pc.close();}catch{}const audio=voiceAudioElements.get(id);if(audio){audio.pause();audio.srcObject=null;audio.remove();}voiceAudioElements.delete(id);}voicePeers.clear();voicePendingIce.clear();
  if(voiceStream){voiceStream.getTracks().forEach(track=>track.stop());voiceStream=null;}
  if(voiceVolumeTimer){clearInterval(voiceVolumeTimer);voiceVolumeTimer=null;}updateVoiceButton();if(message)feed(message);
}
function sendVoiceSignal(target,signal){if(socket?.readyState===1)sendSocket({type:"voice-signal",target,signal});}
function makeVoicePeer(remoteId){
  if(!voiceEnabled||!voiceStream||voicePeers.has(remoteId)||!remotes.has(remoteId))return null;
  const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]});
  voicePeers.set(remoteId,pc);voiceStream.getAudioTracks().forEach(track=>pc.addTrack(track,voiceStream));
  pc.onicecandidate=event=>{if(event.candidate)sendVoiceSignal(remoteId,{type:"ice",candidate:event.candidate});};
  pc.ontrack=event=>{let audio=voiceAudioElements.get(remoteId);if(!audio){audio=document.createElement("audio");audio.autoplay=true;audio.playsInline=true;audio.style.display="none";document.body.appendChild(audio);voiceAudioElements.set(remoteId,audio);}audio.srcObject=event.streams[0];audio.play().catch(()=>feed("Tap the screen once to enable incoming voice audio."));};
  pc.onconnectionstatechange=()=>{if(["failed","closed","disconnected"].includes(pc.connectionState)&&pc.connectionState!=="disconnected"){pc.close();voicePeers.delete(remoteId);}};
  return pc;
}
async function createVoiceOffer(remoteId){if(!myId||String(myId).localeCompare(String(remoteId))>=0)return;const pc=makeVoicePeer(remoteId);if(!pc)return;try{const offer=await pc.createOffer();await pc.setLocalDescription(offer);sendVoiceSignal(remoteId,{type:"offer",sdp:pc.localDescription.sdp});}catch(error){console.warn("Voice offer failed",error);}}
async function handleVoiceSignal(from,signal){
  if(!voiceEnabled||!voiceStream||!signal||!remotes.has(from))return;
  try{
    let pc=voicePeers.get(from);
    if(signal.type==="offer"){
      if(pc){pc.close();voicePeers.delete(from);}pc=makeVoicePeer(from);if(!pc)return;
      await pc.setRemoteDescription({type:"offer",sdp:signal.sdp});const queued=voicePendingIce.get(from)||[];voicePendingIce.delete(from);for(const candidate of queued){try{await pc.addIceCandidate(candidate);}catch{}}const answer=await pc.createAnswer();await pc.setLocalDescription(answer);sendVoiceSignal(from,{type:"answer",sdp:pc.localDescription.sdp});
    }else if(signal.type==="answer"&&pc){await pc.setRemoteDescription({type:"answer",sdp:signal.sdp});const queued=voicePendingIce.get(from)||[];voicePendingIce.delete(from);for(const candidate of queued){try{await pc.addIceCandidate(candidate);}catch{}}}
    else if(signal.type==="ice"&&signal.candidate){if(pc?.remoteDescription){await pc.addIceCandidate(signal.candidate);}else{const queued=voicePendingIce.get(from)||[];if(queued.length<32)queued.push(signal.candidate);voicePendingIce.set(from,queued);}}
  }catch(error){console.warn("Voice negotiation failed",error);}
}
function updateProximityVolumes(){
  if(!voiceEnabled||!player)return;
  for(const [id,audio] of voiceAudioElements){const remote=remotes.get(id);if(!remote){audio.volume=0;continue;}const distance=Math.hypot(player.position.x-remote.group.position.x,player.position.z-remote.group.position.z);audio.volume=distance>=24?0:Math.max(0,Math.min(1,1-distance/24));}
}
function onRemoteVoiceStatus(id,enabled){const remote=remotes.get(id);if(remote)remote.voiceEnabled=!!enabled;if(enabled&&voiceEnabled)createVoiceOffer(id);if(!enabled){const pc=voicePeers.get(id);if(pc){pc.close();voicePeers.delete(id);}voicePendingIce.delete(id);const audio=voiceAudioElements.get(id);if(audio){audio.pause();audio.srcObject=null;audio.remove();voiceAudioElements.delete(id);}}}
async function connectLAN(){
  if(typeof WebSocket==="undefined"){feed("This browser does not support multiplayer sockets.");return;}
  let targetUrl;
  try{
    const configured=(multiplayerConfig.serverUrl||"").trim();
    if(configured){
      const parsed=new URL(configured.includes("://")?configured:`https://${configured}`);
      if(!["http:","https:","ws:","wss:"].includes(parsed.protocol))throw new Error("Use an http(s) or ws(s) multiplayer server address.");
      parsed.protocol=["https:","wss:"].includes(parsed.protocol)?"wss:":"ws:";
      parsed.pathname=parsed.pathname||"/";parsed.hash="";parsed.searchParams.set("room",multiplayerConfig.roomCode||"LOBBY");targetUrl=parsed.toString();
    }
    else if(location.protocol==="http:"||location.protocol==="https:"){const parsed=new URL(location.href);parsed.protocol=location.protocol==="https:"?"wss:":"ws:";parsed.search="";parsed.hash="";parsed.searchParams.set("room",multiplayerConfig.roomCode||"LOBBY");targetUrl=parsed.toString();}
    else throw new Error("Enter the public game server address to play online from the standalone HTML.");
    const authToken=getNeonAuthToken();
    if(!authToken)throw new Error("Sign in to your NEONARENA account before playing online.");
    const ticketResponse=await fetch("/api/auth/ws-ticket",{method:"POST",headers:{Authorization:`Bearer ${authToken}`}});
    const ticketData=await ticketResponse.json().catch(()=>({}));
    if(!ticketResponse.ok||!ticketData.ticket)throw new Error(ticketData.error||"Could not authorize your online session. Please sign in again.");
    const authenticatedUrl=new URL(targetUrl);authenticatedUrl.searchParams.set("ticket",ticketData.ticket);
    socket=new WebSocket(authenticatedUrl.toString());
  }catch(error){feed(error.message||"Could not open a multiplayer connection.");if($("roomStatus"))$("roomStatus").textContent=error.message||"Connection failed.";return;}
  socket.onopen=()=>{
    ensureVoiceButton();updateVoiceButton();
    feed(`Connected · ROOM ${multiplayerConfig.roomCode}`);if($("roomStatus"))$("roomStatus").textContent=`Connected to room ${multiplayerConfig.roomCode}. Share the room code with friends.`;
    const current=musicUrls[musicIndex];if(!$("musicPlayer").paused&&current?.sharedId)announceMusic(current);
  };
  socket.onmessage=e=>{
    let m;try{m=JSON.parse(e.data)}catch{return}
    if(m.type==="welcome"){
      myId=m.id;if(mode==="world"){if(m.worldSeed){worldSeed=m.worldSeed;worldChunks.clear();try{worldPlacedBlocks=JSON.parse(localStorage.getItem("neonWorldPlacedBlocks:"+worldSeed)||"[]");worldTools={axe:false,pickaxe:false,craftingTable:0,...JSON.parse(localStorage.getItem("neonWorldTools:"+worldSeed)||"{}")} ;}catch{worldPlacedBlocks=[];worldTools={axe:false,pickaxe:false,craftingTable:0};}}else sendSocket({type:"world-config",seed:worldSeed});}(m.players||[]).forEach(p=>{addRemote(p);const r=remotes.get(p.id);if(r)r.voiceEnabled=!!p.voiceEnabled;});
      if(mode==="lan"){if(remotes.size===0)ensureLobbySparringBot();else clearLobbySparringBots();}
      currentMusicByPlayer.clear();(m.music||[]).forEach(item=>currentMusicByPlayer.set(item.playerId,item));
      if(mode!=="world"){if(m.arena)applyLiveArenaConfig(m.arena);else sendSocket({type:"arena-config",arena:selectedArena});}
      $("playerCount").textContent=`${remotes.size+1} IN ARENA`;
      if(m.files)renderSharedFiles(m.files);
    }
    if(m.type==="join"){addRemote(m.player);const joined=remotes.get(m.player.id);if(joined)joined.voiceEnabled=!!m.player.voiceEnabled;if(joined?.voiceEnabled&&voiceEnabled)createVoiceOffer(m.player.id);clearLobbySparringBots();$("playerCount").textContent=`${remotes.size+1} IN ARENA`;}
    if(m.type==="state")updateRemote(m.player);
    if(m.type==="voice-status")onRemoteVoiceStatus(m.id,m.enabled);
    if(m.type==="voice-signal")handleVoiceSignal(m.from,m.signal);
    if(m.type==="name-update"){
      if(m.names&&typeof m.names==="object"){
        for(const [playerId,displayName] of Object.entries(m.names)){
          if(playerId===myId){const field=$("callsign");if(field)field.value=String(displayName).slice(0,14);}
          else {const remote=remotes.get(playerId);if(remote){remote.name=String(displayName);setNameplateSpeaking(remote,remote.speaking);}}
        }
        updateRoster();
      }
    }
    if(m.type==="chat"){chatLog(`${m.name}: ${m.text}`,"player");if(m.id!==myId)showChatNotification(m.name,m.text);const sender=remotes.get(m.id);if(sender)showRemoteChatBubble(sender,m.text);}
    if(m.type==="shot-visual")renderRemoteShot(m);
    
    if(m.type==="world-config"&&mode==="world"&&typeof m.seed==="string"){worldSeed=m.seed;worldChunks.clear();updateWorldChunks();}
    if(m.type==="arena-config"&&mode!=="world")applyLiveArenaConfig(m.arena);
    if(m.type==="leave"){
      onRemoteVoiceStatus(m.id,false);removeRemote(m.id);currentMusicByPlayer.delete(m.id);
      if(mode==="lan"&&remotes.size===0)ensureLobbySparringBot();
      $("playerCount").textContent=`${remotes.size+1} IN ARENA`;renderSharedFilesFromRefresh();
    }
    if(m.type==="tag"){
      if(m.target===myId){
        const damage=THREE.MathUtils.clamp(Number(m.damage)||8,1,40);
        applyIncomingDamage(damage);damageFlash();sfx("hurt");
        feed(`${m.fromName||"RIVAL"} HIT YOU · -${damage} SHIELD`);
        if(health===0)respawn();
      }else{
        spawnHitSpray(m.target);
      }
    }
    if(m.type==="tag-confirm"){
      const targetName=m.targetName||"RIVAL", damage=Number(m.damage)||0;
      feed(`HIT CONFIRMED · ${targetName}${damage?` · -${damage} SHIELD`:""}`);
      showHitConfirm(targetName,damage);
    }
    if(m.type==="grenade-explosion"){const p=m.position;if(p&&[p.x,p.y,p.z].every(Number.isFinite)){burst(new THREE.Vector3(p.x,p.y,p.z),0x62ffb6,42,7);burst(new THREE.Vector3(p.x,p.y,p.z),0xc8fff0,18,4);}}
    if(m.type==="grenade-confirm"){feed(`GRENADE HIT · ${m.hits||0} PLAYER${m.hits===1?"":"S"}`);}
    if(m.type==="shot-miss"){const crosshair=$("crosshair");if(crosshair){crosshair.classList.remove("shot-miss");void crosshair.offsetWidth;crosshair.classList.add("shot-miss");setTimeout(()=>crosshair.classList.remove("shot-miss"),130);}}
    if(m.type==="file-added"&&!$("downloadsPanel").classList.contains("hidden"))refreshSharedFiles();
    if(m.type==="music-playing"){
      currentMusicByPlayer.set(m.music.playerId,m.music);
      if(!$("downloadsPanel").classList.contains("hidden"))refreshSharedFiles();
    }
    if(m.type==="music-stopped"){
      currentMusicByPlayer.delete(m.playerId);
      if(!$("downloadsPanel").classList.contains("hidden"))refreshSharedFiles();
    }
  };
  socket.onerror=()=>{if(running&&mode==="lan")feed("Multiplayer server unavailable — check the public server URL.");if($("roomStatus"))$("roomStatus").textContent="Could not connect. Check the server URL and make sure the host is online.";};
  socket.onclose=event=>{
    if(voiceEnabled||voicePeers.size)disableProximityVoice("");
    const reason=event?.reason||"Connection lost. Rejoin the room to reconnect.";
    if(running&&mode==="lan")feed(`Multiplayer disconnected · ${reason}`);if($("roomStatus"))$("roomStatus").textContent=reason;
    currentMusicByPlayer.clear();
    if(!$("downloadsPanel").classList.contains("hidden"))refreshSharedFiles();
  };
}
function renderSharedFilesFromRefresh(){
  if(!$("downloadsPanel").classList.contains("hidden"))refreshSharedFiles();
}
function sendState(){if(socket?.readyState===1&&player){const sliding=performance.now()<(player.userData.slideUntil||0)&&isPlayerGrounded();socket.send(JSON.stringify({type:"state",name:requestedCallsign||$("callsign").value,color:currentSkin().color,skin:selectedSkinId,x:player.position.x,y:player.position.y,z:player.position.z,rot:yaw,sliding}));}}
function makeCharacter(color=0xff4eaa,withOnlineGun=false){
  // Shared tactical-sci-fi character rig for the local player, bots and online avatars.
  // Detailed layered armor replaces the original primitive capsule-only silhouette.
  const g=new THREE.Group(),rig=new THREE.Group();rig.rotation.y=Math.PI;g.add(rig);
  const makeMat=(c,r=.42,m=.32,e=0)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m,emissive:e,emissiveIntensity:e?0.32:0});
  const suit=makeMat(color,.38,.42),armor=makeMat(0x263548,.3,.72),armorLight=makeMat(0x53677d,.34,.66),rubber=makeMat(0x111a27,.72,.12),glow=new THREE.MeshStandardMaterial({color:0x70faff,emissive:0x168da8,emissiveIntensity:1.15,metalness:.35,roughness:.25}),visorMat=new THREE.MeshStandardMaterial({color:0x071522,emissive:0x0a3a50,emissiveIntensity:.8,metalness:.8,roughness:.12});
  const add=(geometry,material,x,y,z,rx=0,ry=0,rz=0)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);mesh.castShadow=true;mesh.receiveShadow=true;rig.add(mesh);return mesh;};
  const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.34,.56,6,12),suit);torso.position.y=1.12;torso.castShadow=true;torso.receiveShadow=true;rig.add(torso);
  add(new THREE.CylinderGeometry(.25,.29,.2,12),rubber,0,.79,0);
  add(new THREE.BoxGeometry(.54,.4,.13),armor,0,1.25,.285);
  add(new THREE.BoxGeometry(.43,.24,.055),armorLight,0,1.28,.36);
  add(new THREE.BoxGeometry(.24,.09,.035),glow,0,1.36,.397);
  for(let i=0;i<3;i++)add(new THREE.BoxGeometry(.31,.035,.025),armorLight,0,1.13-i*.075,.365);
  add(new THREE.BoxGeometry(.58,.13,.19),armor,0,.91,.02);
  for(const side of [-1,1]){
    add(new THREE.BoxGeometry(.12,.18,.15),armorLight,side*.2,.91,.12);
    add(new THREE.BoxGeometry(.07,.13,.05),glow,side*.2,.91,.205);
  }
  // Neck and helmet with a recessed wraparound visor.
  add(new THREE.CylinderGeometry(.105,.12,.18,12),rubber,0,1.53,0);
  const head=add(new THREE.SphereGeometry(.245,20,16),makeMat(0xb9c9d7,.48,.18),0,1.76,0);
  add(new THREE.SphereGeometry(.255,20,12,0,Math.PI*2,0,Math.PI*.48),armorLight,0,1.81,0);
  add(new THREE.BoxGeometry(.37,.115,.095),visorMat,0,1.77,.205);
  add(new THREE.BoxGeometry(.105,.025,.018),glow,-.095,1.78,.258);
  add(new THREE.BoxGeometry(.105,.025,.018),glow,.095,1.78,.258);
  add(new THREE.BoxGeometry(.11,.17,.1),armor,0,1.63,.02);
  for(const side of [-1,1]){
    add(new THREE.CylinderGeometry(.085,.085,.08,12),armor,side*.245,1.77,0,0,0,Math.PI/2);
    add(new THREE.BoxGeometry(.075,.12,.11),glow,side*.28,1.77,.015);
  }
  // Pivot-friendly limbs, plus layered pads and boots for a grounded silhouette.
  const limbs=[];
  for(const side of [-1,1]){
    const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.105,.37,5,10),suit);arm.position.set(side*.43,1.14,0);arm.rotation.z=side*.16;arm.castShadow=true;rig.add(arm);limbs.push(arm);
    add(new THREE.SphereGeometry(.155,12,10),armor,side*.43,1.38,0);
    add(new THREE.CapsuleGeometry(.075,.19,4,8),armorLight,side*.45,1.02,.02,0,0,side*.08);
    add(new THREE.SphereGeometry(.105,12,8),rubber,side*.45,.88,.045);
    const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.125,.43,5,10),rubber);leg.position.set(side*.17,.48,0);leg.castShadow=true;rig.add(leg);limbs.push(leg);
    add(new THREE.BoxGeometry(.22,.17,.31),armor,side*.17,.18,.055);
    add(new THREE.BoxGeometry(.19,.105,.025),armorLight,side*.17,.48,.13);
    add(new THREE.SphereGeometry(.105,10,8),armor,side*.17,.68,.015);
    add(new THREE.BoxGeometry(.18,.055,.09),glow,side*.17,.18,.19);
  }
  // Utility pack, antenna, cooling vents and side equipment.
  add(new THREE.BoxGeometry(.42,.48,.22),armor,0,1.13,-.29);
  add(new THREE.BoxGeometry(.29,.29,.08),armorLight,0,1.15,-.42);
  for(let i=0;i<4;i++)add(new THREE.BoxGeometry(.24,.025,.025),glow,0,1.23-i*.065,-.47);
  add(new THREE.CylinderGeometry(.025,.035,.24,8),armorLight,.16,1.48,-.31,.18,0,0);
  add(new THREE.SphereGeometry(.055,8,6),glow,.16,1.61,-.31);
  add(new THREE.BoxGeometry(.11,.22,.13),armor,sideSign(-1)*.36,1.02,-.02);
  // Third-person weapon with stock, receiver, barrel, grip and luminous power cell.
  let onlineGun=null;
  if(withOnlineGun){
    onlineGun=new THREE.Group();
    const bodyShape=new THREE.Shape();bodyShape.moveTo(-.09,-.07);bodyShape.lineTo(-.055,-.105);bodyShape.lineTo(.055,-.105);bodyShape.lineTo(.095,-.055);bodyShape.lineTo(.09,.055);bodyShape.lineTo(.05,.09);bodyShape.lineTo(-.055,.085);bodyShape.lineTo(-.095,.045);bodyShape.closePath();
    const bodyGeo=new THREE.ExtrudeGeometry(bodyShape,{depth:.38,bevelEnabled:true,bevelSegments:2,bevelSize:.012,bevelThickness:.012});
    const gunBody=new THREE.Mesh(bodyGeo,makeMat(0x26384b,.26,.78));gunBody.position.set(.39,1.13,.28);onlineGun.add(gunBody);
    const handguard=new THREE.Mesh(new THREE.CylinderGeometry(.064,.078,.28,12),armor);handguard.rotation.x=Math.PI/2;handguard.position.set(.39,1.14,.66);onlineGun.add(handguard);
    const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.027,.034,.34,14),armorLight);barrel.rotation.x=Math.PI/2;barrel.position.set(.39,1.14,.91);onlineGun.add(barrel);
    const muzzle=new THREE.Mesh(new THREE.CylinderGeometry(.05,.04,.075,14),glow);muzzle.rotation.x=Math.PI/2;muzzle.position.set(.39,1.14,1.105);onlineGun.add(muzzle);
    const gripShape=new THREE.Shape();gripShape.moveTo(-.05,.07);gripShape.lineTo(.05,.07);gripShape.lineTo(.04,-.12);gripShape.lineTo(-.035,-.14);gripShape.closePath();
    const grip=new THREE.Mesh(new THREE.ExtrudeGeometry(gripShape,{depth:.09,bevelEnabled:true,bevelSegments:2,bevelSize:.008,bevelThickness:.008}),rubber);grip.position.set(.39,.98,.38);onlineGun.add(grip);
    const stock=new THREE.Mesh(new THREE.BoxGeometry(.13,.105,.2),armor);stock.position.set(.39,1.12,.13);onlineGun.add(stock);
    const cell=new THREE.Mesh(new THREE.BoxGeometry(.07,.065,.16),glow);cell.position.set(.39,1.245,.52);onlineGun.add(cell);
    const optic=new THREE.Mesh(new THREE.CylinderGeometry(.035,.04,.11,10),armorLight);optic.rotation.x=Math.PI/2;optic.position.set(.39,1.255,.48);onlineGun.add(optic);
    onlineGun.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});rig.add(onlineGun);
  }
  return {group:g,rig,limbs,torso,onlineGun};
}
function sideSign(value){return value;}

function makeNameplate(name){
  const canvas=document.createElement("canvas");canvas.width=512;canvas.height=128;const ctx=canvas.getContext("2d");
  ctx.fillStyle="rgba(4,12,24,.78)";ctx.strokeStyle="rgba(84,246,255,.9)";ctx.lineWidth=5;
  const rr=(x,y,w,h,r)=>{ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();};rr(5,5,502,118,18);ctx.fill();ctx.stroke();
  ctx.font="bold 43px Arial";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#eafcff";ctx.shadowColor="#54f6ff";ctx.shadowBlur=10;ctx.fillText(String(name||"PLAYER").slice(0,18),256,66,455);
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:false}));sprite.scale.set(2.25,.56,1);sprite.position.set(0,2.35,0);sprite.renderOrder=20;return {sprite,canvas,ctx,texture:tex};
}
function setNameplateSpeaking(remote,speaking){
  if(!remote?.plate)return;const {ctx,texture,canvas}=remote.plate;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle="rgba(4,12,24,.82)";ctx.strokeStyle=speaking?"#8dff7a":"rgba(84,246,255,.9)";ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(23,5);ctx.lineTo(489,5);ctx.arcTo(507,5,507,23,18);ctx.lineTo(507,105);ctx.arcTo(507,123,489,123,18);ctx.lineTo(23,123);ctx.arcTo(5,123,5,105,18);ctx.lineTo(5,23);ctx.arcTo(5,5,23,5,18);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.font="bold 43px Arial";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#eafcff";ctx.shadowColor=speaking?"#8dff7a":"#54f6ff";ctx.shadowBlur=10;ctx.fillText(String(remote.name||"PLAYER").slice(0,18),speaking?224:256,66, speaking?380:455);
  if(speaking){ctx.shadowBlur=0;ctx.fillStyle="#8dff7a";ctx.font="bold 40px Arial";ctx.fillText("◖))",438,66);}
  texture.needsUpdate=true;remote.speaking=!!speaking;
}
function makeChatBubble(){
  const canvas=document.createElement("canvas");canvas.width=512;canvas.height=144;const ctx=canvas.getContext("2d");
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));sprite.scale.set(2.15,.6,1);sprite.position.set(0,3.08,0);sprite.renderOrder=22;sprite.visible=false;
  return {canvas,ctx,texture,sprite,timer:null};
}
function showRemoteChatBubble(remote,message){
  if(!remote?.chatBubble)return;const bubble=remote.chatBubble,{ctx,canvas,texture,sprite}=bubble;
  if(bubble.timer)clearTimeout(bubble.timer);ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle="rgba(4,12,24,.94)";ctx.strokeStyle="#54f6ff";ctx.lineWidth=6;
  ctx.beginPath();ctx.roundRect(8,8,496,112,24);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(220,118);ctx.lineTo(246,140);ctx.lineTo(270,118);ctx.closePath();ctx.fill();ctx.stroke();
  const text=String(message||"").replace(/\s+/g," ").slice(0,52);ctx.font="bold 34px Arial";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#effcff";ctx.shadowColor="#54f6ff";ctx.shadowBlur=8;ctx.fillText(text,256,64,450);
  texture.needsUpdate=true;sprite.visible=true;
  bubble.timer=setTimeout(()=>{sprite.visible=false;bubble.timer=null;},4200);
}
function addRemote(p){if(!scene||p.id===myId||remotes.has(p.id))return;const c=makeCharacter(p.color||0xff4eaa,true);const plate=makeNameplate(p.name);const chatBubble=makeChatBubble();c.group.add(plate.sprite,chatBubble.sprite);scene.add(c.group);remotes.set(p.id,{...c,plate,chatBubble,name:p.name,speaking:false,lastNetPosition:null,lastNetAt:0,animPhase:0});updateRemote(p);}
function updateRemote(p){const r=remotes.get(p.id);if(!r)return;const now=performance.now(),previous=r.lastNetPosition,elapsed=r.lastNetAt?Math.max(.04,(now-r.lastNetAt)/1000):.04;let speed=0;if(previous){speed=Math.hypot(p.x-previous.x,p.z-previous.z)/elapsed;}r.lastNetPosition={x:p.x,z:p.z};r.lastNetAt=now;r.group.position.set(p.x,Number.isFinite(p.y)?p.y:0,p.z);r.group.rotation.y=p.rot||0;const sliding=!!p.sliding;r.group.scale.y=THREE.MathUtils.lerp(r.group.scale.y,sliding?.76:1,sliding?.85:.55);r.torso.rotation.x=sliding?.38:0;if(sliding){r.limbs.forEach((limb,i)=>{limb.rotation.x=i%2===0?-.72:.28;limb.rotation.z=i===0?-.28:i===2?.28:0;});}else if(speed>.55){r.animPhase+=Math.min(.12,elapsed)*Math.min(15,speed*.9);r.limbs.forEach((limb,i)=>{limb.rotation.x=Math.sin(r.animPhase+(i%2)*Math.PI)*.48;limb.rotation.z=i===0?-.12:i===2?.12:0;});}else{r.limbs.forEach(limb=>{limb.rotation.x=0;limb.rotation.z=0;});}if(r.name!==p.name){r.name=p.name;setNameplateSpeaking(r,r.speaking);}}
function removeRemote(id){const r=remotes.get(id);if(r){if(r.chatBubble?.timer)clearTimeout(r.chatBubble.timer);scene.remove(r.group);r.plate?.texture?.dispose();r.plate?.sprite?.material?.dispose();r.chatBubble?.texture?.dispose();r.chatBubble?.sprite?.material?.dispose();remotes.delete(id);}}
function addArenaBox(x,y,z,sx,sy,sz,material,kind="layout"){
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),material);
  mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.arenaKind=kind;scene.add(mesh);
  obstacles.push({x,z,hx:sx/2,hz:sz/2,mesh,kind});return mesh;
}
function addArenaBoundaries(){
  const wallMat=mat(selectedArena.theme.wall,selectedArena.theme.accent,.55,.32);
  addArenaBox(0,7.25,-58,116,14.5,1.6,wallMat,"boundary");addArenaBox(0,7.25,58,116,14.5,1.6,wallMat,"boundary");
  addArenaBox(-58,7.25,0,1.6,14.5,116,wallMat,"boundary");addArenaBox(58,7.25,0,1.6,14.5,116,wallMat,"boundary");
}
function addArenaLayoutObstacles(){
  for(const block of selectedArena.obstacles||[]){
    const color=Number(block.color)||selectedArena.theme.wall,x=Number(block.x)||0,z=Number(block.z)||0;
    const width=Number(block.width)||3,height=Number(block.height)||2.5,depth=Number(block.depth)||3,shape=block.shape||"crate";
    const elevation=Number(block.elevation)||0,mesh=makeEditorObstacleMesh({...block,x,z,width,height,depth,shape});
    mesh.userData.arenaKind="layout";mesh.userData.shape=shape;scene.add(mesh);
    obstacles.push({x,z,hx:width/2,hz:depth/2,height,elevation,mesh,ring:null,kind:"layout",shape,rotation:Number(block.rotation)||0,rotatingSpeed:Number(block.rotatingSpeed)||0,movingAxis:block.movingAxis||null,motionRange:Number(block.motionRange)||0,motionSpeed:Number(block.motionSpeed)||0,motionPhase:Number(block.motionPhase)||0,baseX:Number(block.baseX??x),baseZ:Number(block.baseZ??z),nextUseAt:0,nextShotAt:performance.now()+700+Math.random()*900,portalCooldownUntil:0});
  }
}
function addArenaSpawners(){
  if(arenaSpawnerGroup&&scene){scene.remove(arenaSpawnerGroup);disposeThreeObject(arenaSpawnerGroup);}
  arenaSpawnerGroup=new THREE.Group();scene.add(arenaSpawnerGroup);itemSpawners=[];
  for(const spawner of selectedArena.botSpawners||[]){const marker=makeEditorSpawnerMesh(spawner.x,spawner.z,"bot");arenaSpawnerGroup.add(marker);}
  for(const spawner of selectedArena.itemSpawners||[]){
    const marker=makeEditorSpawnerMesh(spawner.x,spawner.z,spawner.kind);arenaSpawnerGroup.add(marker);
    const interval=THREE.MathUtils.clamp(Number(spawner.interval)||22,8,90);
    itemSpawners.push({x:spawner.x,z:spawner.z,kind:spawner.kind==="token"?"token":"coin",interval,nextAt:performance.now()+1800+Math.random()*1800});
  }
}
function applyLiveArenaConfig(raw){
  if(!raw||typeof raw!=="object"||!Array.isArray(raw.obstacles))return;
  const asColor=(value,fallback)=>Number.isFinite(Number(value))?(Number(value)&0xffffff):fallback;
  const sourceTheme=raw.theme||{};
  const next={
    id:String(raw.id||"lan-arena").slice(0,40),name:String(raw.name||"LAN ARENA").slice(0,24),
    description:String(raw.description||"Shared LAN arena").slice(0,80),
    theme:{background:asColor(sourceTheme.background,0x080f20),floor:asColor(sourceTheme.floor,0x17233a),grid:asColor(sourceTheme.grid,0x1e8396),wall:asColor(sourceTheme.wall,0x1a3650),accent:asColor(sourceTheme.accent,0x54f6ff)},
    obstacles:raw.obstacles.slice(0,100).map(block=>({
      x:THREE.MathUtils.clamp(Number(block.x)||0,-55,55),z:THREE.MathUtils.clamp(Number(block.z)||0,-55,55),
      width:THREE.MathUtils.clamp(Number(block.width)||3,.8,18),depth:THREE.MathUtils.clamp(Number(block.depth)||3,.8,18),
      height:THREE.MathUtils.clamp(Number(block.height)||2.5,.5,14),elevation:THREE.MathUtils.clamp(Number(block.elevation)||0,0,12),color:asColor(block.color,0x174d65),
      shape:["crate","pillar","barrier","ramp","jump-pad","spire","launch-pad","speed-pad","heal-station","portal","turret","shield-dome","laser-wall","gravity-well","platform"].includes(block.shape)?block.shape:"crate",rotation:THREE.MathUtils.clamp(Number(block.rotation)||0,-Math.PI*4,Math.PI*4),movingAxis:["x","z"].includes(block.movingAxis)?block.movingAxis:null,motionRange:THREE.MathUtils.clamp(Number(block.motionRange)||0,0,8),motionSpeed:THREE.MathUtils.clamp(Number(block.motionSpeed)||0,0,4),motionPhase:Number(block.motionPhase)||0,rotatingSpeed:THREE.MathUtils.clamp(Number(block.rotatingSpeed)||0,-4,4),baseX:Number.isFinite(Number(block.baseX))?Number(block.baseX):undefined,baseZ:Number.isFinite(Number(block.baseZ))?Number(block.baseZ):undefined
    })),
    botSpawners:Array.isArray(raw.botSpawners)?raw.botSpawners.slice(0,12).map(sp=>({x:THREE.MathUtils.clamp(Number(sp.x)||0,-54,54),z:THREE.MathUtils.clamp(Number(sp.z)||0,-54,54),count:THREE.MathUtils.clamp(Number(sp.count)||2,1,4)})):[],
    itemSpawners:Array.isArray(raw.itemSpawners)?raw.itemSpawners.slice(0,20).map(sp=>({x:THREE.MathUtils.clamp(Number(sp.x)||0,-54,54),z:THREE.MathUtils.clamp(Number(sp.z)||0,-54,54),kind:sp.kind==="token"?"token":"coin",interval:THREE.MathUtils.clamp(Number(sp.interval)||22,8,90)})):[]
  };
  const changed=JSON.stringify(next)!==JSON.stringify(selectedArena);
  selectedArena=next;updateActiveArenaLabel();
  if(scene&&changed){
    obstacles=obstacles.filter(obstacle=>{
      if(obstacle.kind==="layout"){
        scene.remove(obstacle.mesh);disposeThreeObject(obstacle.mesh);
        if(obstacle.ring){scene.remove(obstacle.ring);disposeThreeObject(obstacle.ring);}
        return false;
      }
      return obstacle.mesh.parent===scene;
    });
    addArenaLayoutObstacles();addArenaSpawners();
    scene.background.setHex(selectedArena.theme.background);scene.fog.color.setHex(selectedArena.theme.background);
    const floor=scene.children.find(child=>child.geometry?.type==="PlaneGeometry");if(floor)floor.material.color.setHex(selectedArena.theme.floor);
  }
}
function addAirStructures(theme){
  const frameMaterial=new THREE.MeshStandardMaterial({color:theme.wall,emissive:theme.accent,emissiveIntensity:.42,metalness:.78,roughness:.24});
  const deckMaterial=new THREE.MeshStandardMaterial({color:0x152b42,emissive:theme.accent,emissiveIntensity:.12,metalness:.72,roughness:.3});
  const glowMaterial=new THREE.MeshBasicMaterial({color:theme.accent});
  const addBeam=(x,y,z,width,height,depth,material=frameMaterial)=>{
    const beam=new THREE.Mesh(new THREE.BoxGeometry(width,height,depth),material);
    beam.position.set(x,y,z);beam.castShadow=true;scene.add(beam);return beam;
  };
  const addSkyway=(x,z,width,depth,y)=>{
    addBeam(x,y,z,width,.55,depth,deckMaterial);
    addBeam(x,y-.34,z,width,.11,depth,glowMaterial);
    const railY=y+.58;
    if(width>=depth){
      for(const side of [-1,1]){
        addBeam(x,railY,z+side*(depth/2-.12),width,.42,.18,frameMaterial);
        addBeam(x,railY+.23,z+side*(depth/2-.12),width,.055,.24,glowMaterial);
      }
    }else{
      for(const side of [-1,1]){
        addBeam(x+side*(width/2-.12),railY,z,.18,.42,depth,frameMaterial);
        addBeam(x+side*(width/2-.12),railY+.23,z,.24,.055,depth,glowMaterial);
      }
    }
    // Bright landing pylons mark the ends of each floating span.
    const endOffset=(Math.max(width,depth)/2)-1.5;
    if(width>=depth){for(const side of [-1,1])addBeam(x+side*endOffset,y+.8,z,.38,.9,depth+.5,frameMaterial);}
    else{for(const side of [-1,1])addBeam(x,y+.8,z+side*endOffset,width+.5,.9,.38,frameMaterial);}
  };
  // Four broad elevated lanes sit well above the player's enhanced jump arc.
  addSkyway(0,-27,92,5.8,8.6);
  addSkyway(0,27,92,5.8,8.6);
  addSkyway(-27,0,5.8,92,9.2);
  addSkyway(27,0,5.8,92,9.2);
  // Suspended upper trusses and a large illuminated crown frame the arena ceiling.
  for(const z of [-38,38]){
    addBeam(0,18.2,z,100,.42,.52,frameMaterial);
    addBeam(0,18.48,z,100,.07,.16,glowMaterial);
    for(const x of [-42,-21,0,21,42])addBeam(x,15.6,z,.22,5.2,.22,frameMaterial);
  }
  for(const x of [-38,38]){
    addBeam(x,18.2,0,.52,.42,100,frameMaterial);
    addBeam(x,18.48,0,.16,.07,100,glowMaterial);
    for(const z of [-42,-21,0,21,42])addBeam(x,15.6,z,.22,5.2,.22,frameMaterial);
  }
  const crown=new THREE.Mesh(new THREE.TorusGeometry(14,.2,10,96),glowMaterial);
  crown.rotation.x=Math.PI/2;crown.position.y=20.2;scene.add(crown);
  const innerCrown=new THREE.Mesh(new THREE.TorusGeometry(9,.12,8,80),frameMaterial);
  innerCrown.rotation.x=Math.PI/2;innerCrown.position.y=20.5;scene.add(innerCrown);
  // Hanging light columns and suspended nodes make the overhead volume legible from the floor.
  for(const [x,z] of [[-18,-18],[18,-18],[-18,18],[18,18]]){
    addBeam(x,14.8,z,.2,8.4,.2,frameMaterial);
    const node=new THREE.Mesh(new THREE.OctahedronGeometry(.78,0),new THREE.MeshStandardMaterial({color:theme.accent,emissive:theme.accent,emissiveIntensity:1.8,metalness:.45,roughness:.22}));
    node.position.set(x,10.15,z);scene.add(node);
    const light=new THREE.PointLight(theme.accent,1.4,18);light.position.set(x,10.2,z);scene.add(light);
  }
}

function applyTheme(themeId=activeTheme){
  activeTheme=UI_THEMES[themeId]?themeId:"neon";const t=UI_THEMES[activeTheme];
  try{localStorage.setItem("neonArenaTheme",activeTheme);}catch{}
  document.documentElement.style.setProperty("--cyan",t.cyan);document.documentElement.style.setProperty("--pink",t.pink);document.documentElement.style.setProperty("--ink",t.ink);document.documentElement.style.setProperty("--panel",t.panel);
  document.querySelectorAll("[data-theme]").forEach(button=>button.classList.toggle("active",button.dataset.theme===activeTheme));
  const status=$("themeStatus");if(status)status.textContent=`ACTIVE THEME: ${t.name}`;
  if(scene&&renderer&&selectedArena){
    const bg=new THREE.Color(t.background);scene.background=bg;if(scene.fog)scene.fog.color.copy(bg);
    scene.traverse(obj=>{
      if(!obj.isMesh)return;
      if(obj.userData.themeFloor&&obj.material?.color)obj.material.color.setHex(t.floor);
      if(obj.userData.themeGrid&&obj.material?.color)obj.material.color.setHex(t.grid);
      if(obj.userData.themeAccent&&obj.material?.color){obj.material.color.set(t.accent);if(obj.material.emissive)obj.material.emissive.set(t.accent);}
    });
  }
}
function applyGraphicsPreset(preset=graphicsPreset){
  graphicsPreset=["high","medium","low"].includes(preset)?preset:"high";
  try{localStorage.setItem("neonArenaGraphics",graphicsPreset);}catch{}
  const config={high:{pixel:1.8,shadows:true,size:2048,fog:128},medium:{pixel:1.25,shadows:true,size:1024,fog:112},low:{pixel:.85,shadows:false,size:512,fog:92}}[graphicsPreset];
  if(renderer){renderer.setPixelRatio(Math.min(devicePixelRatio||1,config.pixel));renderer.shadowMap.enabled=config.shadows;renderer.shadowMap.type=graphicsPreset==="high"?THREE.PCFSoftShadowMap:THREE.PCFShadowMap;renderer.setSize(innerWidth,innerHeight);}
  if(scene){if(scene.fog)scene.fog.far=config.fog;scene.traverse(object=>{if(object.isLight&&object.castShadow){object.castShadow=config.shadows;if(object.shadow){object.shadow.mapSize.set(config.size,config.size);object.shadow.needsUpdate=true;}}});}
  document.querySelectorAll("[data-quality]").forEach(button=>button.classList.toggle("active",button.dataset.quality===graphicsPreset));
  const status=$("qualityStatus");if(status)status.textContent=`CURRENT PRESET: ${graphicsPreset.toUpperCase()} · ${config.shadows?"SHADOWS ON":"SHADOWS OFF"}`;
}
function applyMotionBlur(enabled=motionBlurEnabled){motionBlurEnabled=!!enabled;try{localStorage.setItem("neonArenaMotionBlur",String(motionBlurEnabled));}catch{}const input=$("motionBlurToggle");if(input)input.checked=motionBlurEnabled;const status=$("motionBlurStatus");if(status)status.textContent=motionBlurEnabled?"MOTION BLUR: ON":"MOTION BLUR: OFF";}
function applyFPSLimit(value=fpsLimit){fpsLimit=[30,60,90,120,0].includes(Number(value))?Number(value):60;try{localStorage.setItem("neonArenaFPS",String(fpsLimit));}catch{}const select=$("fpsLimitSelect");if(select)select.value=String(fpsLimit);const status=$("fpsStatus");if(status)status.textContent=`FRAME RATE: ${fpsLimit===0?"UNLIMITED":fpsLimit+" FPS"}`;}
function openSettings(){if(running&&!paused)pauseGame("settings");$("settingsOverlay")?.classList.remove("hidden");applyGraphicsPreset(graphicsPreset);applyTheme(activeTheme);applyMotionBlur(motionBlurEnabled);applyFPSLimit(fpsLimit);}
function closeSettings(){$("settingsOverlay")?.classList.add("hidden");if(running&&paused&&pauseSource==="settings")resumeGame();}

function worldHash(x,z){let h=2166136261;const str=`${worldSeed}:${Math.floor(x)}:${Math.floor(z)}`;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function worldBiomeAt(cx,cz){return ["PLAINS","DENSE FOREST","DESERT","SNOWFIELD","TAIGA","RED CANYON","SWAMPLAND"][worldHash(cx*17+91,cz*19-37)%7];}
function worldSaveMaterials(){try{localStorage.setItem("neonWorldMaterials",JSON.stringify(worldMaterials));localStorage.setItem("neonWorldTools:"+worldSeed,JSON.stringify(worldTools));localStorage.setItem("neonWorldPlacedBlocks:"+worldSeed,JSON.stringify(worldPlacedBlocks.slice(-1200)));localStorage.setItem("neonWorldExpedition:"+worldSeed,JSON.stringify(worldExpedition));}catch{}const el=$("worldMaterials");if(el)el.textContent=`${worldBiomeLabel}  ·  WOOD ${worldMaterials.wood||0} · STONE ${worldMaterials.stone||0} · DIRT ${worldMaterials.dirt||0} · SAND ${worldMaterials.sand||0} · CRYSTAL ${worldMaterials.crystal||0} · COAL ${worldMaterials.coal||0} · IRON ${worldMaterials.iron||0} · COPPER ${worldMaterials.copper||0} · HOLD LMB MINE · RMB PLACE · C CRAFT`;refreshWorldExpeditionUI();}
function worldExpeditionComplete(){return worldExpedition.mined>=25&&worldExpedition.biomes.length>=3&&worldExpedition.crafted>=1;}
function worldExpeditionChanged(){worldSaveMaterials();}
function refreshWorldExpeditionUI(){const panel=$("worldExpeditionPanel");if(!panel)return;const lines=$("worldExpeditionProgress");if(lines)lines.innerHTML=`<div>⛏ MINE BLOCKS <b>${Math.min(25,worldExpedition.mined)}/25</b></div><div>🧭 DISCOVER BIOMES <b>${Math.min(3,worldExpedition.biomes.length)}/3</b></div><div>🔧 CRAFT A TOOL <b>${Math.min(1,worldExpedition.crafted)}/1</b></div>`;const claim=$("worldExpeditionClaim");if(claim){claim.disabled=!worldExpeditionComplete()||worldExpedition.rewardClaimed;claim.textContent=worldExpedition.rewardClaimed?"REWARD CLAIMED":worldExpeditionComplete()?"CLAIM 750 COINS + 500 XP":"EXPEDITION IN PROGRESS";}}
function claimWorldExpedition(){if(!worldExpeditionComplete()||worldExpedition.rewardClaimed)return;worldExpedition.rewardClaimed=true;if(!rewardsDisabled())coins+=750;if(!rewardsDisabled())xp+=500;saveWallet();updateWalletUI();updateProgressUI();worldSaveMaterials();feed("EXPEDITION COMPLETE · +750 COINS · +500 XP");}
function worldChunkKey(cx,cz){return `${cx},${cz}`;}
function worldBlockMaterial(kind){const colors={oak:0x95602e,birch:0xd7c69a,pine:0x65452b,palm:0xb9874d,mangrove:0x68452f,leaf:0x3e8b48,pineleaf:0x245d3c,palmleaf:0x4d9b50,sandstone:0xc8ad73,stone:0x858b91,ice:0xa8dff0,redrock:0xa6533e,cactus:0x397c42,crystal:0x7bd9ef,flower:0xf06b9b,coal_ore:0x414a50,iron_ore:0xb77e65,copper_ore:0xb96e43,caveRock:0x343b46};return new THREE.MeshStandardMaterial({color:colors[kind]??0x8b5a2b,roughness:.92,metalness:kind==="crystal"?.18:0,emissive:kind==="crystal"?0x16465a:0,emissiveIntensity:.55});}
function generateWorldChunk(cx,cz){
 const key=worldChunkKey(cx,cz);if(worldChunks.has(key))return;
 const biome=worldBiomeAt(cx,cz),group=new THREE.Group();group.position.set(cx*16,0,cz*16);scene.add(group);
 const biomeGround={"PLAINS":0x69b94d,"DENSE FOREST":0x42a653,"DESERT":0xe5bd68,"SNOWFIELD":0xeaf5fa,"TAIGA":0x6eaa82,"RED CANYON":0xc96d50,"SWAMPLAND":0x6f9b61};
 const ground=new THREE.Mesh(new THREE.BoxGeometry(16,.5,16),new THREE.MeshStandardMaterial({color:biomeGround[biome],roughness:1}));ground.position.set(8,-.25,8);group.add(ground);
 const blocks=[],chunkObstacles=[];
 // Bright, toy-like block village landmarks give World Mode a playful social-sandbox look.
 // Keep the spawn chunk clear and distribute small houses deterministically across the map.
 if((cx!==0||cz!==0)&&worldHash(cx*43+701,cz*47-211)%4===0){
  const palette=[0xff6b6b,0x42b9ff,0xffc857,0xb78bfa,0x55d6a2],wallColor=palette[worldHash(cx+19,cz-31)%palette.length];
  const wallMat=new THREE.MeshStandardMaterial({color:wallColor,roughness:.86}),trimMat=new THREE.MeshStandardMaterial({color:0xf5f2e9,roughness:.9}),roofMat=new THREE.MeshStandardMaterial({color:0x394b75,roughness:.9}),doorMat=new THREE.MeshStandardMaterial({color:0x87502e,roughness:1}),glassMat=new THREE.MeshStandardMaterial({color:0x83e6ff,roughness:.25,metalness:.05,emissive:0x16445a,emissiveIntensity:.35});
  const addBlock=(x,y,z,w,h,d,mat)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y,z);group.add(mesh);return mesh;};
  // Small colorful house with an open doorway, bright windows and a stepped roof.
  // Separate wall pieces leave a real doorway instead of sealing the house with one solid box.
  addBlock(5.15,1.45,8,.3,2.9,5,wallMat);addBlock(10.85,1.45,8,.3,2.9,5,wallMat);
  addBlock(8,1.45,10.35,5.7,2.9,.3,wallMat);
  addBlock(6.2,1.45,5.5,2.4,2.9,.3,wallMat);addBlock(9.8,1.45,5.5,2.4,2.9,.3,wallMat);
  addBlock(8,3.15,8,6.5,.45,5.5,roofMat);
  addBlock(8,3.65,8,5.7,.35,4.8,roofMat);
  addBlock(8,1.0,5.47,1.15,2,.08,doorMat);
  for(const side of [-1,1]){addBlock(6.05+(side<0?0:3.9),1.9,5.43,1.05,.95,.12,glassMat);addBlock(6.05+(side<0?0:3.9),1.9,5.35,1.18,1.08,.08,trimMat);}
  // Re-add the glass panes over their pale window frames.
  for(const x of [6.05,9.95])addBlock(x,1.9,5.29,.88,.72,.06,glassMat);
  // Front step and a short colored path.
  addBlock(8,.18,4.65,2.1,.3,1.1,trimMat);
  for(let i=0;i<4;i++)addBlock(8,.03,3.45-i*.9,2.2,.12,.78,new THREE.MeshStandardMaterial({color:i%2?0xf4d68b:0xe9c47a,roughness:1}));
  // Wall collision boxes leave the front doorway open.
  const gx=cx*16,gz=cz*16;for(const ob of [{x:8,z:5.5,hx:2.5,hz:.22},{x:5.15,z:8,hx:.22,hz:2.5},{x:10.85,z:8,hx:.22,hz:2.5},{x:6.55,z:10.5,hx:1.25,hz:.22},{x:9.45,z:10.5,hx:1.25,hz:.22}]){const collider={x:gx+ob.x,z:gz+ob.z,hx:ob.hx,hz:ob.hz,elevation:0,height:3.1,shape:"world-house"};obstacles.push(collider);chunkObstacles.push(collider);}
  // Low fence posts make the village feel like a little buildable Roblox-style plot.
  for(const [x,z] of [[4.2,4.2],[11.8,4.2],[4.2,11.8],[11.8,11.8]]){addBlock(x,.45,z,.35,.9,.35,trimMat);}
 }
 for(let x=0;x<16;x++)for(let z=0;z<16;z++){
  const wx=cx*16+x+.5,wz=cz*16+z+.5,hash=worldHash(cx*16+x,cz*16+z),r=hash%1000;
  const treeChance=biome==="DESERT"?5:biome==="RED CANYON"?3:biome==="SNOWFIELD"?12:biome==="SWAMPLAND"?31:biome==="DENSE FOREST"?48:biome==="TAIGA"?34:24;
  if(r<treeChance&&Math.hypot(wx,wz)>7){
   let type="oak",height=3+(hash%3),leaf="leaf";
   if(biome==="SNOWFIELD"||biome==="TAIGA"){type="pine";leaf="pineleaf";height=4+(hash%3);}
   else if(biome==="DESERT"){type="cactus";height=2+(hash%3);}
   else if(biome==="SWAMPLAND"){type="mangrove";height=3+(hash%3);}
   else if(biome==="DENSE FOREST"&&hash%4===0){type="birch";}
   else if(biome==="PLAINS"&&hash%5===0){type="palm";leaf="palmleaf";}
   for(let y=0;y<height;y++)blocks.push({x:wx,z:wz,y:y+.5,kind:type});
   const trunkCollider={x:wx,z:wz,hx:.34,hz:.34,elevation:0,height,shape:"world-tree"};obstacles.push(trunkCollider);chunkObstacles.push(trunkCollider);
   if(type==="cactus"){continue;}
   if(type==="pine"){
    for(let layer=0;layer<4;layer++){const radius=2-layer*.45,yy=height-1+layer;for(let ox=-2;ox<=2;ox++)for(let oz=-2;oz<=2;oz++)if(Math.abs(ox)+Math.abs(oz)<=radius+1&&worldHash(wx+ox*3,wz+oz*5+yy)%5!==0)blocks.push({x:wx+ox,z:wz+oz,y:yy+.5,kind:leaf});}
   }else if(type==="palm"){
    for(let ox=-2;ox<=2;ox++)for(let oz=-2;oz<=2;oz++)if(Math.abs(ox)+Math.abs(oz)<=3)blocks.push({x:wx+ox,z:wz+oz,y:height+.5-Math.floor((Math.abs(ox)+Math.abs(oz))/2),kind:leaf});
   }else{
    const crown=type==="mangrove"?2:1;for(let ox=-crown;ox<=crown;ox++)for(let oz=-crown;oz<=crown;oz++)for(let oy=height-1;oy<=height+1;oy++)if(Math.abs(ox)+Math.abs(oz)<=crown+1&&worldHash(wx+ox,wz+oz+oy)%4!==0)blocks.push({x:wx+ox,z:wz+oz,y:oy+.5,kind:leaf});
   }
  }else if(r>950&&r<978){
   const rockKind=biome==="DESERT"?"sandstone":biome==="SNOWFIELD"?"ice":biome==="RED CANYON"?"redrock":"stone",rockH=1+(hash%3);
   for(let y=0;y<rockH;y++)blocks.push({x:wx,z:wz,y:y+.5,kind:rockKind});
   const rockCollider={x:wx,z:wz,hx:.5,hz:.5,elevation:0,height:rockH,shape:"world-rock"};obstacles.push(rockCollider);chunkObstacles.push(rockCollider);
  }else if(r>985&&r<991){blocks.push({x:wx,z:wz,y:.5,kind:"crystal"});}
  else if((biome==="PLAINS"||biome==="DENSE FOREST")&&r>991){blocks.push({x:wx,z:wz,y:.5,kind:"flower"});}
 }
 // Seeded walk-in cave chambers appear in selected chunks. The entrance is open at the front,
 // with a dark interior, rock walls, and mineable ore veins along the sides.
 const caveRoll=worldHash(cx*31+407,cz*29-113)%5;
 if(caveRoll===0){
  const ox=8,oz=8;
  const caveMat=new THREE.MeshStandardMaterial({color:0x252c36,roughness:1});
  const caveFloor=new THREE.Mesh(new THREE.BoxGeometry(5.8,.35,10),new THREE.MeshStandardMaterial({color:0x3d4148,roughness:1}));caveFloor.position.set(ox,-.08,oz+3.8);group.add(caveFloor);
  const roof=new THREE.Mesh(new THREE.BoxGeometry(5.8,.65,10),caveMat);roof.position.set(ox,3.55,oz+3.8);group.add(roof);
  for(const side of [-1,1]){const wall=new THREE.Mesh(new THREE.BoxGeometry(.65,3.5,10),caveMat);wall.position.set(ox+side*2.58,1.55,oz+3.8);group.add(wall);const wallObs={x:cx*16+ox+side*2.58,z:cz*16+oz+3.8,hx:.34,hz:5,elevation:0,height:3.35,shape:"world-cave-wall"};obstacles.push(wallObs);chunkObstacles.push(wallObs);}
  const back=new THREE.Mesh(new THREE.BoxGeometry(5.8,3.5,.65),caveMat);back.position.set(ox,1.55,oz+8.55);group.add(back);const backObs={x:cx*16+ox,z:cz*16+oz+8.55,hx:2.9,hz:.34,elevation:0,height:3.35,shape:"world-cave-wall"};obstacles.push(backObs);chunkObstacles.push(backObs);
  // Entrance arch blocks and visible ore clusters deeper in the chamber.
  for(let y=0;y<3;y++){blocks.push({x:cx*16+ox-2.5,z:cz*16+oz,y:y+.5,kind:"stone"},{x:cx*16+ox+2.5,z:cz*16+oz,y:y+.5,kind:"stone"});}
  for(let x=-2;x<=2;x++)blocks.push({x:cx*16+ox+x,z:cz*16+oz,y:3.5,kind:"stone"});
  for(let k=0;k<5;k++){const xx=ox+(k%2?2.1:-2.1),zz=oz+2.2+Math.floor(k/2)*1.6;const ore=k%3===0?"iron_ore":k%3===1?"coal_ore":"copper_ore";blocks.push({x:cx*16+xx,z:cz*16+zz,y:1.4+(k%2)*.8,kind:ore});}
 }
 const kinds=[...new Set(blocks.map(b=>b.kind))];
 for(const kind of kinds){const list=blocks.filter(b=>b.kind===kind);if(!list.length)continue;const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),worldBlockMaterial(kind),list.length);mesh.userData.blockKinds=list.map(()=>kind);mesh.userData.biome=biome;const dummy=new THREE.Object3D();list.forEach((b,i)=>{dummy.position.set(b.x-cx*16,b.y,b.z-cz*16);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.instanceMatrix.needsUpdate=true;group.add(mesh);}
 worldChunks.set(key,{group,cx,cz,biome,obstacles:chunkObstacles});
}
function updateWorldChunks(){if(mode!=="world"||!player)return;const cx=Math.floor(player.position.x/16),cz=Math.floor(player.position.z/16);for(let x=cx-2;x<=cx+2;x++)for(let z=cz-2;z<=cz+2;z++)generateWorldChunk(x,z);const here=worldChunks.get(worldChunkKey(cx,cz));if(here&&worldBiomeLabel!==here.biome){worldBiomeLabel=here.biome;if(!worldExpedition.biomes.includes(here.biome)){worldExpedition.biomes.push(here.biome);worldExpeditionChanged();}worldSaveMaterials();feed(`BIOME DISCOVERED · ${here.biome}`);}for(const [key,chunk] of worldChunks){if(Math.abs(chunk.cx-cx)>3||Math.abs(chunk.cz-cz)>3){scene.remove(chunk.group);chunk.group.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material&&!Array.isArray(o.material))o.material.dispose();});for(const obstacle of chunk.obstacles||[]){const i=obstacles.indexOf(obstacle);if(i>=0)obstacles.splice(i,1);}worldChunks.delete(key);}}}
function worldMineOrBuild(build=false){
 if(mode!=="world"||!camera||!player)return false;
 raycaster.setFromCamera(new THREE.Vector2(0,0),camera);
 const hits=raycaster.intersectObjects([...worldChunks.values()].map(c=>c.group).concat(worldBlockMeshes),true);
 const hit=hits.find(h=>h.distance<6&&((h.object.isInstancedMesh&&h.instanceId!==undefined)||worldBlockMeshes.includes(h.object)));
 if(!hit){if(build)feed("AIM AT A BLOCK FACE TO PLACE");return false;}
 const mesh=hit.object,block=mesh.userData.blockKinds?.[hit.instanceId]||mesh.userData.worldKind||"oak";
 if(build){
  const resource=worldSelectedBuild==="table"?"table":(worldSelectedBuild==="stone"?"stone":worldSelectedBuild==="dirt"?"dirt":worldSelectedBuild==="sand"?"sand":"wood");
  if(resource==="table"){if(!worldTools.craftingTable){feed("CRAFT A TABLE FIRST");return false;}if(worldTools.craftingTable<1){feed("NO CRAFTING TABLE AVAILABLE");return false;}}else if((worldMaterials[resource]||0)<1){feed(`NEED ${resource.toUpperCase()} · MINE MORE FIRST`);return false;}
  const normal=hit.face?.normal?.clone()||new THREE.Vector3(0,1,0);const pos=hit.point.clone().addScaledVector(normal,.52),x=Math.floor(pos.x)+.5,y=Math.floor(pos.y)+.5,z=Math.floor(pos.z)+.5;
  if(Math.hypot(x-player.position.x,z-player.position.z)<1.15){feed("TOO CLOSE TO PLACE A BLOCK");return false;}
  if(resource!=="table")worldMaterials[resource]--;const color={wood:0x8b5a2b,stone:0x858b91,dirt:0x79553a,sand:0xc6a66a,table:0x9a6738}[resource];
  const cube=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),worldBlockMaterial(resource==="wood"?"oak":resource));cube.material.color.setHex(color);cube.position.set(x,y,z);cube.userData.worldKind=resource;scene.add(cube);obstacles.push({x,z,hx:.5,hz:.5,elevation:y-.5,height:1,shape:"world-block",mesh:cube});worldBlockMeshes.push(cube);worldPlacedBlocks.push({x,y,z,kind:resource});feed(`${resource.toUpperCase()} BLOCK PLACED`);
 }else{
  if(mesh.isInstancedMesh){const dummy=new THREE.Object3D();dummy.position.set(0,-10000,0);dummy.scale.setScalar(0);dummy.updateMatrix();mesh.setMatrixAt(hit.instanceId,dummy.matrix);mesh.instanceMatrix.needsUpdate=true;mesh.userData.blockKinds[hit.instanceId]="mined";if(hit.point.y<1.15){const bx=Math.floor(hit.point.x)+.5,bz=Math.floor(hit.point.z)+.5;for(let oi=obstacles.length-1;oi>=0;oi--){const ob=obstacles[oi];if((ob.shape==="world-tree"||ob.shape==="world-rock")&&Math.abs(ob.x-bx)<.55&&Math.abs(ob.z-bz)<.55){obstacles.splice(oi,1);for(const chunk of worldChunks.values()){const ci=chunk.obstacles?.indexOf(ob)??-1;if(ci>=0)chunk.obstacles.splice(ci,1);}}}}}
  else{scene.remove(mesh);worldBlockMeshes=worldBlockMeshes.filter(o=>o!==mesh);worldPlacedBlocks=worldPlacedBlocks.filter(b=>Math.hypot(b.x-mesh.position.x,b.y-mesh.position.y,b.z-mesh.position.z)>.01);const index=obstacles.findIndex(o=>o.mesh===mesh);if(index>=0)obstacles.splice(index,1);}
  if(["oak","birch","pine","palm","mangrove","leaf","pineleaf","palmleaf","cactus"].includes(block))worldMaterials.wood=(worldMaterials.wood||0)+(worldTools.axe?2:1);
  else if(block==="sandstone")worldMaterials.sand=(worldMaterials.sand||0)+1;
  else if(block==="crystal")worldMaterials.crystal=(worldMaterials.crystal||0)+1;
  else if(block==="coal_ore")worldMaterials.coal=(worldMaterials.coal||0)+(worldTools.pickaxe?2:1);
  else if(block==="iron_ore")worldMaterials.iron=(worldMaterials.iron||0)+(worldTools.pickaxe?2:1);
  else if(block==="copper_ore")worldMaterials.copper=(worldMaterials.copper||0)+(worldTools.pickaxe?2:1);
  else if(block==="flower"){worldMaterials.dirt=(worldMaterials.dirt||0)+1;}
  else if(block==="ice"||block==="redrock"||block==="stone")worldMaterials.stone=(worldMaterials.stone||0)+1;
  else if(block==="dirt")worldMaterials.dirt=(worldMaterials.dirt||0)+1;
  worldExpedition.mined=Math.min(999,worldExpedition.mined+1);feed(`+1 ${block.toUpperCase()} · COLLECTED`);
 }
 worldSaveMaterials();return true;
}
function worldMineInterval(){return worldTools.pickaxe ? .2 : worldTools.axe ? .27 : .42;}
function worldCollectKind(kind){
 if(["oak","birch","pine","palm","mangrove","leaf","pineleaf","palmleaf","cactus"].includes(kind))worldMaterials.wood=(worldMaterials.wood||0)+(worldTools.axe?2:1);
 else if(kind==="coal_ore")worldMaterials.coal=(worldMaterials.coal||0)+1;
 else if(kind==="iron_ore")worldMaterials.iron=(worldMaterials.iron||0)+1;
 else if(kind==="copper_ore")worldMaterials.copper=(worldMaterials.copper||0)+1;
 else if(kind==="crystal")worldMaterials.crystal=(worldMaterials.crystal||0)+1;
 else if(["stone","sandstone","ice","redrock"].includes(kind))worldMaterials.stone=(worldMaterials.stone||0)+1;
 else if(kind==="flower")worldMaterials.dirt=(worldMaterials.dirt||0)+1;
}
function worldFriendlyMine(bot){
 const p=bot.group.position;let chosen=null,best=3.1;
 for(const chunk of worldChunks.values()){
  if(Math.abs(chunk.cx*16+8-p.x)>25||Math.abs(chunk.cz*16+8-p.z)>25)continue;
  chunk.group.traverse(obj=>{if(!obj.isInstancedMesh||!obj.userData.blockKinds)return;const dummy=new THREE.Object3D();for(let i=0;i<obj.count;i++){const kind=obj.userData.blockKinds[i];if(!kind||kind==="mined"||!["oak","birch","pine","palm","mangrove","cactus","stone","sandstone","ice","redrock","coal_ore","iron_ore","copper_ore","crystal"].includes(kind))continue;obj.getMatrixAt(i,dummy.matrix);dummy.matrix.decompose(dummy.position,dummy.quaternion,dummy.scale);const wp=obj.localToWorld(dummy.position.clone());const d=Math.hypot(wp.x-p.x,wp.z-p.z);if(d<best&&Math.abs(wp.y-1.1)<2.8){best=d;chosen={obj,index:i,kind,worldPos:wp.clone()};}}});
 }
 if(!chosen)return false;const dummy=new THREE.Object3D();dummy.position.set(0,-10000,0);dummy.scale.setScalar(0);dummy.updateMatrix();chosen.obj.setMatrixAt(chosen.index,dummy.matrix);chosen.obj.instanceMatrix.needsUpdate=true;chosen.obj.userData.blockKinds[chosen.index]="mined";if(chosen.worldPos.y<1.15){for(let oi=obstacles.length-1;oi>=0;oi--){const ob=obstacles[oi];if((ob.shape==="world-tree"||ob.shape==="world-rock")&&Math.abs(ob.x-(Math.floor(chosen.worldPos.x)+.5))<.55&&Math.abs(ob.z-(Math.floor(chosen.worldPos.z)+.5))<.55){obstacles.splice(oi,1);for(const chunk of worldChunks.values()){const ci=chunk.obstacles?.indexOf(ob)??-1;if(ci>=0)chunk.obstacles.splice(ci,1);}}}}worldCollectKind(chosen.kind);worldSaveMaterials();bot.mineAnim=.55;feed(`FRIENDLY BOT MINED ${chosen.kind.replace("_ore"," ORE").toUpperCase()}`);return true;
}
function updateFriendlyWorldBot(bot,dt,nowMs){
 if(!bot.alive)return;bot.mineTimer=(bot.mineTimer||0)-dt;bot.wanderTimer=(bot.wanderTimer||0)-dt;
 if(bot.wanderTimer<=0||!bot.wanderTarget){bot.wanderTimer=3+Math.random()*4;bot.wanderTarget={x:bot.group.position.x+(Math.random()-.5)*10,z:bot.group.position.z+(Math.random()-.5)*10};}
 const p=bot.group.position,dx=bot.wanderTarget.x-p.x,dz=bot.wanderTarget.z-p.z,d=Math.hypot(dx,dz);
 if(d>.65){const dir=new THREE.Vector3(dx/d,0,dz/d);moveWithCollision(bot.group,dir.x*1.65*dt,dir.z*1.65*dt,BOT_RADIUS);bot.group.lookAt(bot.wanderTarget.x,p.y,bot.wanderTarget.z);bot.step+=dt*6;bot.limbs.forEach((limb,i)=>limb.rotation.x=Math.sin(bot.step+(i%2)*Math.PI)*.32);}
 else{bot.limbs.forEach(limb=>limb.rotation.x=0);}
 if(bot.mineTimer<=0){if(worldFriendlyMine(bot)){bot.mineTimer=2.8+Math.random()*2.5;}else bot.mineTimer=1.1;}
 if(bot.mineAnim>0){bot.mineAnim=Math.max(0,bot.mineAnim-dt);bot.torso.rotation.x=.12*Math.sin(nowMs*.03);}else bot.torso.rotation.x=0;
 bot.phase+=dt;
}
function spawnFriendlyWorldBots(count=5){
 for(let i=0;i<count;i++){
  const c=makeCharacter([0x62ffb6,0x70faff,0xa4ff83][i%3],true);let x=(player?.position.x||0)+(Math.random()-.5)*22,z=(player?.position.z||0)+(Math.random()-.5)*22;
  if(!botSpawnIsClear(x,z)){x=(player?.position.x||0)+i*2.2+4;z=(player?.position.z||0)+4;}
  c.group.position.set(x,0,z);const plate=makeNameplate("Friendly Bot");plate.ctx.clearRect(0,0,plate.canvas.width,plate.canvas.height);plate.ctx.fillStyle="rgba(4,20,18,.86)";plate.ctx.strokeStyle="#62ffb6";plate.ctx.lineWidth=5;plate.ctx.beginPath();plate.ctx.roundRect(5,5,502,118,18);plate.ctx.fill();plate.ctx.stroke();plate.ctx.font="bold 43px Arial";plate.ctx.textAlign="center";plate.ctx.textBaseline="middle";plate.ctx.fillStyle="#dffff1";plate.ctx.fillText("Friendly Bot",256,66);plate.texture.needsUpdate=true;c.group.add(plate.sprite);scene.add(c.group);
  bots.push({...c,hp:999,alive:true,friendly:true,name:"Friendly Bot",phase:Math.random()*5,step:Math.random()*6,vy:0,radius:BOT_RADIUS,mineTimer:1+Math.random()*3,wanderTimer:0,wanderTarget:null,mineAnim:0,lastSafePosition:{x,y:0,z}});
 }
}
function ensureWorldCraftingUI(){
 if($("worldCraftingPanel"))return;
 const expedition=document.createElement("div");expedition.id="worldExpeditionPanel";expedition.style.cssText="margin:14px 0;padding:12px;border:1px solid rgba(98,255,182,.4);border-radius:12px;background:rgba(35,90,72,.18)";expedition.innerHTML='<h3 style="margin:0 0 8px;color:#62ffb6">WORLD EXPEDITION</h3><p style="margin:0 0 8px;color:#a9c4d5;font-size:12px">Mine, explore, and craft to earn a bonus.</p><div id="worldExpeditionProgress" style="display:grid;gap:6px;font-size:12px"></div><button id="worldExpeditionClaim" style="width:100%;margin-top:10px;padding:10px" disabled>EXPEDITION IN PROGRESS</button>';
 const panel=document.createElement("div");panel.id="worldCraftingPanel";panel.className="hidden";panel.style.cssText="position:fixed;z-index:10020;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,92vw);max-height:80vh;overflow:auto;padding:22px;border:1px solid rgba(84,246,255,.55);border-radius:18px;background:rgba(5,12,25,.97);color:#eafcff;box-shadow:0 0 45px #000;display:none";
 panel.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 style="margin:0;color:#54f6ff">SURVIVAL CRAFTING</h2><button id="worldCraftClose">✕</button></div><p style="color:#a9c4d5">Crafting table unlocks tools. Tools make gathering faster.</p><div id="worldCraftResources" style="font-size:12px;line-height:1.8;margin:12px 0"></div><div id="worldCraftRecipes" style="display:grid;gap:8px"></div>';
 panel.append(expedition);document.body.append(panel);expedition.querySelector("#worldExpeditionClaim").onclick=claimWorldExpedition;panel.querySelector("#worldCraftClose").onclick=()=>{panel.classList.add("hidden");panel.style.display="none";worldCraftingOpen=false;};
 const recipes=[{id:"craftingTable",name:"CRAFTING TABLE",cost:{wood:4},desc:"Unlocks tool crafting"},{id:"axe",name:"STONE AXE",cost:{wood:3,stone:2},desc:"Double wood drops · faster mining"},{id:"pickaxe",name:"STONE PICKAXE",cost:{wood:3,stone:3},desc:"Double ore drops · faster mining"}];
 for(const r of recipes){const b=document.createElement("button");b.textContent=`${r.name} · ${Object.entries(r.cost).map(([k,v])=>`${v} ${k}`).join(" + ")}\n${r.desc}`;b.style.cssText="white-space:pre-line;text-align:left;padding:12px;border:1px solid #31576c;border-radius:10px;background:#10283a;color:#eafcff;cursor:pointer";b.onclick=()=>worldCraftItem(r.id);panel.querySelector("#worldCraftRecipes").append(b);}
}
function worldCraftItem(id){
 const recipes={craftingTable:{wood:4},axe:{wood:3,stone:2},pickaxe:{wood:3,stone:3}},cost=recipes[id];if(!cost)return;
 if(id!=="craftingTable"&&!worldTools.craftingTable){feed("CRAFT A CRAFTING TABLE FIRST");return;}
 if(id==="craftingTable"&&worldTools.craftingTable){feed("YOU ALREADY OWN A CRAFTING TABLE");return;}
 for(const [k,v] of Object.entries(cost))if((worldMaterials[k]||0)<v){feed(`NOT ENOUGH ${k.toUpperCase()}`);return;}
 for(const [k,v] of Object.entries(cost))worldMaterials[k]-=v;
 if(id==="craftingTable")worldTools.craftingTable=1;else worldTools[id]=true;
 if(id==="axe"||id==="pickaxe")worldExpedition.crafted=Math.max(worldExpedition.crafted,1);worldSaveMaterials();feed(`${id.toUpperCase()} CRAFTED`);refreshWorldCraftingUI();
}
function refreshWorldCraftingUI(){refreshWorldExpeditionUI();const panel=$("worldCraftingPanel");if(!panel)return;const r=$("worldCraftResources");if(r)r.textContent=`WOOD ${worldMaterials.wood||0} · STONE ${worldMaterials.stone||0} · COAL ${worldMaterials.coal||0} · IRON ${worldMaterials.iron||0} · COPPER ${worldMaterials.copper||0}\nTABLE ${worldTools.craftingTable?"OWNED":"NOT CRAFTED"} · AXE ${worldTools.axe?"OWNED":"NO"} · PICKAXE ${worldTools.pickaxe?"OWNED":"NO"}`;}
function toggleWorldCrafting(){ensureWorldCraftingUI();worldCraftingOpen=!worldCraftingOpen;const panel=$("worldCraftingPanel");panel.classList.toggle("hidden",!worldCraftingOpen);panel.style.display=worldCraftingOpen?"block":"none";if(worldCraftingOpen)refreshWorldCraftingUI();}

function buildWorldMode(){
 feed(`WORLD MODE · SEED ${worldSeed} · HOLD LEFT CLICK TO MINE · RIGHT CLICK TO PLACE`);
 scene.background=new THREE.Color(0x87bde8);scene.fog=new THREE.Fog(0x87bde8,90,230);
 const sun=new THREE.DirectionalLight(0xfff2d1,2.1);sun.position.set(30,70,20);scene.add(sun);const ambient=new THREE.HemisphereLight(0xc9e7ff,0x4d673b,1.8);scene.add(ambient);
 if(player?.userData?.gun)player.userData.gun.visible=false;
 worldChunks.clear();updateWorldChunks();
 for(const b of worldPlacedBlocks){const kind=b.kind||"wood",cube=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),worldBlockMaterial(kind==="wood"?"oak":kind));cube.position.set(b.x,b.y,b.z);cube.userData.worldKind=kind;scene.add(cube);worldBlockMeshes.push(cube);obstacles.push({x:cube.position.x,z:cube.position.z,hx:.5,hz:.5,elevation:cube.position.y-.5,height:1,shape:"world-block",mesh:cube});}
 spawnFriendlyWorldBots(5);ensureWorldCraftingUI();worldSaveMaterials();
}

function buildPotatoMode(){
  // Ultra-low-cost maze: flat materials, one instanced wall draw call, no decorative meshes.
  scene.background=new THREE.Color(0x171923);
  scene.fog=null;
  const floorMat=new THREE.MeshBasicMaterial({color:0x343844});
  const wallMat=new THREE.MeshBasicMaterial({color:0x626a78});
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(116,100),floorMat);
  floor.rotation.x=-Math.PI/2;floor.position.y=.006;scene.add(floor);
  const map=[
    "###################","#.....#...........#","#.##..#.###.###...#","#..#..#...#...#...#",
    "##.#.####.#.#.#.###","#..#......#.#.....#","#.########.#.##...#","#........#.#......#",
    "#.######.#.#####..#","#......#.#.....#..#","####.#.#.#####.#..#","#....#.......#....#",
    "#.##########.###..#","#..............#..#","###################"
  ];
  const cell=5.8,offsetX=-(map[0].length*cell)/2,offsetZ=-(map.length*cell)/2;
  potatoGrid=map;potatoCell=cell;potatoOffsetX=offsetX;potatoOffsetZ=offsetZ;
  let wallCount=0;for(const row of map)for(const ch of row)if(ch==="#")wallCount++;
  const walls=new THREE.InstancedMesh(new THREE.BoxGeometry(cell,5.2,cell),wallMat,wallCount);
  walls.frustumCulled=false;
  const dummy=new THREE.Object3D();let index=0;
  for(let rz=0;rz<map.length;rz++)for(let cx=0;cx<map[rz].length;cx++)if(map[rz][cx]==="#"){
    const x=offsetX+cx*cell+cell/2,z=offsetZ+rz*cell+cell/2;
    dummy.position.set(x,2.6,z);dummy.updateMatrix();walls.setMatrixAt(index++,dummy.matrix);
    obstacles.push({x,z,hx:cell/2,hz:cell/2,height:5.2,elevation:0,mesh:walls,kind:"potato-wall",shape:"box"});
  }
  walls.instanceMatrix.needsUpdate=true;scene.add(walls);
  player.position.set(offsetX+cell*1.5,0,offsetZ+cell*1.5);yaw=0;pitch=0;
  feed("POTATO MODE · LOW-POWER CLASSIC FPS · FIND THE BOTS AND SURVIVE");
}

function buildPotatoArena(){
  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(75,Math.max(1,innerWidth)/Math.max(1,innerHeight),.1,180);
  renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:"low-power",alpha:false,stencil:false,depth:true,preserveDrawingBuffer:false});
  renderer.setPixelRatio(.5);renderer.setSize(Math.max(1,innerWidth),Math.max(1,innerHeight));renderer.shadowMap.enabled=false;
  renderer.toneMapping=THREE.NoToneMapping;
  if("outputColorSpace" in renderer)renderer.outputColorSpace=THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);Object.assign(renderer.domElement.style,{position:"fixed",inset:"0",zIndex:"0",imageRendering:"pixelated"});
  scene.add(new THREE.HemisphereLight(0xffffff,0x555566,1.25));
  player=new THREE.Group();scene.add(player);player.position.set(0,0,8);player.userData.vy=0;player.userData.slideUntil=0;player.userData.slideCooldown=0;player.userData.slideStartedAt=0;player.userData.slideDir=new THREE.Vector3(0,0,-1);player.userData.slideMomentum=0;
  camera.position.set(0,1.7,0);player.add(camera);
  const gun=new THREE.Group(),gunMat=new THREE.MeshBasicMaterial({color:0x8994a5});
  const body=new THREE.Mesh(new THREE.BoxGeometry(.22,.18,.58),gunMat);body.position.set(.28,-.25,-.52);gun.add(body);
  const barrel=new THREE.Mesh(new THREE.BoxGeometry(.09,.09,.34),new THREE.MeshBasicMaterial({color:0x3d4654}));barrel.position.set(.28,-.19,-.91);gun.add(barrel);
  gun.userData.barrel=barrel;gun.userData.weaponMat=gunMat;camera.add(gun);player.userData.gun=gun;
  obstacles=[];buildPotatoMode();spawnBots(3);clock=new THREE.Clock();cameraShake=0;gunKick=0;
  updateWalletUI();
}

function buildArena(){
  if(mode==="potato"){buildPotatoArena();return;}
  const theme={...selectedArena.theme,...((({background,floor,grid,wall,accent})=>({background,floor,grid,wall,accent}))(UI_THEMES[activeTheme]))};
  scene=new THREE.Scene();scene.background=new THREE.Color(theme.background);scene.fog=new THREE.Fog(theme.background,48,128);
  camera=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,.1,320);camera.position.set(0,1.7,0);
  const compactDevice=matchMedia("(max-width: 800px), (pointer: coarse)").matches;
  const safeDpr=Math.min(window.devicePixelRatio||1,compactDevice?1.25:1.6);
  renderer=new THREE.WebGLRenderer({antialias:!compactDevice,powerPreference:"default",alpha:false,stencil:false,depth:true});
  renderer.setPixelRatio(safeDpr*(mode==="potato"?.68:1));renderer.setSize(Math.max(1,innerWidth),Math.max(1,innerHeight));renderer.shadowMap.enabled=mode!=="potato"&&!compactDevice&&graphicsPreset==="high";renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
  if("outputColorSpace" in renderer)renderer.outputColorSpace=THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);Object.assign(renderer.domElement.style,{position:"fixed",inset:"0",zIndex:"0"});
  scene.add(new THREE.HemisphereLight(0x8bdfff,0x18213b,2.1));
  const light=new THREE.DirectionalLight(0xffffff,2.4);light.position.set(8,18,6);light.castShadow=true;light.shadow.mapSize.set(compactDevice?512:2048,compactDevice?512:2048);light.shadow.camera.near=.5;light.shadow.camera.far=90;light.shadow.camera.left=-62;light.shadow.camera.right=62;light.shadow.camera.top=62;light.shadow.camera.bottom=-62;light.shadow.bias=-.00018;scene.add(light);applyGraphicsPreset(graphicsPreset);
  if(mode!=="world"){const floor=new THREE.Mesh(new THREE.PlaneGeometry(116,116),mat(theme.floor));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;floor.userData.themeFloor=true;scene.add(floor);const grid=new THREE.GridHelper(116,116,theme.grid,0x233a50);grid.position.y=.015;grid.userData.themeGrid=true;scene.add(grid);}
  obstacles=[];if(mode!=="world"){addArenaBoundaries();addArenaLayoutObstacles();addArenaSpawners();}
  if(mode!=="world"){const glowMat=new THREE.MeshBasicMaterial({color:theme.accent});
  const edgeBars=[
    [0,.065,-56.4,114,.07,.16],[0,.065,56.4,114,.07,.16],[-56.4,.065,0,.16,.07,114],[56.4,.065,0,.16,.07,114]
  ];
  edgeBars.forEach(([x,y,z,sx,sy,sz])=>{const bar=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),glowMat);bar.position.set(x,y,z);scene.add(bar);});
  const pad=new THREE.Mesh(new THREE.CylinderGeometry(2.5,2.5,.12,40),new THREE.MeshStandardMaterial({color:theme.wall,emissive:theme.accent,emissiveIntensity:.55,metalness:.55,roughness:.3}));pad.position.set(0,.08,0);scene.add(pad);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(3.05,.055,8,64),new THREE.MeshBasicMaterial({color:theme.accent}));ring.rotation.x=Math.PI/2;ring.position.y=.16;scene.add(ring);
  for(const [x,z] of [[-48,-48],[48,-48],[-48,48],[48,48]]){
    const pylon=new THREE.Mesh(new THREE.CylinderGeometry(.55,.9,18,10),mat(theme.wall,theme.accent,.34,.52));pylon.position.set(x,9,z);pylon.castShadow=true;scene.add(pylon);
    const beacon=new THREE.PointLight(theme.accent,3,38);beacon.position.set(x,17.2,z);scene.add(beacon);
    const halo=new THREE.Mesh(new THREE.TorusGeometry(1.45,.1,8,36),new THREE.MeshBasicMaterial({color:theme.accent}));halo.rotation.x=Math.PI/2;halo.position.set(x,17.6,z);scene.add(halo);
  }}
  // Overhead trusses and suspended skyways removed: they intersected arena props
  // and reduced sightlines. Keep the arena ceiling clear for every preset.
  player=new THREE.Group();scene.add(player);player.position.set(0,0,8);player.userData.vy=0;player.userData.slideUntil=0;player.userData.slideCooldown=0;player.userData.slideStartedAt=0;player.userData.slideDir=new THREE.Vector3(0,0,-1);player.userData.slideMomentum=0;
  if(activeMinigame==="parkour-run"){
    // Start on the ground, facing the first platform. The course runs forward (-Z).
    player.position.set(0,0,12);yaw=0;pitch=-.035;buildParkourCheckpoints();
  }else clearParkourCheckpoints();
  const gun=new THREE.Group(),gunMat=mat(theme.accent,theme.accent,.28,.68),gunDark=mat(0x1a2638,0x07111e,.32,.78),gunSteel=mat(0x53677f,0x101c2c,.24,.82),gunGlow=new THREE.MeshStandardMaterial({color:theme.accent,emissive:theme.accent,emissiveIntensity:1.4,metalness:.35,roughness:.22});
  const gunPart=(geometry,material,x,y,z,rx=0,ry=0,rz=0)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);mesh.castShadow=true;mesh.receiveShadow=true;gun.add(mesh);return mesh;};
  // A shaped, bevelled receiver replaces the old plain rectangular gun block.
  const receiverShape=new THREE.Shape();receiverShape.moveTo(-.15,-.105);receiverShape.lineTo(-.105,-.155);receiverShape.lineTo(.095,-.155);receiverShape.lineTo(.17,-.09);receiverShape.lineTo(.16,.075);receiverShape.lineTo(.105,.13);receiverShape.lineTo(-.105,.13);receiverShape.lineTo(-.17,.07);receiverShape.closePath();
  const receiverGeo=new THREE.ExtrudeGeometry(receiverShape,{depth:.43,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.018,bevelThickness:.018});receiverGeo.computeVertexNormals();
  gunPart(receiverGeo,gunDark,.28,-.25,-.58);
  // Tapered handguard, steel barrel and a machined muzzle brake.
  gunPart(new THREE.CylinderGeometry(.095,.115,.42,12,1),gunSteel,.28,-.22,-.91,Math.PI/2);
  const barrel=gunPart(new THREE.CylinderGeometry(.043,.052,.52,16),gunMat,.28,-.22,-1.22,Math.PI/2);
  gunPart(new THREE.CylinderGeometry(.072,.055,.105,16),gunSteel,.28,-.22,-1.52,Math.PI/2);
  for(let i=0;i<5;i++)gunPart(new THREE.BoxGeometry(.012,.075,.018),gunDark,.28+(i-2)*.027,-.22,-1.52,0,0,0);
  // Angled stock and ergonomic pistol grip, both with bevelled silhouettes.
  const stockShape=new THREE.Shape();stockShape.moveTo(-.085,-.055);stockShape.lineTo(.07,-.055);stockShape.lineTo(.12,.035);stockShape.lineTo(.095,.105);stockShape.lineTo(-.07,.095);stockShape.closePath();
  const stockGeo=new THREE.ExtrudeGeometry(stockShape,{depth:.18,bevelEnabled:true,bevelSegments:2,bevelSize:.012,bevelThickness:.012});
  gunPart(stockGeo,gunDark,.28,-.22,-.12);
  const gripShape=new THREE.Shape();gripShape.moveTo(-.07,.11);gripShape.lineTo(.07,.11);gripShape.lineTo(.055,-.13);gripShape.lineTo(-.045,-.17);gripShape.closePath();
  const gripGeo=new THREE.ExtrudeGeometry(gripShape,{depth:.12,bevelEnabled:true,bevelSegments:2,bevelSize:.01,bevelThickness:.01});
  gunPart(gripGeo,gunDark,.28,-.48,-.31,-.16);
  gunPart(new THREE.BoxGeometry(.17,.055,.32),gunSteel,.28,-.105,-.82);
  gunPart(new THREE.BoxGeometry(.13,.035,.42),gunDark,.28,-.045,-.94);
  // Top optic, side rails, energy cell and small machined fasteners.
  gunPart(new THREE.CylinderGeometry(.055,.06,.15,12),gunDark,.28,-.025,-.69,Math.PI/2);
  gunPart(new THREE.CylinderGeometry(.045,.045,.055,16),gunGlow,.28,-.025,-.69,Math.PI/2);
  gunPart(new THREE.BoxGeometry(.12,.07,.2),gunGlow,.28,-.115,-.52);
  gunPart(new THREE.BoxGeometry(.055,.16,.24),gunSteel,.28,-.43,-.49,-.12);
  for(const side of [-1,1]){
    gunPart(new THREE.BoxGeometry(.025,.045,.27),gunSteel,.28+side*.105,-.22,-.91);
    for(let i=0;i<3;i++)gunPart(new THREE.SphereGeometry(.012,8,6),gunGlow,.28+side*.13,-.22,-.45-i*.055);
  }
  const muzzle=new THREE.PointLight(theme.accent,0,4);muzzle.position.set(.28,-.22,-1.57);gun.add(muzzle);gun.userData.muzzle=muzzle;gun.userData.weaponMat=gunMat;gun.userData.barrel=barrel;camera.add(gun);scene.add(camera);player.userData.gun=gun;updateWeaponPresentation();
  clock=new THREE.Clock();cameraShake=0;gunKick=0;
  if(mode==="world"){buildWorldMode();}
  if(mode==="bots"){
    if((selectedArena.botSpawners||[]).length){spawnBots(4);for(const spawner of selectedArena.botSpawners)spawnBots(spawner.count||2,spawner);}
    else spawnBots(6);
  }
  spawnInitialLoot();
  for(const spawner of itemSpawners)spawnPickup(spawner.kind,spawner.x,spawner.z);
  updateWalletUI();
}
function botSpawnIsClear(x,z,ignore=null){
  if(!Number.isFinite(x)||!Number.isFinite(z)||(mode!=="world"&&(Math.abs(x)>ARENA-2||Math.abs(z)>ARENA-2)))return false;
  if(collides(x,z,BOT_RADIUS,0,1.85))return false;
  if(player&&Math.hypot(x-player.position.x,z-player.position.z)<6.5)return false;
  for(const other of bots){
    if(!other.alive||other===ignore)continue;
    if(Math.hypot(x-other.group.position.x,z-other.group.position.z)<BOT_SEPARATION+.55)return false;
  }
  return true;
}
function playBotSpawn(bot){
  if(!bot||!scene)return;
  bot.group.scale.setScalar(.035);
  const fx=new THREE.Group();
  const glow=new THREE.MeshBasicMaterial({color:0x54f6ff,transparent:true,opacity:.72,side:THREE.DoubleSide});
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.62,.045,8,36),glow);ring.rotation.x=Math.PI/2;ring.position.y=.08;fx.add(ring);
  const beamMat=new THREE.MeshBasicMaterial({color:0x54f6ff,transparent:true,opacity:.18,side:THREE.DoubleSide,depthWrite:false});
  const beam=new THREE.Mesh(new THREE.CylinderGeometry(.34,.9,2.15,20,1,true),beamMat);beam.position.y=1.08;fx.add(beam);
  fx.position.set(bot.group.position.x,0,bot.group.position.z);scene.add(fx);
  bot.spawnAnim={elapsed:0,duration:.82,fx,ring,beam,glow,beamMat};
}
function updateBotSpawn(bot,dt){
  const a=bot.spawnAnim;if(!a)return;
  a.elapsed+=dt;const t=THREE.MathUtils.clamp(a.elapsed/a.duration,0,1),ease=1-Math.pow(1-t,3);
  bot.group.scale.setScalar(.035+.965*ease);
  a.ring.scale.setScalar(.55+t*1.65);a.ring.material.opacity=.78*(1-t);
  a.beam.scale.y=Math.max(.001,1-t*.82);a.beam.material.opacity=.2*(1-t);
  if(t>=1){bot.group.scale.setScalar(1);scene.remove(a.fx);disposeThreeObject(a.fx);bot.spawnAnim=null;}
}
function clearBotSpawn(bot){if(bot?.spawnAnim?.fx){scene?.remove(bot.spawnAnim.fx);disposeThreeObject(bot.spawnAnim.fx);bot.spawnAnim=null;}if(bot?.group)bot.group.scale.setScalar(1);}
function spawnBots(n=1,origin=null){
  for(let i=0;i<n&&bots.length<24;i++){
    const c=makeCharacter([0xff4eaa,0xffb347,0x9d78ff,0x62ffb6][Math.floor(Math.random()*4)],true);
    let x=0,z=0,placed=false;
    for(let tries=0;tries<90;tries++){
      if(origin){x=origin.x+(Math.random()-.5)*7;z=origin.z+(Math.random()-.5)*7;}
      else if(mode==="world"){x=(player?.position.x||0)+(Math.random()-.5)*90;z=(player?.position.z||0)+(Math.random()-.5)*90;}else if(mode==="potato"){x=(player?.position.x||0)+(Math.random()-.5)*30;z=(player?.position.z||0)+(Math.random()-.5)*30;}else{x=(Math.random()-.5)*100;z=(Math.random()-.5)*100;}
      if(botSpawnIsClear(x,z)){placed=true;break;}
    }
    if(!placed){
      for(let ring=1;ring<=14&&!placed;ring++)for(let spoke=0;spoke<24&&!placed;spoke++){
        const angle=spoke*Math.PI/12;x=Math.cos(angle)*ring*3.1;z=Math.sin(angle)*ring*3.1;
        if(botSpawnIsClear(x,z)){placed=true;break;}
      }
    }
    if(!placed&&origin){
      // Search around the requested spawner, never silently pile failed spawns at world origin.
      for(let ring=1;ring<=22&&!placed;ring++)for(let spoke=0;spoke<32&&!placed;spoke++){
        const angle=spoke*Math.PI/16,radius=ring*1.15;
        x=THREE.MathUtils.clamp(origin.x+Math.cos(angle)*radius,-ARENA+3,ARENA-3);
        z=THREE.MathUtils.clamp(origin.z+Math.sin(angle)*radius,-ARENA+3,ARENA-3);
        if(botSpawnIsClear(x,z)){placed=true;break;}
      }
    }
    if(!placed){disposeThreeObject(c.group);continue;}
    c.group.position.set(x,0,z);scene.add(c.group);
    const bot={...c,hp:3,phase:Math.random()*5,respawnAt:0,step:Math.random()*6,alive:true,vy:0,jumpCooldown:0,stuckTime:0,parkourTarget:null,parkourVisited:[],navSide:Math.random()<.5?-1:1,decisionAt:0,spawnPoint:origin?{x:origin.x,z:origin.z}:null,radius:BOT_RADIUS,lastSafePosition:{x,y:0,z}};bots.push(bot);playBotSpawn(bot);
  }
}
function obstacleContains(o,x,z,r=0){
  const dx=x-o.x,dz=z-o.z,angle=Number(o.rotation)||0,cos=Math.cos(angle),sin=Math.sin(angle);
  const localX=dx*cos-dz*sin,localZ=dx*sin+dz*cos;
  const nearestX=THREE.MathUtils.clamp(localX,-o.hx,o.hx),nearestZ=THREE.MathUtils.clamp(localZ,-o.hz,o.hz);
  return (localX-nearestX)**2+(localZ-nearestZ)**2<r*r||
    (Math.abs(localX)<=o.hx&&Math.abs(localZ)<=o.hz);
}
function getSupportHeight(x,z,feetY,r=PLAYER_RADIUS){
  let support=0;
  for(const o of obstacles){
    if(o.kind==="boundary"||["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape))continue;
    const top=(Number(o.elevation)||0)+(Number(o.height)||5.5);
    if(top<=feetY+.18&&top>=feetY-.22&&obstacleContains(o,x,z,r*.82))support=Math.max(support,top);
  }
  return support;
}
function isPlayerGrounded(){
  const feet=Number(player?.position?.y)||0,vy=Number(player?.userData?.vy)||0;
  return vy<=.05&&(feet<=.035||getSupportHeight(player.position.x,player.position.z,feet,PLAYER_RADIUS)>=feet-.03);
}
function potatoWallCollision(x,z,r){
  if(!potatoGrid)return false;
  const cell=potatoCell, col=Math.floor((x-potatoOffsetX)/cell), row=Math.floor((z-potatoOffsetZ)/cell);
  const reach=Math.ceil(r/cell)+1;
  for(let rz=row-reach;rz<=row+reach;rz++)for(let cx=col-reach;cx<=col+reach;cx++){
    if(rz<0||rz>=potatoGrid.length||cx<0||cx>=potatoGrid[rz].length||potatoGrid[rz][cx]==="#"){
      const left=potatoOffsetX+cx*cell,right=left+cell,top=potatoOffsetZ+rz*cell,bottom=top+cell;
      const nearX=THREE.MathUtils.clamp(x,left,right),nearZ=THREE.MathUtils.clamp(z,top,bottom);
      if((x-nearX)*(x-nearX)+(z-nearZ)*(z-nearZ)<(r+.035)*(r+.035))return true;
    }
  }
  return false;
}
function collides(x,z,r=PLAYER_RADIUS,feetY=0,bodyHeight=1.85){
  if(mode==="potato")return potatoWallCollision(x,z,r);
  if(mode!=="world"&&(Math.abs(x)>ARENA-r||Math.abs(z)>ARENA-r))return true;
  for(const o of obstacles){
    if(["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape))continue;
    const bottom=Number(o.elevation)||0,top=bottom+(Number(o.height)||5.5);
    if(o.kind!=="boundary"&&(feetY>=top-.08||feetY+bodyHeight<=bottom+.02))continue;
    if(obstacleContains(o,x,z,r))return true;
  }
  return false;
}
function canBotOccupy(bot,x,z,r,feetY=bot.group.position.y||0){
  if(collides(x,z,r,feetY,1.85))return false;
  if(player&&Math.abs(feetY-player.position.y)<1.9&&Math.hypot(x-player.position.x,z-player.position.z)<r+PLAYER_RADIUS+.08)return false;
  for(const other of bots){
    if(!other.alive||other===bot)continue;
    const minDistance=(r+(other.radius||BOT_RADIUS))+.14;
    const nextDistance=Math.hypot(x-other.group.position.x,z-other.group.position.z);
    if(nextDistance<minDistance){
      const oldDistance=Math.hypot(bot.group.position.x-other.group.position.x,bot.group.position.z-other.group.position.z);
      if(nextDistance<=oldDistance+.002)return false;
    }
  }
  return true;
}
function moveWithCollision(obj,dx,dz,r,feetYOverride=null){
  const movingBot=bots.find(bot=>bot.alive&&bot.group===obj);
  const feetY=feetYOverride===null?(Number(obj.position.y)||0):feetYOverride;
  const canMove=(x,z)=>movingBot?canBotOccupy(movingBot,x,z,r,feetY):!collides(x,z,r,feetY,1.85);
  const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dz))/.12));
  const sx=dx/steps,sz=dz/steps;
  for(let i=0;i<steps;i++){
    const nx=obj.position.x+sx;if(canMove(nx,obj.position.z))obj.position.x=nx;
    const nz=obj.position.z+sz;if(canMove(obj.position.x,nz))obj.position.z=nz;
  }
}
// Resolve bot bodies against rotated obstacle footprints after every movement pass.
function resolveBotWallPenetration(bot){
  if(!bot?.group?.position)return false;
  const pos=bot.group.position,r=bot.radius||BOT_RADIUS,height=2.02;
  if(mode!=="world"){pos.x=THREE.MathUtils.clamp(pos.x,-ARENA+r,ARENA-r);pos.z=THREE.MathUtils.clamp(pos.z,-ARENA+r,ARENA-r);}
  let changed=false;
  // Multiple passes are important where modular walls meet at corners.
  for(let pass=0;pass<8;pass++){
    let corrected=false;
    for(const o of obstacles){
      if(["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape))continue;
      const bottom=Number(o.elevation)||0,top=bottom+(Number(o.height)||5.5),feet=Number(pos.y)||0;
      // Perimeter boundaries are solid regardless of their omitted height metadata.
      if(o.kind!=="boundary"&&(feet>=top-.08||feet+height<=bottom+.02))continue;
      const dx=pos.x-o.x,dz=pos.z-o.z,a=Number(o.rotation)||0,c=Math.cos(a),sn=Math.sin(a);
      const lx=dx*c-dz*sn,lz=dx*sn+dz*c;
      const hx=Math.max(.01,Number(o.hx)||.01),hz=Math.max(.01,Number(o.hz)||.01);
      const qx=THREE.MathUtils.clamp(lx,-hx,hx),qz=THREE.MathUtils.clamp(lz,-hz,hz);
      let nx=lx-qx,nz=lz-qz,dist=Math.hypot(nx,nz);
      if(dist>=r+.055)continue;
      if(dist<1e-5){
        const px=hx-Math.abs(lx),pz=hz-Math.abs(lz);
        if(px<=pz){nx=lx>=0?1:-1;nz=0;dist=Math.max(px,.001);}
        else{nx=0;nz=lz>=0?1:-1;dist=Math.max(pz,.001);}
      }
      const push=r+.065-dist,wx=(nx/dist)*push,wz=(nz/dist)*push;
      pos.x+=wx*c+wz*sn;pos.z+=-wx*sn+wz*c;corrected=true;changed=true;
    }
    pos.x=THREE.MathUtils.clamp(pos.x,-ARENA+r,ARENA-r);
    pos.z=THREE.MathUtils.clamp(pos.z,-ARENA+r,ARENA-r);
    if(!corrected)break;
  }
  // Keep a verified location for a final recovery if several colliders overlap.
  const blocked=collides(pos.x,pos.z,r,Number(pos.y)||0,height);
  if(!blocked){bot.lastSafePosition={x:pos.x,y:pos.y,z:pos.z};return changed;}
  if(bot.lastSafePosition){
    const safe=bot.lastSafePosition;
    if(!collides(safe.x,safe.z,r,safe.y||0,height)){pos.set(safe.x,safe.y||0,safe.z);bot.vy=0;return true;}
  }
  // Search outward from the current location for the nearest collision-free pocket.
  for(let ring=1;ring<=10;ring++){
    const radius=ring*.22;
    for(let spoke=0;spoke<24;spoke++){
      const a=spoke*Math.PI/12,x=pos.x+Math.cos(a)*radius,z=pos.z+Math.sin(a)*radius;
      if(!collides(x,z,r,Number(pos.y)||0,height)){pos.x=x;pos.z=z;bot.lastSafePosition={x,y:pos.y,z};return true;}
    }
  }
  return changed;
}
function keepBotUprightAndSupported(bot){
  if(!bot?.group?.position)return;
  const p=bot.group.position;
  // The character root must remain upright; only the limb rig is animated.
  bot.group.rotation.x=0;bot.group.rotation.z=0;
  const radius=bot.radius||BOT_RADIUS;
  let support=0;
  for(const o of obstacles){
    if(o.shape!=="platform"||o.kind==="boundary")continue;
    const top=(Number(o.elevation)||0)+(Number(o.height)||.6);
    if(Math.abs(p.y-top)<.22&&obstacleContains(o,p.x,p.z,radius*.72))support=Math.max(support,top);
  }
  if(p.y<.16&&p.y>-.2){p.y=0;if(bot.vy<0)bot.vy=0;}
  else if(support>0&&p.y<support+.16&&p.y>support-.22){p.y=support;if(bot.vy<0)bot.vy=0;}
}
function getBotSeparation(bot,aliveBots){
  const force=new THREE.Vector3();
  for(const other of aliveBots){
    if(other===bot)continue;
    const dx=bot.group.position.x-other.group.position.x,dz=bot.group.position.z-other.group.position.z;
    const distance=Math.hypot(dx,dz);
    if(distance>0&&distance<BOT_SEPARATION*2.25){
      const strength=(BOT_SEPARATION*2.25-distance)/(BOT_SEPARATION*2.25);
      force.x+=(dx/distance)*strength;force.z+=(dz/distance)*strength;
    }else if(distance===0){force.x+=(Math.random()-.5)*.25;force.z+=(Math.random()-.5)*.25;}
  }
  return force;
}
function renderRemoteShot(message){
  if(!scene||!message?.origin||!message?.direction)return;
  const o=message.origin,d=message.direction;if(![o.x,o.y,o.z,d.x,d.y,d.z].every(Number.isFinite))return;
  const direction=new THREE.Vector3(d.x,d.y,d.z).normalize(),color=Number.isFinite(message.color)?message.color:0x8cffff;
  const mesh=new THREE.Group();
  const core=new THREE.Mesh(new THREE.SphereGeometry(.075,10,8),new THREE.MeshBasicMaterial({color,depthWrite:false}));
  const tracer=new THREE.Mesh(new THREE.CylinderGeometry(.028,.028,.82,7),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.86,depthWrite:false}));
  tracer.position.y=-.42;mesh.add(core,tracer);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction);
  mesh.position.set(o.x,o.y,o.z).addScaledVector(direction,.8);scene.add(mesh);
  shots.push({mesh,dir:direction,life:.65,hit:true,remote:true,damage:0,speed:48});
}
function fire(){
  const weapon=getActiveWeapon(),now=performance.now();const effectiveCooldown=Math.max(115,weapon.cooldown*shopFireRateMultiplier());if(now-lastShot<effectiveCooldown)return;lastShot=now;sfx("shot");
  gunKick=Math.min(.42,gunKick+.13+(weapon.pellets>1?.035:0));triggerCameraShake(.19);
  const origin=camera.getWorldPosition(new THREE.Vector3()),dir=new THREE.Vector3();camera.getWorldDirection(dir);
  const right=new THREE.Vector3().crossVectors(dir,camera.up).normalize(),up=new THREE.Vector3().crossVectors(right,dir).normalize();
  for(let i=0;i<weapon.pellets;i++){
    const shotDir=dir.clone().addScaledVector(right,(Math.random()-.5)*weapon.spread).addScaledVector(up,(Math.random()-.5)*weapon.spread*.7).normalize();
    // Bright energy core plus a short elongated tracer makes shots readable
    // against both dark arenas and bright World Mode terrain.
    const mesh=new THREE.Group();
    const core=new THREE.Mesh(new THREE.SphereGeometry(weapon.size*1.18,12,10),new THREE.MeshBasicMaterial({color:weapon.color,transparent:true,opacity:1,depthWrite:false}));
    const tracer=new THREE.Mesh(new THREE.CylinderGeometry(weapon.size*.38,weapon.size*.38,.95,8),new THREE.MeshBasicMaterial({color:weapon.color,transparent:true,opacity:.82,depthWrite:false}));
    tracer.position.y=-.48;mesh.add(core,tracer);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),shotDir);
    mesh.position.copy(origin).addScaledVector(shotDir,.8);scene.add(mesh);
    burst(mesh.position,weapon.color,weapon.pellets>1?3:5,1.55);
    shots.push({mesh,dir:shotDir,life:weapon.life,hit:false,damage:weapon.damage*shopDamageMultiplier(),speed:weapon.speed});
  }
  const muzzle=player.userData.gun?.userData.muzzle;if(muzzle){muzzle.intensity=3;setTimeout(()=>{if(muzzle)muzzle.intensity=0},45);}
  if((mode==="lan"||mode==="world")&&socket?.readyState===1&&remotes.size){
    // Send the actual shot ray. The server tests it against authoritative player
    // positions, avoiding client-side mesh/interpolation misses and stale targets.
    const shotOrigin=camera.getWorldPosition(new THREE.Vector3());
    const shotDirection=camera.getWorldDirection(new THREE.Vector3()).normalize();
    sendSocket({type:"shot",origin:{x:shotOrigin.x,y:shotOrigin.y,z:shotOrigin.z},direction:{x:shotDirection.x,y:shotDirection.y,z:shotDirection.z},damage:Math.min(5,Math.round(weapon.damage*shopDamageMultiplier()*100)/100),color:weapon.color});
  }}
let deathInProgress=false;
function showDeathSequence(penalty,onTryAgain){
  let overlay=$("deathSequenceOverlay");
  if(!$("deathSequenceStyles")){
    const style=document.createElement("style");style.id="deathSequenceStyles";
    style.textContent=`
      .death-sequence-overlay{position:fixed;inset:0;z-index:10050;display:grid;place-items:center;pointer-events:auto;background:#000;opacity:1;padding:24px}
      .death-sequence-overlay.hidden{display:none}
      .death-sequence-card{width:min(680px,94vw);display:grid;justify-items:center;gap:clamp(14px,3vh,26px);text-align:center;color:#fff;background:#000;padding:clamp(24px,5vw,56px);border:1px solid rgba(255,65,100,.24);box-shadow:0 0 70px rgba(255,25,75,.12)}
      .death-glitch{font-size:clamp(13px,2vw,18px);letter-spacing:.55em;color:#ff526f;text-shadow:0 0 18px rgba(255,45,90,.7)}
      .death-sequence-card strong{font-size:clamp(48px,10vw,104px);line-height:.98;letter-spacing:.12em;color:#fff;text-shadow:0 0 28px rgba(255,40,80,.45)}
      .death-penalty{font-size:clamp(12px,1.8vw,16px);letter-spacing:.16em;color:#c9c9d2;line-height:1.5}
      .death-sequence-card small{font-size:12px;letter-spacing:.28em;color:#777}
      .death-try-again{appearance:none;border:2px solid #ff496c;border-radius:8px;background:#ff315b;color:#fff;font:900 clamp(22px,4vw,34px) Orbitron,Arial,sans-serif;letter-spacing:.12em;padding:19px clamp(34px,8vw,78px);min-width:min(390px,84vw);cursor:pointer;box-shadow:0 0 18px rgba(255,49,91,.55),0 0 48px rgba(255,49,91,.22);animation:tryAgainFlash .82s steps(2,end) infinite;transition:transform .15s,filter .15s}
      .death-try-again:hover{transform:scale(1.045);filter:brightness(1.2)}.death-try-again:active{transform:scale(.98)}.death-try-again:focus-visible{outline:3px solid #fff;outline-offset:5px}
      .death-try-again:disabled{animation:none;opacity:.75;cursor:wait}
      @keyframes tryAgainFlash{0%,100%{opacity:1;filter:brightness(1.18)}50%{opacity:.48;filter:brightness(.72)}}
      @media(prefers-reduced-motion:reduce){.death-try-again{animation:none}}
    `;document.head.append(style);
  }
  if(!overlay){overlay=document.createElement("div");overlay.id="deathSequenceOverlay";overlay.className="death-sequence-overlay";overlay.innerHTML='<div class="death-sequence-card"><div class="death-glitch">SIGNAL LOST</div><strong>ELIMINATED</strong><span class="death-penalty"></span><small>YOUR RUN ENDED</small><button class="death-try-again" type="button">TRY AGAIN</button></div>';document.body.append(overlay);}
  overlay.querySelector(".death-penalty").textContent=penalty?`-${penalty} COINS · ELIMINATION PENALTY`:"ELIMINATION PENALTY · STREAK RESET";
  const button=overlay.querySelector(".death-try-again");button.disabled=false;button.textContent="TRY AGAIN";
  button.onclick=()=>{if(button.disabled)return;button.disabled=true;button.textContent="REBOOTING...";sfx("respawn");onTryAgain?.();};
  overlay.classList.remove("hidden");
  button.focus({preventScroll:true});
}
function respawn(){
  if(deathInProgress)return;deathInProgress=true;recordCareer("deaths");
  const penalty=Math.min(200,Math.max(0,Math.floor(coins*.10)));if(penalty){coins=Math.max(0,coins-penalty);saveWallet();updateWalletUI();}
  collectionStreak=0;collectionStreakUntil=0;updateComboHUD();score=Math.max(0,score-1);$("score").textContent=String(score).padStart(2,"0");
  keys={};gripHeld=false;if(player?.userData)player.userData.gripping=false;$("touchGrip")?.classList.remove("is-held");document.exitPointerLock?.();cameraShake=1.25;gunKick=0;sfx("boom");
  if(player){burst(player.position.clone().add(new THREE.Vector3(0,1,0)),0xff315f,42,7);burst(player.position.clone().add(new THREE.Vector3(0,1,0)),0x9d78ff,22,4);}
  showDeathSequence(penalty,()=>{
    if(!running){deathInProgress=false;$("deathSequenceOverlay")?.classList.add("hidden");return;}
    health=100;shield=getMaxShield();stamina=100;sanity=100;player.position.set((Math.random()-.5)*8,0,8);player.userData.vy=0;cameraShake=.2;updateHealth();burst(player.position.clone().add(new THREE.Vector3(0,1,0)),0x62ffb6,28,5);feed(`REBOOTED · -${penalty} COINS · MATCH FRAG -1`);$("deathSequenceOverlay")?.classList.add("hidden");deathInProgress=false;
  });
}
function applyIncomingDamage(amount){const armorReduction=shopUpgradeLevel("titan_plating")*.025;let remaining=Math.max(0,Number(amount)||0)*(1-armorReduction);player&&(player.userData.lastDamageAt=performance.now());if(shield>0){const absorbed=Math.min(shield,remaining);shield-=absorbed;remaining-=absorbed;}if(remaining>0)health=Math.max(0,health-remaining*2.15);updateHealth();if(health<=0){if(activeMinigame==="last-stand")finishMiniGame(false,"YOUR HEALTH WAS DEPLETED");else respawn();}}
function updateHealth(){const hp=$("health"),bar=$("healthBar"),shieldValue=$("shieldValue"),shieldBar=$("shieldBar"),staminaValue=$("staminaValue"),staminaBar=$("staminaBar"),sanityValue=$("sanityValue"),sanityBar=$("sanityBar");if(hp)hp.textContent=String(Math.ceil(health));if(bar)bar.style.width=health+"%";if(shieldValue)shieldValue.textContent=String(Math.ceil(shield));if(shieldBar)shieldBar.style.width=`${Math.min(100,shield/getMaxShield()*100)}%`;if(staminaValue)staminaValue.textContent=String(Math.ceil(stamina));if(staminaBar)staminaBar.style.width=stamina+"%";if(sanityValue)sanityValue.textContent=String(Math.ceil(sanity));if(sanityBar)sanityBar.style.width=sanity+"%";}
function findWallContact(entity,radius=BOT_RADIUS,height=1.85){
  let best=null,bestDistance=Infinity,bestNormal=null;
  for(const o of obstacles){if(o.kind==="boundary"||o.shape==="platform"||["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape))continue;
    const dx=entity.position.x-o.x,dz=entity.position.z-o.z,angle=Number(o.rotation)||0,c=Math.cos(angle),sn=Math.sin(angle),lx=dx*c-dz*sn,lz=dx*sn+dz*c;
    const ox=Math.max(0,Math.abs(lx)-o.hx),oz=Math.max(0,Math.abs(lz)-o.hz),dist=Math.hypot(ox,oz),base=Number(o.elevation)||0,top=base+(Number(o.height)||2.5);
    if(dist<radius+.3&&entity.position.y<top&&entity.position.y+height>base&&dist<bestDistance){best=o;bestDistance=dist;const nx=ox>0?Math.sign(lx)*c:0,nz=ox>0?-Math.sign(lx)*sn:0,zx=oz>0?Math.sign(lz)*sn:0,zz=oz>0?Math.sign(lz)*c:0;bestNormal=new THREE.Vector3(nx+zx,0,nz+zz);if(bestNormal.lengthSq()<.01)bestNormal.set(-Math.sin(angle),0,Math.cos(angle));bestNormal.normalize();}
  }return best?{obstacle:best,normal:bestNormal,distance:bestDistance}:null;
}
function wallJumpBurst(position,color=0x54f6ff){for(let i=0;i<7;i++){const mesh=new THREE.Mesh(new THREE.SphereGeometry(.045,6,5),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.95}));mesh.position.copy(position);scene.add(mesh);particles.push({mesh,v:new THREE.Vector3((Math.random()-.5)*3,Math.random()*2.5,(Math.random()-.5)*3),life:.28});}}
function update(dt){
  if(mode==="world"){
    updateWorldChunks();worldMineCooldown=Math.max(0,worldMineCooldown-dt);if(worldMiningHeld&&worldMineCooldown<=0){worldMineOrBuild(false);worldMineCooldown=worldMineInterval();}
    worldClockSeconds+=dt;const worldCycle=worldClockSeconds%240,worldNight=worldCycle>=165;const darkBiome=["DENSE FOREST","TAIGA","SWAMPLAND"].includes(worldBiomeLabel);const worldSanityDrain=(worldNight?.12:.025)*(darkBiome?1.45:1);
    sanity=Math.max(0,sanity-worldSanityDrain*dt);
    if(worldNight!==worldWasNight){worldWasNight=worldNight;feed(worldNight?"NIGHTFALL · STAY ALERT · SANITY DRAINS FASTER":"SUNRISE · THE WORLD FEELS SAFER");}
    if(sanity<20){pitch=THREE.MathUtils.clamp(pitch+Math.sin(performance.now()*.0017)*.0007,-1.35,1.35);}
  }
  const mechanicTime=performance.now()*.001;
  const nowMs=performance.now();
  const regenLevel=shopUpgradeLevel("nanite_regen");
  if(regenLevel>0&&player&&nowMs-(player.userData.lastDamageAt||0)>6000&&shield<getMaxShield()){
    player.userData.shopRegenCarry=(player.userData.shopRegenCarry||0)+regenLevel*1.5*dt;
    if(player.userData.shopRegenCarry>=1){const gain=Math.floor(player.userData.shopRegenCarry);shield=Math.min(getMaxShield(),shield+gain);player.userData.shopRegenCarry-=gain;updateHealth();}
  }
  for(const o of obstacles){
    if(o.movingAxis&&o.motionRange>0){
      const oldX=o.x,oldZ=o.z,offset=Math.sin(mechanicTime*(o.motionSpeed||.7)+(o.motionPhase||0))*o.motionRange;
      const nx=(o.baseX??o.x)+(o.movingAxis==="x"?offset:0),nz=(o.baseZ??o.z)+(o.movingAxis==="z"?offset:0),top=(o.elevation||0)+(o.height||.6);
      const dx=nx-oldX,dz=nz-oldZ;o.x=nx;o.z=nz;if(o.mesh)o.mesh.position.set(nx,o.elevation+o.height/2,nz);
      // Carry anyone standing on the moving pad so it remains a rideable surface.
      if(player&&Math.abs(player.position.y-top)<.18&&obstacleContains({...o,x:oldX,z:oldZ},player.position.x,player.position.z,PLAYER_RADIUS)){player.position.x+=dx;player.position.z+=dz;}
      for(const bot of bots){if(bot.alive&&Math.abs((bot.group.position.y||0)-top)<.18&&obstacleContains({...o,x:oldX,z:oldZ},bot.group.position.x,bot.group.position.z,BOT_RADIUS)){bot.group.position.x+=dx;bot.group.position.z+=dz;}}
    }
    if(o.rotatingSpeed){o.rotation=(o.rotation||0)+o.rotatingSpeed*dt;if(o.mesh)o.mesh.rotation.y=o.rotation;}
  }
  pollXboxController();
  if(gamepadState.connected&&!paused&&!chatIsOpenForGamepad()){
    yaw-=gamepadState.lookX*2.35*dt;
    pitch=THREE.MathUtils.clamp(pitch+gamepadState.lookY*1.85*dt,-1.35,1.35);
  }
  const forward=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)),right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
  let move=new THREE.Vector3();if(keys.KeyW)move.add(forward);if(keys.KeyS)move.sub(forward);if(keys.KeyD)move.add(right);if(keys.KeyA)move.sub(right);
  if(gamepadState.connected&&!chatIsOpenForGamepad()){move.addScaledVector(forward,-gamepadState.moveY);move.addScaledVector(right,gamepadState.moveX);}
  const moving=move.lengthSq()>0,grounded=isPlayerGrounded();
  if((keys.ShiftLeft||keys.ShiftRight)&&moving){stamina=Math.max(0,stamina-22*dt);}else stamina=Math.min(100,stamina+13*dt);if(stamina<=0&&(keys.ShiftLeft||keys.ShiftRight))player.userData.slideUntil=0;
  if(mode==="bots"||mode==="lan"||mode==="potato"){
    if(health<=35){const danger=1+(35-health)/35;sanity=Math.max(0,sanity-(.28+.62*danger)*dt);}
    else sanity=Math.min(100,sanity+(grounded?1.35:.2)*dt);
  }
  if(sanity<25&&Math.random()<dt*.8){cameraShake=Math.max(cameraShake,.025);}
  if(grounded){player.userData.airSlideJumpsUsed=0;player.userData.doubleJumpStreak=0;}
  // GRAPPLE GRIP: hold right mouse / mobile GRIP near a surface while facing it.
  let gripActive=!!player.userData.gripping;
  const gripInputHeld=gripHeld||keys.GamepadGrip;
  if(mode!=="potato"&&gripInputHeld&&!gripActive&&nowMs>(player.userData.gripLockoutUntil||0)){
    const contact=findWallContact(player,PLAYER_RADIUS,1.85);
    const facing=contact?forward.dot(contact.normal.clone().negate()):0;
    if(contact&&contact.obstacle?.kind!=="boundary"&&facing>.48){
      player.userData.gripping=true;player.userData.gripStartedAt=nowMs;player.userData.gripNormal=contact.normal.clone();player.userData.gripObstacle=contact.obstacle;player.userData.vy=0;gripActive=true;
      wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,.9,0)),0x9d8cff);cameraShake=Math.max(cameraShake,.035);sfx("token");feed("GRIP LOCK · HOLD TO CLING · JUMP TO LAUNCH");awardXP(8,"GRIP CLIMB");
    }
  }
  if(gripActive){
    const elapsed=nowMs-(player.userData.gripStartedAt||nowMs);
    const contact=findWallContact(player,PLAYER_RADIUS,1.85);
    const facing=contact?forward.dot(contact.normal.clone().negate()):0;
    if(!gripInputHeld){player.userData.gripping=false;player.userData.gripObstacle=null;gripActive=false;player.userData.vy=Math.min(0,player.userData.vy||0);}
    else if(!contact||facing<.2||elapsed>2450){
      player.userData.gripping=false;player.userData.gripObstacle=null;player.userData.gripLockoutUntil=nowMs+850;gripActive=false;
      const normal=player.userData.gripNormal||new THREE.Vector3(0,0,1);player.position.addScaledVector(normal,.22);player.userData.vy=-2.8;
      wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,.8,0)),0xffb347);cameraShake=Math.max(cameraShake,.13);feed(elapsed>2450?"GRIP SLIPPED · REGRAB OR JUMP!":"GRIP LOST · FIND ANOTHER EDGE");sfx("hurt");
    }
  }
  const slideHeld=!!(keys.ShiftLeft||keys.ShiftRight||keys.GamepadSlide),slideActive=nowMs<(player.userData.slideUntil||0);
  if(mode!=="potato"&&slideHeld&&stamina>=12&&!slideActive&&nowMs>(player.userData.slideCooldown||0)){stamina=Math.max(0,stamina-12);
    const slideDir=moving?move.clone().normalize():new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    player.userData.slideDir.copy(slideDir);player.userData.slideStartedAt=nowMs;player.userData.slideUntil=nowMs+760;player.userData.slideCooldown=nowMs+(grounded?420:360);player.userData.slideMomentum=0;
    wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,player.position.y+.28,0)),0x54f6ff);
    feed(grounded?"SLIDE INITIATED":"AIR SLIDE · DOUBLE-JUMP WINDOW OPEN");
  }
  const sliding=nowMs<(player.userData.slideUntil||0);
  if(moving)move.normalize();else if(sliding)move.copy(player.userData.slideDir);
  const speedFactor=mode==="potato"?1:(performance.now()<speedBoostUntil?speedBoostMultiplier:1);
  const slideAgeNow=nowMs-(player.userData.slideStartedAt||0);
  const slideFactor=mode==="potato"?1:(sliding?(grounded?1.82:1.48):1);
  if(sliding){const remain=Math.max(0,(player.userData.slideUntil-nowMs)/760);player.userData.slideMomentum=Math.max(0,remain);}
  move.multiplyScalar(PLAYER_SPEED*shopMovementMultiplier()*speedFactor*slideFactor*dt);
  if(!player.userData.gripping)moveWithCollision(player,move.x,move.z,PLAYER_RADIUS);
  if(nowMs<(player.userData.slideJumpBoostUntil||0)){const boost=(player.userData.slideJumpBoost||0)*dt;const dir=player.userData.slideJumpDir||player.userData.slideDir;moveWithCollision(player,dir.x*boost,dir.z*boost,PLAYER_RADIUS);player.userData.slideJumpBoost=Math.max(0,(player.userData.slideJumpBoost||0)-dt*5.8);}
  else player.userData.slideJumpBoost=0;
  if(nowMs-(player.userData.lastVitalsUI||0)>180){player.userData.lastVitalsUI=nowMs;updateHealth();}
  if(activeMinigame&&!minigameFinished)updateMinigameHUD(nowMs);if(activeMinigame==="parkour-run"&&!minigameFinished)updateParkourCheckpoints(nowMs);
  if(nowMs-lastSurvivalXpAt>=60000){const minutes=Math.floor((nowMs-lastSurvivalXpAt)/60000);lastSurvivalXpAt+=minutes*60000;awardXP(minutes*15,"SURVIVAL BONUS");}
  const nearDevice=(shape,range=.8)=>obstacles.find(o=>o.shape===shape&&Math.hypot(player.position.x-o.x,player.position.z-o.z)<Math.max(o.hx,o.hz)*range);
  const jumpPad=nearDevice("jump-pad",.78),launchPad=nearDevice("launch-pad",.82);
  if((jumpPad||launchPad)&&player.position.y<.06&&nowMs>(player.userData.jumpPadCooldown||0)){player.userData.vy=launchPad?PLAYER_JUMP_PAD_VELOCITY*1.28:PLAYER_JUMP_PAD_VELOCITY;player.userData.jumpPadCooldown=nowMs+1100;sfx("jump");feed(launchPad?"BOOST LAUNCHER · MEGA AIRTIME":"JUMP PAD BOOST");}
  const speedPad=nearDevice("speed-pad",.8);if(speedPad&&player.position.y<.7&&nowMs>(player.userData.speedPadCooldown||0)){speedBoostUntil=Math.max(speedBoostUntil,nowMs+8500);player.userData.speedPadCooldown=nowMs+2200;sfx("coin");feed("SPEED STRIP · OVERCLOCK ONLINE");}
  const healStation=nearDevice("heal-station",.78);if(healStation&&(health<100||shield<getMaxShield())&&nowMs>(healStation.nextUseAt||0)){const healed=Math.min(30,100-health);health=Math.min(100,health+healed);shield=Math.min(getMaxShield(),shield+30-healed);healStation.nextUseAt=nowMs+6500;updateHealth();sfx("token");feed("REPAIR STATION · +30 SHIELD");}
  const shieldDome=nearDevice("shield-dome",.62);
  if(shieldDome&&shield<getMaxShield()&&nowMs>(shieldDome.nextUseAt||0)){shield=Math.min(getMaxShield(),shield+5);shieldDome.nextUseAt=nowMs+550;updateHealth();}
  for(const well of obstacles){
    if(well.shape!=="gravity-well")continue;
    const dx=well.x-player.position.x,dz=well.z-player.position.z,distance=Math.hypot(dx,dz),radius=Math.max(9,Math.max(well.hx,well.hz)*2.35);
    if(distance<radius&&distance>.85){const strength=(1-distance/radius)*3.4*dt;moveWithCollision(player,(dx/distance)*strength,(dz/distance)*strength,PLAYER_RADIUS);}
    for(const bot of bots){if(!bot.alive)continue;const bx=well.x-bot.group.position.x,bz=well.z-bot.group.position.z,bd=Math.hypot(bx,bz);if(bd<radius&&bd>.7){const pull=(1-bd/radius)*2.2*dt;moveWithCollision(bot.group,(bx/bd)*pull,(bz/bd)*pull,BOT_RADIUS);}}
  }
  const portals=obstacles.filter(o=>o.shape==="portal");
  const portal=portals.find(o=>Math.hypot(player.position.x-o.x,player.position.z-o.z)<Math.max(o.hx,o.hz)*.56);
  if(portal&&portals.length>1&&nowMs>(player.userData.portalCooldownUntil||0)){
    const index=portals.indexOf(portal),destination=portals[(index+1)%portals.length];player.position.set(destination.x,0,destination.z);player.userData.vy=0;player.userData.portalCooldownUntil=nowMs+1800;burst(new THREE.Vector3(destination.x,1,destination.z),0x9d78ff,18,3);sfx("respawn");feed("PORTAL LINK · POSITION SHIFTED");
  }
  for(const turret of obstacles){
    if(turret.shape!=="turret"||nowMs<(turret.nextShotAt||0))continue;
    const target=bots.filter(bot=>bot.alive).sort((a,b)=>a.group.position.distanceToSquared(new THREE.Vector3(turret.x,0,turret.z))-b.group.position.distanceToSquared(new THREE.Vector3(turret.x,0,turret.z)))[0];
    if(target&&Math.hypot(target.group.position.x-turret.x,target.group.position.z-turret.z)<27){
      turret.nextShotAt=nowMs+950;const head=turret.mesh.userData.turretHead;if(head)head.rotation.y=Math.atan2(target.group.position.x-turret.x,target.group.position.z-turret.z);
      target.hp-=1;burst(target.group.position.clone().add(new THREE.Vector3(0,1.1,0)),0x62ffb6,4,1.2);
      if(target.hp<=0){target.alive=false;target.respawnAt=nowMs+BOT_RESPAWN*1000;clearBotSpawn(target);scene.remove(target.group);score++;recordCareer("kills");$("score").textContent=String(score).padStart(2,"0");updateMatchRank();addKillFeed($("callsign")?.value||"YOU","SENTRY TURRET");awardXP(20,"SENTRY TURRET ELIMINATION");feed("SENTRY TURRET · BOT DISABLED");}
    }else turret.nextShotAt=nowMs+420;
  }
  const laser=obstacles.find(o=>o.shape==="laser-wall"&&Math.abs(player.position.x-o.x)<o.hx+.55&&Math.abs(player.position.z-o.z)<o.hz+.55&&player.position.y<o.height+o.elevation);
  if(laser&&nowMs>(player.userData.laserHitAt||0)){player.userData.laserHitAt=nowMs+650;applyIncomingDamage(9);damageFlash();sfx("hurt");feed(shield>0?"LASER WALL · SHIELD DAMAGED":"LASER WALL · HEALTH DRAINING");}
  const jumpInputActive=keys.Space||keys.GamepadJump||nowMs<touchJumpBufferedUntil;
  const freshJumpPress=jumpPressSerial>(player.userData.jumpPressConsumed||0);
  if(jumpInputActive&&freshJumpPress&&(player.userData.vy||0)===0){
    player.userData.jumpPressConsumed=jumpPressSerial;
    const slideAge=nowMs-(player.userData.slideStartedAt||0),perfectSlideJump=slideAge>=150&&slideAge<=520&&(player.userData.slideUntil||0)>nowMs;
    player.userData.vy=PLAYER_JUMP_VELOCITY*(perfectSlideJump?1.24:1);player.userData.wallJumpReady=true;
    if(perfectSlideJump){player.userData.slideJumpDir=player.userData.slideDir.clone();player.userData.slideJumpBoost=5.2;player.userData.slideJumpBoostUntil=nowMs+520;player.userData.slideUntil=0;player.userData.slideMomentum=0;cameraShake=Math.max(cameraShake,.075);wallJumpVisual=.24;wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,.55,0)),0xffb347);feed("PERFECT SLIDE JUMP · MOMENTUM BOOST!");}
    sfx("jump");
  }
  if(jumpInputActive&&freshJumpPress&&(player.userData.vy||0)!==0){
    const slideAge=nowMs-(player.userData.slideStartedAt||0),precisionWindow=slideAge>=150&&slideAge<=520;
    player.userData.jumpPressConsumed=jumpPressSerial;
    player.userData.airSlideJumpsUsed=player.userData.airSlideJumpsUsed||0;
    if(precisionWindow&&player.userData.airSlideJumpsUsed<3){
      player.userData.airSlideJumpsUsed++;
      player.userData.doubleJumpStreak=player.userData.airSlideJumpsUsed;
      player.userData.vy=Math.max(player.userData.vy||0,PLAYER_JUMP_VELOCITY*1.02);
      player.userData.slideJumpDir=player.userData.slideDir.clone();player.userData.slideJumpBoost=7.4;player.userData.slideJumpBoostUntil=nowMs+620;
      player.userData.slideUntil=0;player.userData.slideMomentum=0;player.userData.wallJumpReady=false;
      cameraShake=Math.max(cameraShake,.12);wallJumpVisual=.34;wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,.7,0)),0xffb347);
      feed(`PRECISION AIR JUMP ${player.userData.airSlideJumpsUsed}/3 · STREAK ${player.userData.doubleJumpStreak}`);sfx("jump");
    }else if(precisionWindow&&player.userData.airSlideJumpsUsed>=3){
      feed("AIR JUMP LIMIT · LAND TO RESET");
    }
  }
  const precisionHud=$("precisionJumpHud");
  if(precisionHud){
    const age=nowMs-(player.userData.slideStartedAt||0),windowOpen=age>=150&&age<=520,remaining=Math.max(0,520-age);
    const used=player.userData.airSlideJumpsUsed||0,streak=player.userData.doubleJumpStreak||0;
    precisionHud.classList.toggle("active",!grounded&&age>=0&&age<=700);
    const status=precisionHud.querySelector(".precision-status"),timer=precisionHud.querySelector(".precision-timer"),fill=precisionHud.querySelector(".precision-fill"),streakEl=precisionHud.querySelector(".precision-streak");
    if(status)status.textContent=windowOpen?"PERFECT TIMING · JUMP NOW":age<150?"GET READY":"WINDOW CLOSED · SLIDE AGAIN";
    if(timer)timer.textContent=windowOpen?`${(remaining/1000).toFixed(2)}s`:(age<150?`${((150-age)/1000).toFixed(2)}s`:"0.00s");
    if(fill)fill.style.width=`${Math.max(0,Math.min(100,(age/520)*100))}%`;
    if(streakEl)streakEl.textContent=`AIR JUMPS ${used}/3 · STREAK ${streak}`;
  }
  if(jumpInputActive&&(player.userData.vy||0)<-.15&&player.userData.wallJumpReady!==false&&nowMs>(player.userData.wallJumpCooldown||0)){
    const contact=findWallContact(player,PLAYER_RADIUS,1.85);
    if(contact){player.userData.vy=PLAYER_JUMP_VELOCITY*.94;player.userData.wallJumpCooldown=nowMs+520;player.userData.wallJumpReady=false;player.position.addScaledVector(contact.normal,.34);wallJumpVisual=.34;cameraShake=Math.max(cameraShake,.12);wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,1,0)));sfx("jump");feed("WALL JUMP · KICK OFF!");}
  }
  if(player.userData.gripping&&jumpInputActive&&freshJumpPress){
    const normal=player.userData.gripNormal||new THREE.Vector3(0,0,1);player.userData.gripping=false;player.userData.gripObstacle=null;player.userData.gripLockoutUntil=nowMs+650;player.position.addScaledVector(normal,.48);player.userData.vy=PLAYER_JUMP_VELOCITY*1.18;player.userData.slideJumpDir=normal.clone();player.userData.slideJumpBoost=4.8;player.userData.slideJumpBoostUntil=nowMs+480;wallJumpBurst(player.position.clone().add(new THREE.Vector3(0,.9,0)),0xffb347);cameraShake=Math.max(cameraShake,.16);sfx("jump");feed("GRIP LAUNCH · +MOMENTUM");awardXP(15,"GRIP LAUNCH");gripActive=false;
  }
  if(player.userData.gripping){player.userData.vy=0;}
  const playerOldY=player.position.y,playerNextY=player.userData.gripping?player.position.y:player.position.y+(player.userData.vy||0)*dt-.5*PLAYER_GRAVITY*dt*dt;
  if(!player.userData.gripping)player.userData.vy=(player.userData.vy||0)-PLAYER_GRAVITY*dt;
  let playerLandedY=0;
  if(player.userData.vy<=0){
    for(const o of obstacles){
      if(o.kind==="boundary"||["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape))continue;
      const top=(Number(o.elevation)||0)+(Number(o.height)||5.5);
      if(playerOldY>=top-.06&&playerNextY<=top+.06&&obstacleContains(o,player.position.x,player.position.z,PLAYER_RADIUS)){playerLandedY=Math.max(playerLandedY,top);}
    }
  }
  if(!player.userData.gripping){
    if(playerNextY<=playerLandedY){player.position.y=playerLandedY;player.userData.vy=0;}
    else if(playerNextY<=0){player.position.y=0;player.userData.vy=0;}
    else player.position.y=playerNextY;
  }
  const nowSeconds=performance.now()*.001,bob=moving&&player.position.y===0?Math.sin(nowSeconds*11)*.025:0;
  cameraShake=Math.max(0,cameraShake-dt*3.35);gunKick=Math.max(0,gunKick-dt*1.8);
  const slideCrouch=(performance.now()<(player.userData.slideUntil||0)&&isPlayerGrounded())?1:0;
  const crouchY=THREE.MathUtils.lerp(1.7,1.12,slideCrouch);
  camera.position.set(player.position.x,crouchY+player.position.y+bob,player.position.z);camera.rotation.order="YXZ";camera.rotation.y=yaw;camera.rotation.x=pitch;camera.rotation.z=slideCrouch?-.035:0;
  const shake=cameraShake*cameraShake;
  camera.position.x+=Math.sin(nowSeconds*47)*shake*.13+Math.sin(nowSeconds*71)*shake*.035;camera.position.y+=Math.cos(nowSeconds*53)*shake*.10+Math.sin(nowSeconds*83)*shake*.025;
  camera.rotation.x+=Math.sin(nowSeconds*41)*shake*.085;camera.rotation.y+=Math.sin(nowSeconds*59)*shake*.025;camera.rotation.z=Math.sin(nowSeconds*37)*shake*.075;
  const gun=player.userData.gun;
  wallJumpVisual=Math.max(0,wallJumpVisual-dt);if(camera)camera.rotation.z=THREE.MathUtils.lerp(camera.rotation.z,wallJumpVisual>0?-.075:0,Math.min(1,dt*12));
  if(renderer?.domElement){const p=player.position;const travel=lastBlurPosition?Math.hypot(p.x-lastBlurPosition.x,p.z-lastBlurPosition.z)/Math.max(dt,.001):0;lastBlurPosition={x:p.x,z:p.z};const speed=Math.max(travel,Math.hypot(move.x,move.z));const blur=motionBlurEnabled?THREE.MathUtils.clamp(speed*.045+(Math.abs(player.userData.vy||0)>.8?.32:0),0,1.65):0;renderer.domElement.style.filter=blur>.035?`blur(${blur.toFixed(2)}px) saturate(1.08)`:"none";renderer.domElement.style.transform=motionBlurEnabled&&blur>.18?`scale(1.002)`:"none";}
  if(gun){const sway=moving&&player.position.y===0?Math.sin(nowSeconds*11)*.008:0;const slideLean=performance.now()<(player.userData.slideUntil||0)&&isPlayerGrounded();gun.position.set(Math.sin(nowSeconds*5)*.006,sway-(slideLean?.16:0),gunKick*.22+(slideLean?.12:0));gun.rotation.set(-gunKick*.9+(slideLean?.16:0),0,Math.sin(nowSeconds*7)*.004+(slideLean?-.035:0));}
  // Neon movement trail: lightweight fading particles emitted behind the player while moving quickly.
  playerTrailTimer-=dt;
  const playerSpeed=lastTrailPosition?Math.hypot(player.position.x-lastTrailPosition.x,player.position.z-lastTrailPosition.z)/Math.max(dt,.001):0;
  lastTrailPosition={x:player.position.x,z:player.position.z};
  if(playerTrailTimer<=0&&playerSpeed>3.1){
    playerTrailTimer=.045;playerTrailHue=(playerTrailHue+1)%4;
    const trailColors=[0x54f6ff,0xff4eaa,0x9d78ff,0x62ffb6],trailColor=trailColors[playerTrailHue];
    const back=new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw));
    const point=player.position.clone().addScaledVector(back,.52).add(new THREE.Vector3((Math.random()-.5)*.22,.18+Math.random()*.42,(Math.random()-.5)*.22));
    const mesh=new THREE.Mesh(new THREE.SphereGeometry(.055+Math.random()*.035,6,5),new THREE.MeshBasicMaterial({color:trailColor,transparent:true,opacity:.72,depthWrite:false}));
    mesh.position.copy(point);scene.add(mesh);
    particles.push({mesh,v:new THREE.Vector3(back.x*.55,(Math.random()-.5)*.35,back.z*.55),life:.28+Math.random()*.16,max:.44});
  }
  const liveGrenades=[];
  for(const grenade of tacticalProjectiles){grenade.life-=dt;grenade.velocity.y-=10.5*dt;grenade.mesh.position.addScaledVector(grenade.velocity,dt);if(grenade.mesh.position.y<.24){grenade.mesh.position.y=.24;grenade.velocity.y=Math.abs(grenade.velocity.y)*.38;grenade.velocity.x*=.72;grenade.velocity.z*=.72;}if(grenade.life<=0){const point=grenade.mesh.position.clone();scene.remove(grenade.mesh);grenade.mesh.geometry.dispose();grenade.mesh.material.dispose();explodePulseGrenade(point);}else liveGrenades.push(grenade);}
  tacticalProjectiles=liveGrenades;
  for(const s of shots){
    const old=s.mesh.position.clone();s.mesh.position.addScaledVector(s.dir,s.speed*dt);s.life-=dt;
    const wallHit=obstacles.some(o=>!["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape)&&obstacleContains(o,s.mesh.position.x,s.mesh.position.z)&&s.mesh.position.y<(Number(o.height)||5.5)+(Number(o.elevation)||0));
    if(wallHit){s.life=0;burst(s.mesh.position,0x54f6ff,5,2);}
    if(!s.remote&&(mode==="bots"||mode==="potato"||mode==="world"||(mode==="lan"&&bots.some(bot=>bot.lobbyBot)))&&!s.hit){for(const b of bots){if(!b.alive||b.friendly)continue;const target=b.group.position.clone().add(new THREE.Vector3(0,1.05,0));if(distancePointSegment(target,old,s.mesh.position)<.58){const botDamage=s.damage*(performance.now()<damageBoostUntil?2:1);b.hp-=botDamage;s.hit=true;s.life=0;showHitConfirm(b.name||"BOT",Math.round(botDamage),"BOT HIT");burst(s.mesh.position,0xffb347,12,3);if(b.hp<=0){b.alive=false;b.respawnAt=performance.now()+BOT_RESPAWN*1000;clearBotSpawn(b);scene.remove(b.group);score++;recordCareer("kills");$("score").textContent=String(score).padStart(2,"0");updateMatchRank();addKillFeed($("callsign")?.value||"YOU",b.name||"BOT");awardXP(50,"BOT ELIMINATION");
          if(activeMinigame==="bot-blitz"&&!minigameFinished){minigameProgress++;updateMinigameHUD();}
          sfx("boom");triggerCameraShake(.24);burst(target,0xff4eaa,18,4);spawnPickup(score%5===0?"token":"coin",b.group.position.x+(Math.random()-.5)*1.2,b.group.position.z+(Math.random()-.5)*1.2);sfx("drop");feed(score%5===0?"BOT DISABLED · TOKEN DROP":"BOT DISABLED · COIN DROP");}break;}}}
  }
  shots=shots.filter(s=>{if(s.life<=0){scene.remove(s.mesh);return false;}return true;});
  if(mode==="bots"||mode==="potato"||mode==="world"||(mode==="lan"&&bots.some(bot=>bot.lobbyBot))){
    botSpawnTimer+=dt;
    for(const b of bots){
      if(mode==="lan"&&!b.lobbyBot)continue;
      if(mode==="world"&&b.friendly){updateFriendlyWorldBot(b,dt,nowMs);continue;}
      if(!b.alive){if(performance.now()>=b.respawnAt){
        let sx=b.spawnPoint?.x??0,sz=b.spawnPoint?.z??0,placed=false;
        for(let tries=0;tries<90;tries++){
          const angle=Math.random()*Math.PI*2,radius=b.spawnPoint?1.5+Math.random()*5.5:8+Math.random()*25;
          const x=mode==="world"?sx+Math.cos(angle)*radius:THREE.MathUtils.clamp(sx+Math.cos(angle)*radius,-54,54),z=mode==="world"?sz+Math.sin(angle)*radius:THREE.MathUtils.clamp(sz+Math.sin(angle)*radius,-54,54);
          if(botSpawnIsClear(x,z,b)){sx=x;sz=z;placed=true;break;}
        }
        if(placed){b.hp=3;b.alive=true;b.vy=0;b.jumpCooldown=0;b.parkourTarget=null;b.parkourVisited=[];b.group.position.set(sx,0,sz);b.lastSafePosition={x:sx,y:0,z:sz};b.group.rotation.set(0,0,0);scene.add(b.group);playBotSpawn(b);burst(b.group.position.clone().add(new THREE.Vector3(0,1,0)),0xff4eaa,15,3);}
        else b.respawnAt=performance.now()+900;
      }continue;}
      updateBotSpawn(b,dt);
      const platforms=activeMinigame==="parkour-run"?obstacles.filter(o=>o.shape==="platform"&&o.kind!=="boundary"):[];
      const currentY=b.group.position.y||0;
      if(platforms.length){
        if(!Array.isArray(b.parkourVisited))b.parkourVisited=[];
        if(b.parkourTarget!=null){
          const target=platforms[b.parkourTarget];
          if(!target||((Math.abs(currentY-((Number(target.elevation)||0)+(Number(target.height)||.6)))<.24)&&obstacleContains(target,b.group.position.x,b.group.position.z,BOT_RADIUS))){
            if(target&&!b.parkourVisited.includes(b.parkourTarget))b.parkourVisited.push(b.parkourTarget);
            if(b.parkourVisited.length>3)b.parkourVisited.shift();b.parkourTarget=null;
          }
        }
        if(b.parkourTarget==null){
          let best=null,bestScore=Infinity;
          platforms.forEach((platform,index)=>{
            if(b.parkourVisited.includes(index))return;
            const px=platform.x-b.group.position.x,pz=platform.z-b.group.position.z,dist=Math.hypot(px,pz);
            const top=(Number(platform.elevation)||0)+(Number(platform.height)||.6),rise=top-currentY;
            if(dist<2.6||dist>12.2||rise>5.0||rise< -5.2)return;
            const score=dist+Math.abs(rise)*.72;
            if(score<bestScore){bestScore=score;best=index;}
          });
          b.parkourTarget=best;
        }
      }
      let to,d;
      if(platforms.length&&b.parkourTarget!=null){const target=platforms[b.parkourTarget];to=new THREE.Vector3(target.x-b.group.position.x,0,target.z-b.group.position.z);d=to.length();}
      else{to=player.position.clone().sub(b.group.position);to.y=0;d=to.length();}
      const separation=getBotSeparation(b,bots.filter(other=>other.alive));
      // Combat evasions: bots perform short slides when closing distance or dodging pressure.
      if(!b.slideUntil)b.slideUntil=0;if(!b.slideCooldown)b.slideCooldown=0;
      const botGrounded=(b.group.position.y||0)<=.08&&(b.vy||0)<=.08||getSupportHeight(b.group.position.x,b.group.position.z,b.group.position.y||0,BOT_RADIUS)>=(b.group.position.y||0)-.04;
      if(nowMs>=b.slideCooldown&&nowMs>=b.slideUntil&&botGrounded&&d>3.2&&d<13&&((Math.floor(nowMs/1000+b.phase*3)%5)===0||(b.stuckTime||0)>.35)){
        b.slideUntil=nowMs+560;b.slideCooldown=nowMs+2100;
        b.slideDir=new THREE.Vector3(to.x,0,to.z).normalize();
      }
      if(d>1.25)to.normalize();else if(d>.35){to.set(-to.z,0,to.x).multiplyScalar(b.navSide||1);if(nowMs>(b.decisionAt||0)){b.navSide*=-1;b.decisionAt=nowMs+850+Math.random()*650;}}else to.set(0,0,0);
      // Progress-aware local navigation: sample several headings, reject blocked paths,
      // and choose the clear direction that makes the most progress toward the actual target.
      if(to.lengthSq()>.001){
        const feet=b.group.position.y||0,base=to.clone().normalize();
        const headings=[0,.48,-.48,.92,-.92,1.38,-1.38,Math.PI];
        let bestHeading=null,bestScore=Infinity;
        for(const angle of headings){
          const candidate=new THREE.Vector3(base.x*Math.cos(angle)-base.z*Math.sin(angle),0,base.x*Math.sin(angle)+base.z*Math.cos(angle));
          let clear=true;for(const step of [.65,1.25,1.95,2.7]){
            if(collides(b.group.position.x+candidate.x*step,b.group.position.z+candidate.z*step,BOT_RADIUS,feet,1.85)){clear=false;break;}
          }
          if(!clear)continue;
          const goalX=platforms.length&&b.parkourTarget!=null?platforms[b.parkourTarget].x:player.position.x;
          const goalZ=platforms.length&&b.parkourTarget!=null?platforms[b.parkourTarget].z:player.position.z;
          const before=Math.hypot(goalX-b.group.position.x,goalZ-b.group.position.z);
          const after=Math.hypot(goalX-(b.group.position.x+candidate.x*2.7),goalZ-(b.group.position.z+candidate.z*2.7));
          const sideBias=(angle===0?0:Math.abs(angle)*.075)+(angle<0&&b.phase%2<1?.012:0);
          const score=(before-after)*-1+sideBias;
          if(score<bestScore){bestScore=score;bestHeading=candidate;}
        }
        if(bestHeading)to.copy(bestHeading);
        else if((b.vy||0)<=.1&&performance.now()>=(b.jumpCooldown||0)){
          b.vy=BOT_JUMP_VELOCITY*.94*((mode==="bots"||mode==="potato")?BOT_AI_TUNING.jump:1);b.jumpCooldown=performance.now()+760*((mode==="bots"||mode==="potato")?BOT_AI_TUNING.reaction:1);
        }
      }
      if(separation.lengthSq()>0)to.addScaledVector(separation,1.85);
      if(to.lengthSq()>.0001){
        to.normalize();
        const bx=b.group.position.x,bz=b.group.position.z;
        const targetPlatform=platforms.length&&b.parkourTarget!=null?platforms[b.parkourTarget]:null;
        const targetTop=targetPlatform?(Number(targetPlatform.elevation)||0)+(Number(targetPlatform.height)||.6):0;
        const rise=targetPlatform?Math.max(0,targetTop-currentY):0;
        const jumpDisc=Math.max(0,BOT_JUMP_VELOCITY*BOT_JUMP_VELOCITY-2*BOT_GRAVITY*rise);
        const platformFlight=targetPlatform?(BOT_JUMP_VELOCITY+Math.sqrt(jumpDisc))/BOT_GRAVITY:0;
        const needsPlatformJump=targetPlatform&&rise>.28&&d<Math.min(10.4,BOT_SPEED*platformFlight+.45);
        const jumpObstacle=obstacles.find(o=>o.kind!=="boundary"&&! ["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape)&&
          (Number(o.elevation)||0)<.25&&(Number(o.height)||5.5)<=3.35&&obstacleContains(o,bx+to.x*1.25,bz+to.z*1.25,BOT_RADIUS+.28));
        if((needsPlatformJump||jumpObstacle)&&(b.group.position.y||0)<.12&&nowMs>=(b.jumpCooldown||0)){b.vy=BOT_JUMP_VELOCITY*((mode==="bots"||mode==="potato")?BOT_AI_TUNING.jump:1);b.jumpCooldown=nowMs+1050*((mode==="bots"||mode==="potato")?BOT_AI_TUNING.reaction:1);}
        // Bots actively wall-jump when a wall blocks their route to a higher target.
        // A stronger kick plus a short forward burst lets them climb tall modular walls
        // through repeated contacts instead of waiting until they are already falling.
        const wallContact=findWallContact(b.group,BOT_RADIUS,1.85);
        const targetElevation=player.position.y||0;
        const wantsHigherRoute=targetElevation>(b.group.position.y||0)+1.0;
        const shouldWallKick=wallContact&&((b.stuckTime||0)>.12||((b.vy||0)<-.12)||wantsHigherRoute);
        if(shouldWallKick&&nowMs>(b.wallJumpCooldown||0)){
          b.vy=Math.max(b.vy||0,BOT_JUMP_VELOCITY*1.22);
          b.wallJumpCooldown=nowMs+430;b.wallJumpAnim=.42;b.wallJumpUntil=nowMs+460;
          b.group.position.addScaledVector(wallContact.normal,.42);
          b.wallKickDir=new THREE.Vector3(to.x,0,to.z).normalize();b.stuckTime=0;
          wallJumpBurst(b.group.position.clone().add(new THREE.Vector3(0,1,0)),0xff4eaa);
        }
        // Test horizontal movement at the height the bot is rising toward this frame.
        // Without this, a platform side blocks the bot using its previous, lower feet height.
        const anticipatedFeet=(b.group.position.y||0)+Math.max(0,b.vy||0)*dt;
        const beforeMoveX=b.group.position.x,beforeMoveZ=b.group.position.z;
        const botSliding=nowMs<(b.slideUntil||0);
        const botMoveDir=botSliding&&b.slideDir?b.slideDir:to;
        const botMoveSpeed=BOT_SPEED*BOT_AI_TUNING.speed*(botSliding?1.62:1);
        moveWithCollision(b.group,botMoveDir.x*botMoveSpeed*dt,botMoveDir.z*botMoveSpeed*dt,BOT_RADIUS,anticipatedFeet);
        resolveBotWallPenetration(b);
        const moved=Math.hypot(b.group.position.x-beforeMoveX,b.group.position.z-beforeMoveZ);
        if(d>1.8&&moved<Math.max(.012,BOT_SPEED*dt*.12))b.stuckTime=(b.stuckTime||0)+dt;else b.stuckTime=0;
        if(b.stuckTime>1.0&&(b.group.position.y||0)<.25&&nowMs>=(b.jumpCooldown||0)){b.vy=BOT_JUMP_VELOCITY*1.08;b.jumpCooldown=nowMs+850;}
        if(b.stuckTime>4.2){
          // Last-resort unstuck: return to a clear point near the original spawn.
          const sx=mode==="world"?(player?.position.x||0):(b.spawnPoint?.x??0),sz=mode==="world"?(player?.position.z||0):(b.spawnPoint?.z??0);let recovered=false;
          for(let k=0;k<24;k++){const a=k*Math.PI*2/24,rr=3.5+(k%4)*.8,x=mode==="world"?sx+Math.cos(a)*rr:THREE.MathUtils.clamp(sx+Math.cos(a)*rr,-52,52),z=mode==="world"?sz+Math.sin(a)*rr:THREE.MathUtils.clamp(sz+Math.sin(a)*rr,-52,52);if(botSpawnIsClear(x,z,b)){b.group.position.set(x,0,z);b.vy=0;b.lastSafePosition={x,y:0,z};recovered=true;break;}}
          b.stuckTime=0;if(recovered){feed("BOT PATH RECOVERED");}
        }
      }
      const botOldY=b.group.position.y||0,botNextY=botOldY+(b.vy||0)*dt-.5*BOT_GRAVITY*dt*dt;
      b.vy=(b.vy||0)-BOT_GRAVITY*dt;let botLandedY=0;
      if(b.vy<=0){for(const o of obstacles){if(o.kind==="boundary"||["jump-pad","launch-pad","speed-pad","heal-station","portal","shield-dome","laser-wall","gravity-well"].includes(o.shape))continue;const bottom=Number(o.elevation)||0,top=bottom+(Number(o.height)||5.5);const overTop=obstacleContains(o,b.group.position.x,b.group.position.z,BOT_RADIUS);const crossedTop=botOldY>=top-.06&&botNextY<=top+.06;const recoveredPenetration=overTop&&botOldY<top-.06&&botOldY>=top-1.65&&botNextY<=top+.08;if(overTop&&(crossedTop||recoveredPenetration))botLandedY=Math.max(botLandedY,top);}}
      if(botNextY<=botLandedY){b.group.position.y=botLandedY;b.vy=0;}else if(botNextY<=0){b.group.position.y=0;b.vy=0;}else b.group.position.y=botNextY;
      resolveBotWallPenetration(b);
      keepBotUprightAndSupported(b);
      // The visible character rig faces local -Z (its model is rotated by PI), so use the inverse look-at yaw.
      const faceX=player.position.x-b.group.position.x,faceZ=player.position.z-b.group.position.z;b.group.rotation.y=Math.atan2(-faceX,-faceZ);b.group.rotation.x=0;b.group.rotation.z=0;b.step+=dt*(d>2?10:4);
      const botSliding=nowMs<(b.slideUntil||0);
      b.limbs.forEach((limb,i)=>{limb.rotation.x=b.wallJumpAnim>0?(i<2?-.95:.7):(botSliding?(i<2?.9:-.18):Math.sin(b.step+(i%2)*Math.PI)*.48);});if(botSliding){b.torso.rotation.x=.22;}else if(b.wallJumpAnim>0){b.wallJumpAnim=Math.max(0,b.wallJumpAnim-dt);b.torso.rotation.x=-.18;}else b.torso.rotation.x=0;
      b.phase+=dt;if(!b.friendly&&d<1.75&&player.position.y>=1.95)b.phase=0;if(!b.friendly&&d<1.75&&player.position.y<1.95&&b.phase>1.15){b.phase=0;applyIncomingDamage(7);damageFlash();triggerCameraShake(.85);sfx("hurt");burst(player.position.clone().add(new THREE.Vector3(0,1,0)),0xb94c6e,4,1.25);}
    }
  }

  // Hard player/bot capsule separation: bots can never occupy the player body volume.
  for(const bot of bots){if(!bot.alive)continue;const dx=bot.group.position.x-player.position.x,dz=bot.group.position.z-player.position.z,dist=Math.hypot(dx,dz),minDist=PLAYER_RADIUS+(bot.radius||BOT_RADIUS)+.12;if(dist<minDist&&Math.abs((bot.group.position.y||0)-player.position.y)<1.9){const nx=dist>.001?dx/dist:Math.cos(bot.phase||0),nz=dist>.001?dz/dist:Math.sin(bot.phase||0),push=minDist-dist+.025;const bx=bot.group.position.x+nx*push,bz=bot.group.position.z+nz*push;if(!collides(bx,bz,BOT_RADIUS,bot.group.position.y||0,1.95)){bot.group.position.x=bx;bot.group.position.z=bz;}else if(!bot.friendly){const px=player.position.x-nx*push,pz=player.position.z-nz*push;if(!collides(px,pz,PLAYER_RADIUS,player.position.y,1.85)){player.position.x=px;player.position.z=pz;}}}}
  if(mode==="bots"||mode==="potato"||mode==="world"||(mode==="lan"&&bots.some(bot=>bot.lobbyBot))){
    const alive=bots.filter(bot=>bot.alive&&(mode!=="lan"||bot.lobbyBot));
    // Several small horizontal passes prevent the crowd solver from leaving a stack of bots
    // when three or more agents arrive at the same narrow doorway or spawn point.
    for(let pass=0;pass<5;pass++)for(let i=0;i<alive.length;i++)for(let j=i+1;j<alive.length;j++){
      const a=alive[i],b=alive[j],dx=a.group.position.x-b.group.position.x,dz=a.group.position.z-b.group.position.z;
      const distance=Math.hypot(dx,dz),minDistance=BOT_SEPARATION+.12;if(distance>=minDistance)continue;
      const angle=distance<.001?((i+1)*2.399+(j+1)*.917):Math.atan2(dz,dx);
      const ux=Math.cos(angle),uz=Math.sin(angle),push=(minDistance-distance)*.56;
      const candidates=[
        [a,a.group.position.x+ux*push,a.group.position.z+uz*push],
        [b,b.group.position.x-ux*push,b.group.position.z-uz*push]
      ];
      for(const [bot,x,z] of candidates){
        const y=bot.group.position.y||0;
        if(!collides(x,z,BOT_RADIUS,y,1.95))bot.group.position.set(x,y,z);
      }
    }
    for(const bot of alive){
      resolveBotWallPenetration(bot);
      keepBotUprightAndSupported(bot);
      // If the crowd solver cannot free a bot after prolonged contact, relocate it to a
      // verified nearby pocket rather than allowing a permanent floor pile-up.
      if((bot.stuckTime||0)>2.6){
        let freed=false;
        for(let ring=1;ring<=14&&!freed;ring++)for(let spoke=0;spoke<24&&!freed;spoke++){
          const angle=spoke*Math.PI/12,r=ring*1.05;
          const x=THREE.MathUtils.clamp(bot.group.position.x+Math.cos(angle)*r,-ARENA+2,-ARENA+2+2*(ARENA-2));
          const z=THREE.MathUtils.clamp(bot.group.position.z+Math.sin(angle)*r,-ARENA+2,ARENA-2);
          if(botSpawnIsClear(x,z,bot)){bot.group.position.set(x,0,z);bot.vy=0;bot.stuckTime=0;bot.lastSafePosition={x,y:0,z};freed=true;}
        }
      }
    }
  }
  const remainingLoot=[];
  for(const item of lootItems){
    item.phase+=dt;item.group.rotation.y+=dt*(item.kind==="token"?1.7:2.2);item.group.position.y=item.baseY+Math.sin(item.phase*2.1)*.12;
    item.group.scale.setScalar(1+Math.sin(item.phase*4.2)*.075);
    let itemDistance=Math.hypot(player.position.x-item.group.position.x,player.position.z-item.group.position.z);
    if(player.position.y<.12&&nowMs<magnetBoostUntil&&itemDistance<8){const pull=Math.min(1,dt*3.8);item.group.position.x+=(player.position.x-item.group.position.x)*pull;item.group.position.z+=(player.position.z-item.group.position.z)*pull;itemDistance=Math.hypot(player.position.x-item.group.position.x,player.position.z-item.group.position.z);}
    if(player.position.y<.12&&itemDistance<(nowMs<magnetBoostUntil?1.35:1.15)){collectPickup(item);disposeLootGroup(item.group);continue;}
    remainingLoot.push(item);
  }
  lootItems=remainingLoot;
  for(const spawner of itemSpawners){if(nowMs>=spawner.nextAt){spawnPickup(spawner.kind,spawner.x,spawner.z);spawner.nextAt=nowMs+spawner.interval*1000;}}
  if(nowMs-lastHudUpdate>250){
    lastHudUpdate=nowMs;const elapsed=Math.max(0,Math.floor((nowMs-matchStartedAt)/1000));
    $("matchTime").textContent=`${String(Math.floor(elapsed/60)).padStart(2,"0")}:${String(elapsed%60).padStart(2,"0")}`;
    $("botsAlive").textContent=String(bots.filter(b=>b.alive).length).padStart(2,"0");$("pickupCount").textContent=String(lootItems.length).padStart(2,"0");
    updateComboHUD(nowMs);
  }
  for(const p of particles){p.mesh.position.addScaledVector(p.v,dt);p.v.y-=7*dt;p.life-=dt;p.mesh.material.opacity=Math.max(0,p.life/.7);}
  particles=particles.filter(p=>{if(p.life<=0){scene.remove(p.mesh);p.mesh.geometry.dispose();p.mesh.material.dispose();return false;}return true;});
  if(mode==="lan"||mode==="world"){networkAccum+=dt;if(networkAccum>=1/15){sendState();networkAccum=0;}}
}
function distancePointSegment(point,a,b){const ab=b.clone().sub(a),t=THREE.MathUtils.clamp(point.clone().sub(a).dot(ab)/(ab.lengthSq()||1),0,1);return point.distanceTo(a.clone().addScaledVector(ab,t));}
function animate(timestamp=performance.now()){if(!running||paused)return;gameRaf=requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.04);update(dt);const interval=mode==="potato"?1000/30:(fpsLimit?1000/fpsLimit:0);if(!interval||timestamp-lastRenderAt>=interval){renderer.render(scene,camera);lastRenderAt=timestamp;}}
function pauseGame(source="manual"){
  if(!running||paused)return;paused=true;pauseSource=source;keys={};pauseStartedAt=performance.now();clock.stop();cancelAnimationFrame(gameRaf);gameRaf=0;document.exitPointerLock?.();
  $("pauseOverlay").classList.toggle("hidden",source==="tutorial");
}
function resumeGame(){
  if(!running||!paused||minigameFinished||!$("shopOverlay").classList.contains("hidden"))return;
  if(pauseStartedAt){const pausedFor=performance.now()-pauseStartedAt;matchStartedAt+=pausedFor;lastSurvivalXpAt+=pausedFor;if(activeMinigame)minigameStartAt+=pausedFor;pauseStartedAt=0;}
  paused=false;pauseSource=null;$("pauseOverlay").classList.add("hidden");clock.start();animate();
}
const MINIGAME_CONFIG={
  "bot-blitz":{title:"BOT BLITZ",objective:"DISABLE 12 BOTS",target:12,duration:120000},
  "last-stand":{title:"LAST STAND",objective:"SURVIVE THE WAVE",target:90,duration:90000},
  "parkour-run":{title:"PARKOUR RUN",objective:"WALL JUMP · RIDE · BALANCE · REACH 8 CHECKPOINTS",target:8,duration:150000}
};
function updateMinigameHUD(now=performance.now()){
  if(!activeMinigame||minigameFinished)return;
  const config=MINIGAME_CONFIG[activeMinigame];if(!config)return;
  const elapsed=Math.max(0,now-minigameStartAt),remaining=Math.max(0,minigameTimeLimit-elapsed);
  $("minigameTitle").textContent=config.title;$("minigameObjective").textContent=config.objective;
  $("minigameProgress").textContent=activeMinigame==="last-stand"?`${Math.floor(elapsed/1000)} / ${Math.floor(minigameTimeLimit/1000)} SEC`:activeMinigame==="parkour-run"?`CHECKPOINT ${Math.min(minigameProgress+1,config.target)} / ${config.target}`:`${minigameProgress} / ${config.target}`;
  $("minigameTimeBar").style.width=`${Math.max(0,remaining/minigameTimeLimit*100)}%`;
  if(activeMinigame==="last-stand"&&remaining<=0)finishMiniGame(true,"You survived the full wave.");
  else if(remaining<=0)finishMiniGame(false,"Time ran out before the objective was complete.");
  else if(activeMinigame!=="last-stand"&&minigameProgress>=config.target)finishMiniGame(true,activeMinigame==="parkour-run"?"Course cleared":"Objective completed.");
}
function finishMiniGame(won,detail=""){
  if(!activeMinigame||minigameFinished)return;
  minigameFinished=true;if(won)recordCareer("wins");showMvpAward();paused=true;pauseSource="minigame";clock?.stop();cancelAnimationFrame(gameRaf);gameRaf=0;
  $("minigameEndKicker").textContent=won?"CHALLENGE COMPLETE":"CHALLENGE OVER";
  $("minigameEndTitle").textContent=won?"ARENA CLEARED":"CHALLENGE ENDED";
  const coinReward=won?100:15,xpReward=won?120:25;if(!rewardsDisabled())coins+=coinReward;awardXP(xpReward,won?"ARCADE VICTORY":"ARCADE PARTICIPATION");saveWallet();updateWalletUI();
  let resultDetail=detail;
  if(activeMinigame==="parkour-run"&&won){const elapsed=(performance.now()-minigameStartAt)/1000;let best=Infinity;try{best=Number(localStorage.getItem("neonArenaParkourBest"))||Infinity;if(elapsed<best){best=elapsed;localStorage.setItem("neonArenaParkourBest",String(best));}}catch{}resultDetail=`${detail} · TIME ${elapsed.toFixed(1)}s · BEST ${Number.isFinite(best)?best.toFixed(1):elapsed.toFixed(1)}s`;}
  $("minigameEndDetail").textContent=`${resultDetail} +${coinReward} COINS · +${xpReward} XP`;
  $("minigameEndOverlay").classList.remove("hidden");document.exitPointerLock?.();
}
async function startMiniGame(id){
  const config=MINIGAME_CONFIG[id];if(!config)return;
  lastMinigameId=id;
  if(id==="parkour-run"){if(!parkourPreviousArena)parkourPreviousArena=cloneArena(selectedArena);selectedArena=makeParkourChallengeArena();}
  const gameMode=id==="parkour-run"?"parkour":"bots";await start(gameMode,id);
  if(!running)return;
  minigameStartAt=performance.now();minigameTimeLimit=config.duration;minigameProgress=0;minigameFinished=false;pauseStartedAt=0;
  $("minigameHUD").classList.remove("hidden");$("minigameEndOverlay").classList.add("hidden");updateMinigameHUD(minigameStartAt);
  if(id==="parkour-run"){feed("PARKOUR RUN · HIT EVERY CHECKPOINT · GO!");}
  else if(id==="last-stand"){spawnBots(8);feed("LAST STAND · SURVIVE FOR 90 SECONDS");}
  else feed("BOT BLITZ · TAKE DOWN 12 BOTS");
}

async function start(which,minigameId=null){
  if(which==="lan" && !(await requireNeonAuth())) return;
  if(!(await startNeonPlaySession()))return;
  requestedCallsign=(($("callsign")?.value||"PLAYER").trim()||"PLAYER").slice(0,14);
  if(renderer){
    if(socket){stopAnnouncingMusic();socket.close();socket=null;}
    if(document.pointerLockElement)document.exitPointerLock();
    for(const remote of remotes.values())scene?.remove(remote.group);remotes.clear();
    renderer.domElement.remove();renderer.dispose();renderer=null;scene=null;camera=null;player=null;
  }
  mode=which;shopAdElapsedMs=0;shopAdShowing=false;$("shopAdOverlay")?.classList.add("hidden");gripHeld=false;worldMiningHeld=false;worldMineCooldown=0;worldCraftingOpen=false;const staleCraftPanel=$("worldCraftingPanel");if(staleCraftPanel){staleCraftPanel.classList.add("hidden");staleCraftPanel.style.display="none";}activeMinigame=minigameId;if(which==="world"){worldClockSeconds=0;worldWasNight=false;worldSeed=(($("worldSeedInput")?.value||"NEON-001").trim()||"NEON-001").slice(0,28);worldChunks.clear();worldBlockMeshes=[];try{worldPlacedBlocks=JSON.parse(localStorage.getItem("neonWorldPlacedBlocks:"+worldSeed)||"[]");worldTools={axe:false,pickaxe:false,craftingTable:0,...JSON.parse(localStorage.getItem("neonWorldTools:"+worldSeed)||"{}")} ;worldExpedition={mined:0,biomes:["PLAINS"],crafted:0,rewardClaimed:false,...JSON.parse(localStorage.getItem("neonWorldExpedition:"+worldSeed)||"{}")} ;}catch{worldPlacedBlocks=[];worldTools={axe:false,pickaxe:false,craftingTable:0};}}deathInProgress=false;recordCareer("matches");matchKills=0;matchDeaths=0;matchDamage=0;matchEmotes=0;$("killFeed")?.replaceChildren();$("mvpAward")?.classList.add("hidden");minigameFinished=false;minigameProgress=0;pauseStartedAt=0;pauseSource=null;running=true;paused=false;cancelAnimationFrame(gameRaf);gameRaf=0;$("pauseOverlay").classList.add("hidden");$("settingsOverlay")?.classList.add("hidden");collectionStreak=0;collectionStreakUntil=0;updateComboHUD();networkAccum=0;obstacles=[];bots=[];shots=[];particles=[];lootItems=[];tacticalProjectiles=[];itemSpawners=[];arenaSpawnerGroup=null;cameraShake=0;gunKick=0;lastBlurPosition=null;playerTrailTimer=0;playerTrailHue=0;lastTrailPosition=null;currentMusicByPlayer.clear();health=100;shield=getMaxShield();stamina=100;sanity=100;score=0;matchStartedAt=performance.now();lastSurvivalXpAt=matchStartedAt;lastHudUpdate=0;speedBoostUntil=magnetBoostUntil=damageBoostUntil=0;speedBoostMultiplier=1.4;$("score").textContent="00";updateMatchRank();updateWalletUI();closeShop();
  $("menu").classList.add("hidden");$("gameUI").classList.remove("hidden");$("gameUI").style.zIndex="1";$("mobileControls").classList.toggle("hidden",!mobileModeEnabled);
  $("minigameEndOverlay").classList.add("hidden");$("minigameHUD").classList.toggle("hidden",!activeMinigame);$("worldMaterials")?.classList.toggle("hidden",which!=="world");
  const modeName=which==="bots"?"BOT SKIRMISH":which==="potato"?"POTATO MODE":which==="parkour"?"PARKOUR RUN":which==="world"?`WORLD MODE · SEED ${worldSeed}`:"ONLINE FREE-FOR-ALL";
  $("modeLabel").textContent=`${activeMinigame?MINIGAME_CONFIG[activeMinigame].title:modeName} · ${selectedArena.name}`;$("modeLabel").style.display="none";
  $("pauseRoomInfo")?.classList.toggle("hidden",which!=="lan"&&which!=="world");
  if($("pauseRoomCode"))$("pauseRoomCode").textContent=(which==="lan"||which==="world")?(multiplayerConfig.roomCode||"LOBBY"):"";
  $("copyRoomInvitePauseBtn")?.classList.toggle("hidden",which!=="lan"&&which!=="world");
  try{
    buildArena();updateHealth();clock.start();
  }catch(error){
    endNeonPlaySession();running=false;activeMinigame=null;minigameFinished=false;
    if(renderer){renderer.domElement.remove();renderer.dispose();renderer=null;}
    scene=null;camera=null;player=null;obstacles=[];bots=[];shots=[];particles=[];lootItems=[];itemSpawners=[];$("minigameHUD").classList.add("hidden");
    $("gameUI").classList.add("hidden");$("menu").classList.remove("hidden");
    $("connectionNote").textContent=`Could not create the arena: ${error.message||"WebGL initialization failed"}. Enable WebGL or try a supported browser.`;
    return;
  }
  if(which==="lan"||(which==="world"&&!!getNeonAuthToken()))connectLAN();
  animate();
  showFirstPlayTutorial();
  if($("hint"))$("hint").style.display="none";
}
function stop(){endNeonPlaySession();gripHeld=false;$("touchGrip")?.classList.remove("is-held");worldMiningHeld=false;worldCraftingOpen=false;const craftPanel=$("worldCraftingPanel");if(craftPanel){craftPanel.classList.add("hidden");craftPanel.style.display="none";}
  running=false;paused=false;pauseSource=null;activeMinigame=null;minigameFinished=false;shopAdElapsedMs=0;shopAdShowing=false;$("shopAdOverlay")?.classList.add("hidden");
  clearParkourCheckpoints();if(parkourPreviousArena){selectedArena=parkourPreviousArena;parkourPreviousArena=null;updateActiveArenaLabel();}
  $("minigameHUD").classList.add("hidden");$("minigameEndOverlay").classList.add("hidden");cancelAnimationFrame(gameRaf);gameRaf=0;$("pauseOverlay").classList.add("hidden");
  if(socket){stopAnnouncingMusic();socket.close();socket=null;}
  if(document.pointerLockElement)document.exitPointerLock();
  for(const r of remotes.values())scene?.remove(r.group);remotes.clear();currentMusicByPlayer.clear();myId=null;
  if(renderer){renderer.domElement.remove();renderer.dispose();renderer=null;}
  scene=null;obstacles=[];bots=[];shots=[];particles=[];lootItems=[];tacticalProjectiles=[];itemSpawners=[];arenaSpawnerGroup=null;cameraShake=0;gunKick=0;lastBlurPosition=null;closeShop();$("mobileControls").classList.add("hidden");keys={};
  $("gameUI").classList.add("hidden");$("menu").classList.remove("hidden");
}
let preMatchShopAdNode=null,preMatchShopAdPending=null;
function requestPreMatchShopAd(launch){
  if(typeof careerProfile!=="undefined"&&careerProfile.shopNoAds===true){launch();return;}
  if(!preMatchShopAdNode){
    const overlay=document.createElement("div");overlay.id="preMatchShopAd";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.style.cssText="position:fixed;inset:0;z-index:9998;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(2,8,18,.9);backdrop-filter:blur(9px)";
    const card=document.createElement("section");card.style.cssText="width:min(520px,100%);padding:28px;border:1px solid #35e8ff;border-radius:22px;background:linear-gradient(145deg,#101b3c,#080d1d 72%);box-shadow:0 0 45px #00d9ff35;color:#fff;text-align:center;font-family:inherit";
    card.innerHTML='<div style="font-size:12px;letter-spacing:3px;color:#53eaff;font-weight:900">NEONARENA MARKETPLACE</div><div style="font-size:48px;margin:12px 0">🪙 ✦ ⚡</div><h2 style="font-size:clamp(24px,5vw,34px);margin:8px 0;color:#fff">POWER UP BEFORE YOU PLAY</h2><p style="color:#c8d6f2;line-height:1.6;margin:0 auto 22px;max-width:390px">Check out the shop for coin bundles, gear, upgrades and special offers before your next match.</p><div style="display:grid;gap:10px"><button id="preMatchShopVisit" type="button" style="padding:14px;border:0;border-radius:12px;background:linear-gradient(90deg,#00d957,#00b8a9);color:#03130d;font-weight:1000;font-size:15px;cursor:pointer">✦ VISIT THE SHOP</button><button id="preMatchShopContinue" type="button" style="padding:13px;border:1px solid #59708f;border-radius:12px;background:#17233a;color:#fff;font-weight:900;cursor:pointer">CONTINUE TO GAME</button></div><small style="display:block;margin-top:16px;color:#8ea4c7">Shop promotion · No external advertisement</small>';
    overlay.append(card);document.body.append(overlay);preMatchShopAdNode=overlay;
    card.querySelector('#preMatchShopVisit').addEventListener('click',()=>openShop());
    card.querySelector('#preMatchShopContinue').addEventListener('click',()=>{const next=preMatchShopAdPending;preMatchShopAdPending=null;overlay.style.display='none';if(next)next();});
  }
  preMatchShopAdPending=launch;preMatchShopAdNode.style.display="flex";
}

$("soloBtn").onclick=()=>{requestPreMatchShopAd(()=>start("bots"));};$("potatoModeBtn")?.addEventListener("click",()=>start("potato"));$("worldModeBtn")?.addEventListener("click",()=>{if(matchMedia("(max-width: 800px), (pointer: coarse)").matches){$("connectionNote").textContent="World Mode is available on PC only. Try Potato Mode on this device!";return;}multiplayerConfig={serverUrl:$("serverAddress")?.value.trim()||"",roomCode:$("roomCode")?.value.trim()||"WORLD"};start("world");});$("pauseShopBtn")?.addEventListener("click",()=>{if(paused){$("pauseOverlay").classList.add("hidden");paused=false;pauseSource=null;}openShop();});$("lanBtn").onclick=()=>{const serverUrl=$("serverAddress")?.value.trim()||"";if(location.protocol==="file:"&&!serverUrl){$("roomStatus").textContent="Standalone HTML needs a public game server address for online play.";return;}requestPreMatchShopAd(()=>{multiplayerConfig={serverUrl,roomCode:$("roomCode")?.value.trim()||"LOBBY"};start("lan");});};$("leaveBtn").onclick=stop;
initDeviceFormFactor();
initRhythmRush();
initGameOverlays();
window.addEventListener("keydown",e=>{
  if(shopAdShowing){e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();return;}
  // Chat gets first priority, even if the match has paused or lost focus.
  if((e.key==="Escape"||e.code==="Escape")&&$("chatPanel")?.classList.contains("chat-open")){
    e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();setChatOpen(false);return;
  }
  if((e.key!=="Escape"&&e.code!=="Escape")||!running)return;
  e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
  if(!$('settingsOverlay').classList.contains('hidden')){closeSettings();return;}
  if(!$("inventoryOverlay").classList.contains("hidden")){closeInventory();return;}
  if(!$("shopOverlay").classList.contains("hidden")){closeShop();return;}
  if(minigameFinished)return;
  if(paused)resumeGame();else pauseGame("escape");
},true);
document.addEventListener("keydown",e=>{
  // Never consume typing/navigation keys while the player is editing a form field.
  // In particular, Space must insert a normal space in the main-menu text boxes.
  const typingTarget=e.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]');
  if(typingTarget||e.target?.isContentEditable)return;
  const chatPanel=$("chatPanel"),chatOpen=!!chatPanel?.classList.contains("chat-open");
  // While chat is open, no gameplay key (WASD, jump, inventory, emotes, etc.) may fire.
  if(chatOpen){if(e.target!==$("chatInput")&&e.code!=="Escape")return; if(e.target===$("chatInput"))return;}
  if(running&&!paused&&!e.repeat&&!e.target?.matches("input,textarea,select")&&e.code==="KeyG"){e.preventDefault();triggerEmote("wave");return;}

  if(running&&!paused&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.code==="KeyT"&&!e.target?.matches("input,textarea,select")){e.preventDefault();setChatOpen(!chatOpen);return;}
  if(chatOpen&&e.code==="Escape"){e.preventDefault();e.stopPropagation();setChatOpen(false);return;}
  if(chatOpen&&e.target!==$("chatInput"))return;
  // Keep movement input reliable on desktop even when pointer lock is not active.
  // Pointer lock is only needed for mouse-look; WASD and jump remain ordinary keyboard input.
  const editorActive=!running&&!$("arenaPanel").classList.contains("hidden")&&!$("menu").classList.contains("hidden");
  const editingField=["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName);
  if(editorActive&&!editingField&&(e.ctrlKey||e.metaKey)&&e.code==="KeyZ"){e.preventDefault();undoEditorAction();return;}
  if(editorActive&&!editingField&&(e.ctrlKey||e.metaKey)&&e.code==="KeyY"){e.preventDefault();redoEditorAction();return;}
  if(editorActive&&!editingField&&editorSelection){
    if(e.code==="Delete"||e.code==="Backspace"){e.preventDefault();deleteSelectedEditorObject();return;}
    if((e.ctrlKey||e.metaKey)&&e.code==="KeyD"){e.preventDefault();duplicateSelectedEditorObject();return;}
    if(e.code==="KeyR"){e.preventDefault();$("rotateSelectedEditorBtn").click();return;}
    const nudge={ArrowLeft:"nudgeLeftBtn",ArrowRight:"nudgeRightBtn",ArrowUp:"nudgeUpBtn",ArrowDown:"nudgeDownBtn"}[e.code];if(nudge){e.preventDefault();$(nudge).click();return;}
  }
  if(e.code==="KeyE"&&running&&!editingField){e.preventDefault();if(!$("inventoryOverlay").classList.contains("hidden")){closeInventory();return;}if(paused)return;openInventory();return;}
  if(e.code==="KeyP"&&running){e.preventDefault();if(!$("shopOverlay").classList.contains("hidden"))return;paused?resumeGame():pauseGame();return;}
  if(paused)return;
  if(running&&mode==="world"&&!chatOpen&&e.code==="KeyB"){e.preventDefault();worldMineOrBuild(true);return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="Digit1"){worldSelectedBuild="wood";feed("BUILD BLOCK · WOOD");return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="Digit2"){worldSelectedBuild="stone";feed("BUILD BLOCK · STONE");return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="Digit3"){worldSelectedBuild="dirt";feed("BUILD BLOCK · DIRT");return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="Digit4"){worldSelectedBuild="sand";feed("BUILD BLOCK · SAND");return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="Digit5"){worldSelectedBuild=worldTools.craftingTable?"table":"wood";feed(worldTools.craftingTable?"BUILD BLOCK · CRAFTING TABLE":"CRAFT A TABLE FIRST");return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="KeyC"){e.preventDefault();toggleWorldCrafting();return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="KeyF"){e.preventDefault();worldMineOrBuild(false);return;}
  if(running&&mode==="world"&&!chatOpen&&e.code==="KeyN"){e.preventDefault();myHome.buildMaterials=myHome.buildMaterials||{wood:0,stone:0,dirt:0};for(const k of ["wood","stone","dirt","sand","coal","iron","copper","crystal"]){myHome.buildMaterials[k]=(myHome.buildMaterials[k]||0)+(worldMaterials[k]||0);worldMaterials[k]=0;}saveHome();worldSaveMaterials();feed("MATERIALS STORED IN MY HOME · BUILD RESOURCES READY");return;}
  if(running&&e.code==="KeyG"){e.preventDefault();useInventoryItem("grenade");return;}
  if(running&&e.code==="KeyH"){e.preventDefault();useInventoryItem("medkit");return;}
  if(running&&e.code==="KeyJ"){e.preventDefault();useInventoryItem("shield");return;}
  if(running&&/^F[1-5]$/.test(e.code)){e.preventDefault();const id=quickSlots[Number(e.code.slice(1))-1];if(id)useInventoryItem(id);return;}
  if(running&&/^Digit[1-5]$/.test(e.code)){
    const slot=Number(e.code.slice(5))-1,weaponKey=Object.keys(WEAPON_CATALOG)[slot];
    if(weaponKey&&unlockedWeapons.includes(weaponKey)){e.preventDefault();equipWeapon(weaponKey);}
    return;
  }
  if(e.code==="Space"&&!keys.Space){jumpPressSerial++;}keys[e.code]=true;if(running&&(e.code==="Space"||e.code==="ShiftLeft"||e.code==="ShiftRight"))e.preventDefault();
});
document.addEventListener("keyup",e=>{keys[e.code]=false;if(e.code==="Space"&&player?.userData)player.userData.wallJumpReady=true;});
// Losing the tab/window freezes the match; returning never auto-resumes it.
const pauseForFocusLoss=()=>{
  const coarsePointer=window.matchMedia?.("(pointer: coarse)").matches;
  if(!running||mobileModeEnabled||coarsePointer)return;
  if(!paused)pauseGame("focus");else if(pauseSource==="shop")pauseSource="focus";
};
window.addEventListener("blur",pauseForFocusLoss);
document.addEventListener("visibilitychange",()=>{if(document.hidden)pauseForFocusLoss();});
window.addEventListener("pagehide",pauseForFocusLoss);
document.addEventListener("mousemove",e=>{if(document.pointerLockElement&&running){yaw-=e.movementX*.0022;pitch-=e.movementY*.0022;pitch=THREE.MathUtils.clamp(pitch,-1.35,1.35);}});
document.addEventListener("mousedown",event=>{if(!running||paused||mobileModeEnabled||event.target?.closest?.("button")||event.target?.closest?.("#shopOverlay"))return;if(event.button===2&&mode!=="world"){event.preventDefault();gripHeld=true;return;}if(mode==="world"){
  if(event.button===0){event.preventDefault();worldMiningHeld=true;if(!document.pointerLockElement)renderer?.domElement.requestPointerLock?.();return;}
  if(event.button===2){event.preventDefault();worldMineOrBuild(true);return;}
  return;
 }if(event.button!==0)return;if(!document.pointerLockElement){renderer?.domElement.requestPointerLock?.();return;}fire();});
document.addEventListener("mouseup",event=>{if(event.button===0)worldMiningHeld=false;if(event.button===2)gripHeld=false;});
document.addEventListener("contextmenu",event=>{if(running)event.preventDefault();});
window.addEventListener("blur",()=>{worldMiningHeld=false;gripHeld=false;$("touchGrip")?.classList.remove("is-held");});
document.addEventListener("pointerlockchange",()=>{
  if($("hint"))$("hint").style.display="none";
  // On desktop, losing pointer lock while actively playing should pause rather
  // than leave a cursor-lock prompt over the game. Mobile keeps its touch flow.
  const coarsePointer=window.matchMedia?.("(pointer: coarse)").matches;
  // Exiting pointer lock is intentional while the player is typing in chat.
  if(running&&!paused&&!mobileModeEnabled&&!coarsePointer&&!document.pointerLockElement&&!$("chatPanel")?.classList.contains("chat-open"))pauseGame("focus");
});
addEventListener("resize",()=>{
  if(camera&&renderer){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);}
  if(editorCamera&&editorRenderer&&$("arena3dEditor")){const host=$("arena3dEditor");editorCamera.aspect=Math.max(1,host.clientWidth)/Math.max(1,host.clientHeight);editorCamera.updateProjectionMatrix();editorRenderer.setSize(host.clientWidth,host.clientHeight);}
});
updateActiveArenaLabel();
updateWalletUI();
initMusic();

if($("chatSend")){
  window.addEventListener("keydown",e=>{if(e.key==="Tab"&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.repeat&&!e.target?.matches('input,textarea,select,[contenteditable="true"]')){e.preventDefault();$("playerRoster")?.classList.toggle("visible");updateRoster();}});
  $("chatSend").addEventListener("click",sendChat);
  $("chatToggleBtn")?.addEventListener("click",()=>setChatOpen(!$("chatPanel")?.classList.contains("chat-open")));
  $("chatCloseBtn")?.addEventListener("click",()=>setChatOpen(false));
  $("chatInput").addEventListener("keydown",e=>{
    e.stopPropagation();
    if(e.key==="Enter"&&!e.isComposing&&!e.repeat){e.preventDefault();sendChat();}
    else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();setChatOpen(false);}
  });
  $("chatInput").addEventListener("keyup",e=>{e.stopPropagation();});
  $("chatInput").addEventListener("blur",()=>{if($("chatPanel")?.classList.contains("chat-open"))for(const key of Object.keys(keys))keys[key]=false;});
}


// Guest mode: no registration, login, or database is required.
let currentGamerDACAccount={id:null,username:"GUEST"};
let accountStateReady=true;
function requireGamerDACAccount(){return true;}

window.addEventListener("neon-playtime-warning",event=>{const used=Number(event.detail?.minutesUsed)||27000;const remaining=Math.max(0,Math.floor((30000-used)/60));feed(`PLAYTIME NOTICE · ${remaining} HOURS REMAINING THIS MONTH`);});
window.addEventListener("neon-playtime-blocked",event=>{alert(event.detail?.message||"Your monthly playtime limit has been reached.");});
window.addEventListener("neon-playtime-limit",event=>{alert(event.detail?.message||"Your monthly playtime limit has been reached.");stop();});
window.addEventListener("neon-auth-signout",()=>{if(socket&&socket.readyState<2)socket.close(1000,"Player signed out.");stop();});



// Friends panel: deliberately click-opened; no keyboard shortcut is registered.
(()=>{
 const byId=id=>document.getElementById(id);let selectedFriend=null,refreshTimer=null,searchTimer=null;
 const status=msg=>{const el=byId('friendsStatus');if(el)el.textContent=msg||'';};
 async function api(path,options={}){
  const token=getNeonAuthToken();if(!token)throw new Error('Sign in to use Friends.');
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`,...(options.headers||{})}});
  const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||`Request failed (${response.status}).`);return data;
 }
 function row(name,sub,buttonText,action,online=false){const el=document.createElement('div');el.className='friend-row';const label=document.createElement('span');label.textContent=name+(sub?` · ${sub}`:'');const b=document.createElement('button');b.type='button';b.textContent=buttonText;b.addEventListener('click',action);el.append(label,b);return el;}
 async function loadFriends(){try{const data=await api('/api/friends');const incoming=byId('friendsIncoming'),list=byId('friendsList');incoming.replaceChildren();list.replaceChildren();(data.incoming||[]).forEach(f=>incoming.append(row(f.username,'REQUEST','ACCEPT',async()=>{try{await api(`/api/friends/${encodeURIComponent(f.id)}/accept`,{method:'POST',body:'{}'});await loadFriends();}catch(e){status(e.message);}})));(data.outgoing||[]).forEach(f=>incoming.append(row(f.username,'PENDING','SENT',()=>{},false)));(data.friends||[]).forEach(f=>list.append(row(f.username,f.online?'ONLINE':'OFFLINE','CHAT',()=>selectFriend(f),f.online)));status('Friends synced.');}catch(e){status(e.message);}}
 async function searchPlayers(){const q=byId('friendsSearch').value.trim(),root=byId('friendsResults');root.replaceChildren();if(q.length<2){if(q.length)status('Type at least 2 characters to search.');return;}status('Searching players…');try{const data=await api(`/api/friends/search?q=${encodeURIComponent(q)}`);(data.players||[]).forEach(player=>{const action=player.status==='none'?async()=>{try{await api('/api/friends/request',{method:'POST',body:JSON.stringify({userId:player.id})});status(`Friend request sent to ${player.username}.`);await searchPlayers();await loadFriends();}catch(e){status(e.message);}}:()=>{};root.append(row(player.username,player.status==='none'?'PLAYER':'ALREADY LINKED',player.status==='none'?'ADD':player.status.toUpperCase(),action));});if(!root.children.length)status('No matching players found. Try another username.');else status(`${root.children.length} player(s) found.`);}catch(e){status(e.message);}}
 async function selectFriend(friend){selectedFriend=friend;byId('friendsChatTitle').textContent=`CHAT · ${friend.username}`;await loadMessages();}
 async function loadMessages(){if(!selectedFriend)return;try{const data=await api(`/api/friends/${encodeURIComponent(selectedFriend.id)}/messages`);const root=byId('friendsMessages');root.replaceChildren();(data.messages||[]).forEach(m=>{const el=document.createElement('div');el.className='friend-message'+(m.sender_id===getNeonAuthUser()?.id?' mine':'');el.textContent=m.body;const time=document.createElement('small');time.textContent=new Date(m.created_at).toLocaleString();el.append(time);root.append(el);});root.scrollTop=root.scrollHeight;if(!root.children.length){const empty=document.createElement('div');empty.id='friendsEmpty';empty.textContent='No messages yet. Say hello!';root.append(empty);}}catch(e){status(e.message);}}
 function open(){byId('friendsOverlay').classList.remove('hidden');if(!getNeonAuthToken()){status('Sign in to send requests and chat.');return;}loadFriends();clearInterval(refreshTimer);refreshTimer=setInterval(()=>{loadFriends();if(selectedFriend)loadMessages();},5000);}
 function close(){byId('friendsOverlay').classList.add('hidden');clearInterval(refreshTimer);refreshTimer=null;}
 byId('friendsOpenBtn')?.addEventListener('click',open);byId('friendsCloseBtn')?.addEventListener('click',close);byId('friendsOverlay')?.addEventListener('click',e=>{if(e.target===byId('friendsOverlay'))close();});
 byId('friendsSearch')?.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(searchPlayers,220);});byId('friendsSearchForm')?.addEventListener('submit',e=>{e.preventDefault();clearTimeout(searchTimer);searchPlayers();});
 byId('friendsCompose')?.addEventListener('submit',async e=>{e.preventDefault();if(!selectedFriend){status('Choose an accepted friend first.');return;}const input=byId('friendsMessageInput'),body=input.value.trim();if(!body)return;try{await api(`/api/friends/${encodeURIComponent(selectedFriend.id)}/messages`,{method:'POST',body:JSON.stringify({body})});input.value='';await loadMessages();}catch(error){status(error.message);}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!byId('friendsOverlay')?.classList.contains('hidden')){e.preventDefault();close();}},true);
})();

// Daily login streak: server-authoritative, account-based, no keyboard shortcut.
(()=>{
 const $=id=>document.getElementById(id);const overlay=$('dailyStreakOverlay'),status=$('dailyStreakStatus'),days=$('dailyStreakDays'),claim=$('dailyStreakClaim');if(!overlay)return;
 const rewards=[100,150,200,250,300,400,500];let state=null;
 async function request(path,method='GET'){const token=getNeonAuthToken();if(!token)throw new Error('Sign in to collect daily rewards.');const r=await fetch(path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Daily reward request failed.');return d;}
 function render(){const streak=Math.max(0,Number(state?.streak)||0),claimed=state?.claimedToday===true;days.replaceChildren();rewards.forEach((reward,i)=>{const n=i+1,cell=document.createElement('div');const b=document.createElement('b');b.textContent=`DAY ${n}`;const small=document.createElement('small');small.textContent=`🪙 ${reward}`;if(n<=streak)cell.style.borderColor='#66e9a6';cell.append(b,small);days.append(cell);});claim.disabled=claimed;claim.textContent=claimed?'COME BACK TOMORROW':`CLAIM ${state?.reward||rewards[0]} COINS`;claim.style.opacity=claimed?'.6':'1';}
 async function open(){overlay.classList.remove('hidden');status.textContent='Loading your streak…';try{state=await request('/api/daily-streak');status.textContent=`🔥 Current streak: ${state.streak} day(s) · Best: ${state.best} day(s). ${state.claimedToday?'You have collected today’s reward.':'Collect today’s reward to keep your streak alive!'}`;render();}catch(e){status.textContent=e.message;claim.disabled=true;}}
 $('dailyStreakOpenBtn')?.addEventListener('click',open);$('dailyStreakClose')?.addEventListener('click',()=>overlay.classList.add('hidden'));overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.classList.add('hidden');});
 claim.addEventListener('click',async()=>{claim.disabled=true;try{state=await request('/api/daily-streak/claim','POST');status.textContent=`🎉 ${state.reward} coins added! Your streak is now ${state.streak} day(s). Total coins: ${state.coins}.`;render();}catch(e){status.textContent=e.message;claim.disabled=false;}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!overlay.classList.contains('hidden'))overlay.classList.add('hidden');});
})();
