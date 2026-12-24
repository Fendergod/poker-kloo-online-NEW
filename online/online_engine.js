(function(){
  const NORMAL_DB="".concat("https://","poker-kloo-online-default-rtdb.europe-west1.","firebasedatabase",".app/room.json");
  const TEST_DB="".concat("https://","poker-kloo-online-default-rtdb.europe-west1.","firebasedatabase",".app/test-room.json");
  let DB=NORMAL_DB,testRoomMode=false;
  let UID="",MY_NAME="",savedNick="";
  try{UID=localStorage.getItem("pknew_uid")||"";MY_NAME=(localStorage.getItem("pknew_myname")||"").slice(0,7);savedNick=(localStorage.getItem("pknew_nick")||MY_NAME||"").slice(0,7);}catch(e){}
  if(!UID){UID="u_"+Math.random().toString(36).slice(2,10);try{localStorage.setItem("pknew_uid",UID);}catch(e){}}
  function useRoomIdentity(isTest){const key=isTest?"pknew_test_uid":"pknew_uid";try{let id=localStorage.getItem(key)||"";if(!id){id="u_"+Math.random().toString(36).slice(2,10);localStorage.setItem(key,id);}UID=id;}catch(e){UID="u_"+Math.random().toString(36).slice(2,10);}}
  function rotateRoomIdentity(isTest){const key=isTest?"pknew_test_uid":"pknew_uid",id="u_"+Math.random().toString(36).slice(2,10)+Date.now().toString(36);try{localStorage.setItem(key,id);}catch(e){}UID=id;}
  let slot=-1,st=null,edCell=null,rolling=false,timers=Array(),hash="",lock=false,fieldVisible=true,pendingWrite=Promise.resolve(),freezeQueue=Promise.resolve(),freezeServerState=null,freezePending=0,lastSeenRollSeq=null,testMode=false,testFinished=false,testPlayerCount=0,testSnapshot=null,testRoomRoundSeen=null;
  window.klooTestModeActive=false;
  const defSt=()=>({grid:Array.from({length:16},()=>Array(12).fill("")),players:["ИГРОК-1","ИГРОК-2","ИГРОК-3","ИГРОК-4"],seats:[null,null,null,null],turn:0,dig:true,dice:[1,2,3,4,5],firstDice:null,frz:[false,false,false,false,false],rc:0,rEnd:0,spd:[1,1,1,1,1],diceOwner:null,ts:Date.now()});
  // All critical room transitions use Firebase ETag compare-and-swap.
  async function mutateRoom(mutator, attempts=8){
    const roomDB=DB;
    for(let n=0;n<attempts;n++){
      const rr=await fetch(roomDB+"?t="+Date.now(),{cache:"no-store",headers:{"X-Firebase-ETag":"true"}});
      if(!rr.ok)throw new Error("Firebase read failed");
      const etag=rr.headers.get("ETag"),raw=await rr.json();
      if(!raw||!Array.isArray(raw.grid))throw new Error("Комната ещё не создана");
      const next=JSON.parse(JSON.stringify(raw));
      const result=mutator(next);
      if(result===false)return {ok:false,state:raw};
      next.ts=Date.now();
      const wr=await fetch(roomDB,{method:"PUT",headers:{"Content-Type":"application/json","If-Match":etag||"null_etag"},body:JSON.stringify(next)});
      if(wr.status===412)continue;
      if(!wr.ok)throw new Error("Firebase write failed");
      st=Object.assign(defSt(),next);
      return {ok:true,state:next};
    }
    throw new Error("Не удалось согласовать состояние комнаты. Повторите действие.");
  }
  function removeSeatData(s,k,isTestRoom=testRoomMode){
    const oldTurn=Number(s.turn)||0;
    s.seats=Array.isArray(s.seats)?s.seats:[null,null,null,null];
    s.players=Array.isArray(s.players)?s.players:["ИГРОК-1","ИГРОК-2","ИГРОК-3","ИГРОК-4"];
    s.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>s.grid?.[r]?.[c]??""));
    s.seats.splice(k,1);s.seats.push(null);
    s.players.splice(k,1);s.players.push("ИГРОК-4");
    for(let r=0;r<16;r++){const row=s.grid[r].slice();for(let c=k*3;c<9;c++)s.grid[r][c]=row[c+3]??"";for(let c=9;c<12;c++)s.grid[r][c]="";}
    if(Array.isArray(s.turnBaseGrid))for(let r=0;r<16;r++){const row=s.turnBaseGrid[r].slice();for(let c=k*3;c<9;c++)s.turnBaseGrid[r][c]=row[c+3]??"";for(let c=9;c<12;c++)s.turnBaseGrid[r][c]="";}
    if(s.edCell&&Number.isInteger(s.edCell.c)){if(Math.floor(s.edCell.c/3)===k)s.edCell=null;else if(Math.floor(s.edCell.c/3)>k)s.edCell.c-=3;}
    for(let i=0;i<4;i++)if(!s.seats[i])s.players[i]="ИГРОК-"+(i+1);
    if(isTestRoom){s.testRound=(Number(s.testRound)||0)+1;s.testFinished=Boolean(s.seats.some(Boolean)&&s.seats.every((seat,i)=>!seat||cntF(s.grid,i)>=48));}
    if(!s.seats.some(Boolean)){Object.assign(s,defSt());if(isTestRoom){s.dig=false;s.testFinished=false;s.edCell=null;s.turnBaseGrid=s.grid.map(row=>row.slice());}}
    else if(oldTurn===k){s.turn=nxtT(s,(k+3)%4);s.rc=0;s.firstDice=null;s.frz=[false,false,false,false,false];s.rEnd=0;s.edCell=null;s.turnBaseGrid=s.grid.map(r=>r.slice());}
    else if(oldTurn>k)s.turn=oldTurn-1;
  }
  async function getR(){
    const roomDB=DB,isTestRoom=testRoomMode;
    try{
      const r=await fetch(roomDB+"?t="+Date.now(),{cache:"no-store"});if(!r.ok)return null;
      const d=await r.json();if(!d||!Array.isArray(d.grid)){const s=defSt();if(isTestRoom)s.dig=false;const actual=await putR(s,roomDB,isTestRoom);return Object.assign(defSt(),actual||s);}
      const s=Object.assign(defSt(),d);
      s.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>d.grid?.[r]?.[c]!=null?String(d.grid[r][c]):""));
      s.players=Array.from({length:4},(_,i)=>d.players?.[i]?String(d.players[i]).slice(0,7):"ИГРОК-"+(i+1));
      s.seats=Array.from({length:4},(_,i)=>d.seats?.[i]||null);
      s.dice=Array.from({length:5},(_,i)=>Number(d.dice?.[i]??(i+1)));
      s.frz=Array.from({length:5},(_,i)=>Boolean(d.frz?.[i]));
      s.spd=Array.from({length:5},(_,i)=>Number(d.spd?.[i]||1));
      s.diceOwner=Number.isInteger(d.diceOwner)?d.diceOwner:null;
      return s;
    }catch(e){return null;}
  }
  async function putR(s,roomDB=DB,isTestRoom=testRoomMode){
    if(isTestRoom)s.dig=false;
    lock=true;
    try{
      for(let n=0;n<5;n++){
        const rr=await fetch(roomDB+"?t="+Date.now(),{cache:"no-store",headers:{"X-Firebase-ETag":"true"}});
        if(!rr.ok)throw new Error("Firebase read failed");
        const etag=rr.headers.get("ETag"),current=await rr.json();
        if(current&&Array.isArray(current.grid))return current;
        s.ts=Date.now();
        const wr=await fetch(roomDB,{method:"PUT",headers:{"Content-Type":"application/json","If-Match":etag||"null_etag"},body:JSON.stringify(s)});
        if(wr.status===412)continue;
        if(!wr.ok)throw new Error("Firebase initialization failed");
        st=s;return s;
      }
      throw new Error("Firebase initialization conflict");
    }finally{setTimeout(()=>{lock=false;},240);}
  }
  const isAway=(seat,idx)=>Boolean(seat&&seat.uid&&seat.away===true);
  const cntF=(g,p)=>{let c=0;for(let r=0;r<16;r++)for(let k=0;k<3;k++)if((g[r][p*3+k]||"").trim()!=="")c++;return c;};
  const nxtT=(s,cur)=>{for(let k=1;k<=4;k++){const c=(cur+k)%4,seat=s.seats[c];if((seat||cntF(s.grid,c)>0)&&cntF(s.grid,c)<48)return c;}return cur;};
  function okDice(row,dice,rn,col,sourceGrid,firstDice){
    if(rn<=0)return Array();const m=rn===1?2:1,sum=dice.reduce((a,b)=>a+b,0),cnt=Array(7).fill(0);
    for(const v of dice)if(Number.isInteger(v)&&v>=1&&v<=6)cnt[v]++;const vals=cnt.slice(1).filter(x=>x>0).sort((a,b)=>b-a),uniq=Array.from(new Set(dice)).sort((a,b)=>a-b).join(","),res=new Set(row<=5?[]:[0]);
    if(row<=5)res.add((cnt[row+1]-3)*(row+1));
    else if(row===6){for(let f=1;f<=6;f++)if(cnt[f]>=2)res.add(f*2*m);}
    else if(row===7){const ps=Array();for(let f=1;f<=6;f++){if(cnt[f]>=4)ps.push(f,f);else if(cnt[f]>=2)ps.push(f);}if(ps.length>=2){ps.sort((a,b)=>b-a);res.add((ps[0]*2+ps[1]*2)*m);}}
    else if(row===8){for(let f=1;f<=6;f++)if(cnt[f]>=3)res.add(f*3*m);}
    else if(row===9){for(let f=1;f<=6;f++)if(cnt[f]>=4)res.add(f*4*m);}
    else if(row===10&&((vals[0]===3&&vals[1]===2)||vals[0]===5))res.add(sum*m);
    else if(row===11&&uniq==="1,2,3,4,5")res.add(15*m);
    else if(row===12&&uniq==="2,3,4,5,6")res.add(20*m);
    else if(row===13&&vals[0]===5)res.add((40+dice[0]*10)*m);
    else if(row===14){if(rn===1)res.add(sum*2);else if(typeof getCfg==="function"&&getCfg().sumAnyHand===true)res.add(sum);}
    else if(row===15&&typeof col==="number"&&col>=0){
      const g=Array.isArray(sourceGrid)?sourceGrid:grid;
      const fd=Array.isArray(firstDice)?firstDice:(rn===1?dice:null);
      if(Array.isArray(fd)&&fd.length===5){for(let gr=0;gr<=14;gr++){if(String(g[gr]?.[col]??"").trim()==="0"){okDice(gr,fd,1,col,g,fd).forEach(v=>{if(v>0)res.add(v);});}}}
    }
    return Array.from(res);
  }
  function isFreshGame(){
  if(!st||st.rc>0)return false;
  if(typeof grid!=="undefined"){for(let r=0;r<16;r++)for(let c=0;c<12;c++)if(String(grid[r]?.[c]||"").trim()!=="")return false;}
  return true;
}
function dieSVG(v,frz,foreign){
  if(isFreshGame())return `<svg viewBox="0 0 100 100" style="width:100%;height:100%;display:block;"><rect x="3" y="3" width="94" height="94" rx="18" fill="#0B0D10" stroke="#777" stroke-width="5"/></svg>`;
  const bg=foreign?"#C62828":(frz?"#3D3518":"#1F2329");
  const brd=foreign?(frz?"#FFF":"#FF8A80"):(frz?"#FFD54F":"#777");
  const dot=foreign?"#FFF":(frz?"#FFD54F":"#FFF");
  const pts={1:[[50,50]],2:[[28,28],[72,72]],3:[[28,28],[50,50],[72,72]],4:[[28,28],[72,28],[28,72],[72,72]],5:[[28,28],[72,28],[50,50],[28,72],[72,72]],6:[[28,24],[72,24],[28,50],[72,50],[28,76],[72,76]]}[v]||[];
  return `<svg viewBox="0 0 100 100" style="width:100%;height:100%;display:block;"><rect x="3" y="3" width="94" height="94" rx="18" fill="${bg}" stroke="${brd}" stroke-width="${frz?7:5}"/>${pts.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="9.5" fill="${dot}"/>`).join("")}</svg>`;
}
  const okSVG=dis=>`<span style="font-family:'ImpactLocal',sans-serif;font-size:inherit;color:${dis?"#666":"#FFF"};letter-spacing:1px;">ok</span>`;
  window.leaveSeat = leaveSeat;
  async function leaveSeat(){
    if(testMode){showGameNotice("В тестовом режиме используйте кнопку ВЫХОД после завершения теста.");return;}
    let leaveTx;
    try{
      leaveTx=await mutateRoom(raw=>{
        const idx=(raw.seats||[]).findIndex(x=>x&&x.uid===UID);
        if(idx<0)return false;
        removeSeatData(raw,idx);
        return true;
      });
      if(!leaveTx.ok)throw new Error("Не удалось найти вашу запись за столом. Очки не удалены; обновите стол и попробуйте ещё раз.");
    }catch(err){alert(err.message||"Не удалось покинуть стол");return;}
    st=Object.assign(defSt(),leaveTx.state);
    if(Array.isArray(st.turnBaseGrid))window.turnBaseGrid=st.turnBaseGrid.map(r=>r.slice());
    else window.turnBaseGrid=st.grid.map(r=>r.slice());
    edCell=st.edCell||null;
    const wasTestRoom=testRoomMode;if(wasTestRoom){rotateRoomIdentity(true);}else{UID="u_"+Math.random().toString(36).slice(2)+Date.now().toString(36);try{localStorage.setItem("pknew_uid",UID);}catch(e){}}
    slot=-1;edCell=null;savedNick="";MY_NAME="";try{if(wasTestRoom){localStorage.removeItem("pknew_test_nick");localStorage.removeItem("pknew_test_myname");}else{localStorage.removeItem("pknew_nick");localStorage.removeItem("pknew_myname");}}catch(e){}
    if(wasTestRoom){for(let r=0;r<16;r++)for(let c=0;c<12;c++)grid[r][c]="";window.turnBaseGrid=grid.map(row=>row.slice());edCell=null;}
    const d=document.getElementById("onl-dice-dock");if(d)d.style.display="none";
    if(typeof closeModal==="function")closeModal("modal-exit");if(typeof stopMusic==="function")stopMusic();if(typeof showSplash==="function")showSplash();
    if(!wasTestRoom&&typeof syncUI==="function")syncUI(st,true,true);
    if(wasTestRoom){testRoomMode=false;DB=NORMAL_DB;useRoomIdentity(false);}
  }
  function seedTestSeat(raw,index){
    raw.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>String(raw.grid?.[r]?.[c]??"")));
    for(let r=0;r<16;r++)for(let k=0;k<3;k++)raw.grid[r][index*3+k]="";
    for(let r=0;r<=12;r++)for(let k=0;k<3;k++)raw.grid[r][index*3+k]="0";
    raw.grid[13][index*3]="200";raw.grid[13][index*3+1]="100";raw.grid[13][index*3+2]="0";
    raw.turnBaseGrid=raw.grid.map(row=>row.slice());raw.dig=false;raw.testFinished=false;raw.edCell=null;raw.rc=0;raw.firstDice=null;raw.frz=[false,false,false,false,false];raw.rEnd=0;raw.diceOwner=null;
  }
  async function claimSeat(index,name){
    const roomDB=DB,isTestRoom=testRoomMode;
    for(let attempt=0;attempt<5;attempt++){
      const rr=await fetch(roomDB+"?t="+Date.now(),{cache:"no-store",headers:{"X-Firebase-ETag":"true"}});
      if(!rr.ok)throw new Error("Firebase read failed");
      const etag=rr.headers.get("ETag"),raw=await rr.json();
      raw.seats=Array.isArray(raw.seats)?raw.seats:[null,null,null,null];
      raw.players=Array.isArray(raw.players)?raw.players:["ИГРОК-1","ИГРОК-2","ИГРОК-3","ИГРОК-4"];
      const existing=raw.seats.findIndex(x=>x&&x.uid===UID);
      const target=existing>=0?existing:index;
      if(raw.seats[target]&&raw.seats[target].uid!==UID)return {ok:false,occupied:true};
      if(isTestRoom&&existing<0&&raw.testFinished)return {ok:false,finished:true};
      if(isTestRoom&&existing<0){const first=!raw.seats.some(Boolean),currentComplete=cntF(raw.grid,Number(raw.turn)||0)>=48;seedTestSeat(raw,target);raw.testRound=(Number(raw.testRound)||0)+1;if(first||currentComplete)raw.turn=target;}
      if(isTestRoom)raw.dig=false;
      raw.players[target]=name||raw.players[target]||("ИГРОК-"+(target+1));
      raw.seats[target]={uid:UID,name:raw.players[target],away:false,ping:Date.now(),lastSeen:{".sv":"timestamp"},hb:1};
      const wr=await fetch(roomDB,{method:"PUT",headers:{"Content-Type":"application/json","If-Match":etag||"null_etag"},body:JSON.stringify(raw)});
      if(wr.status===412)continue;
      if(!wr.ok)throw new Error("Firebase write failed");
      return {ok:true,state:raw,slot:target};
    }
    return {ok:false,occupied:true};
  }
  function mountLeaveBtn(){
    const box=document.querySelector("#modal-exit .modal-box"),gr=box?.querySelector("div[style*='grid-template-columns']");if(!box||!gr||document.getElementById("btn-leave-table"))return;
    const btns=Array.from(gr.querySelectorAll("button"));if(btns.length<2)return;
    if(btns.length<4){const b=document.createElement("button");b.id="btn-leave-table";b.className="m-btn";b.textContent="ПОКИНУТЬ СТОЛ";b.style.cssText="grid-column:1/-1;background:linear-gradient(180deg,#FFD54F 0%,#FF8F00 100%);color:#1a1000;border:2px solid #FFF8E1;font-weight:900;letter-spacing:1px;box-shadow:0 0 14px rgba(255,179,0,0.55);";b.onclick=leaveSeat;gr.insertBefore(b,btns[0]);return;}
    const b=document.createElement("button");b.id="btn-leave-table";b.className="m-btn";b.textContent="ПОКИНУТЬ СТОЛ";
    b.style.cssText="grid-column:1/-1;background:linear-gradient(180deg,#FFD54F 0%,#FFA000 55%,#FF8F00 100%);color:#1A1000;border:2px solid #FFF8E1;font-weight:900;letter-spacing:0.6px;box-shadow:0 3px 10px rgba(255,160,0,0.45);";
    b.onclick=leaveSeat;gr.insertBefore(b,btns[2]);
  }
  let edSeat=-1,edSeatVal="",lobbyTimer=null,adminDelMode=false;
  async function kickSeatForce(idx){
    const expected=st?.seats?.[idx]?.uid,isTestRoom=testRoomMode;if(!expected)return;
    const tx=await mutateRoom(raw=>{if(raw.seats?.[idx]?.uid!==expected)return false;removeSeatData(raw,idx,isTestRoom);});
    if(!tx.ok)return;
    if(slot>=0&&slot<=3){const old=slot,ni=(tx.state.seats||[]).findIndex(x=>x&&x.uid===UID);if(ni>=0){if(ni<old)shiftLocalColumnsLeft(old-ni);slot=ni;}else{slot=-1;edCell=null;}}
  }
  async function openLobby(mode){
    testRoomMode=mode==="test";DB=testRoomMode?TEST_DB:NORMAL_DB;useRoomIdentity(testRoomMode);
    const lobbyIsTest=testRoomMode,lobbyDB=DB;
    let m=document.getElementById("modal-onl-lobby");
    if(!m){
      m=document.createElement("div");m.id="modal-onl-lobby";m.style.cssText="position:fixed;inset:0;background:rgba(0,0,0,0.88);z-index:999999;display:flex;align-items:center;justify-content:center;padding:14px;";
      m.innerHTML=`<div style="background:#141414;border:2.5px solid #FFD54F;border-radius:16px;padding:18px;width:100%;max-width:360px;color:#FFF;font-family:'BookmanLocal',serif;text-align:center;"><div id="onl-lobby-hdr" style="color:#FFD54F;font-size:20px;font-weight:900;margin-bottom:10px;cursor:pointer;user-select:none;">ОНЛАЙН-СТОЛ</div><input id="onl-nick-inp" type="text" readonly placeholder="СТОЛ ПУСТ" style="width:100%;box-sizing:border-box;margin-bottom:10px;padding:10px;border-radius:10px;border:2px solid #FFD54F;background:#000;color:#FFEA00;font-family:inherit;font-size:15px;font-weight:900;text-align:center;outline:none;pointer-events:none;"><div id="onl-seats" style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;"></div><div style="display:flex;gap:8px;"><button id="onl-watch" style="flex:1;padding:10px;border-radius:10px;border:1.5px solid #888;background:#222;color:#EEE;font-weight:bold;cursor:pointer;">НАБЛЮДАТЬ</button><button id="onl-back" style="padding:10px 14px;border-radius:10px;border:1.5px solid #666;background:#1a1a1a;color:#AAA;font-weight:bold;cursor:pointer;">НАЗАД</button></div></div>`;
      document.body.appendChild(m);
      let lastTap=0;const hdr=document.getElementById("onl-lobby-hdr");
      if(hdr)hdr.addEventListener("pointerup",ev=>{ev.stopPropagation();const now=Date.now();if(now-lastTap<400){lastTap=0;adminDelMode=!adminDelMode;renderRows(st);}else lastTap=now;});
      document.getElementById("onl-watch").onclick=ev=>{ev.stopPropagation();clearInterval(lobbyTimer);lobbyTimer=null;adminDelMode=false;slot=99;m.style.display="none";enterG();};
      document.getElementById("onl-back").onclick=ev=>{ev.stopPropagation();clearInterval(lobbyTimer);lobbyTimer=null;adminDelMode=false;edSeat=-1;if(testRoomMode){testRoomMode=false;DB=NORMAL_DB;useRoomIdentity(false);}const rk=document.getElementById("turbo-ru-kbd");if(rk)rk.style.setProperty("display","none","important");m.style.display="none";};
    }
    adminDelMode=false;m.style.display="flex";const hdrText=document.getElementById("onl-lobby-hdr");if(hdrText)hdrText.textContent=testRoomMode?"ТЕСТОВЫЙ СТОЛ":"ОНЛАЙН-СТОЛ";const list=document.getElementById("onl-seats");list.innerHTML="Подключение...";
    const renderRows=(s)=>{
      if(!s)return;st=s;const ni=document.getElementById("onl-nick-inp");
      if(ni){const act=[];for(let k=0;k<4;k++)if(s.seats[k])act.push(s.players[k]||("ИГРОК-"+(k+1)));const ln=act.join("-");ni.value=ln;ni.style.fontSize=ln.length>22?"12px":(ln.length>14?"14px":"16px");}
      if(edSeat>=0&&document.getElementById("seat-ed-inp"))return;
      list.innerHTML="";
      for(let i=0;i<4;i++){
        const seat=s.seats[i],mine=seat&&seat.uid===UID,occ=Boolean(seat&&!mine),aw=occ&&isAway(seat,i),pNm=seat?(s.players[i]||("ИГРОК-"+(i+1))):("ИГРОК-"+(i+1));
        if(!occ&&!mine&&edSeat===i){
          const row=document.createElement("div");row.style.cssText="width:100%;box-sizing:border-box;padding:6px 8px;border-radius:10px;display:flex;gap:6px;align-items:center;background:#1e241b;border:2px solid #FFD54F;";
          row.innerHTML=`<input id="seat-ed-inp" maxlength="7" value="${edSeatVal}" placeholder="ИМЯ (ДО 7)" style="flex:1;min-width:0;padding:6px 8px;border-radius:6px;border:1.5px solid #FFD54F;background:#000;color:#FFEA00;font-family:inherit;font-weight:900;font-size:15px;outline:none;"><button id="seat-ed-ok" style="padding:7px 12px;border-radius:6px;border:none;background:#2E7D32;color:#FFF;font-family:inherit;font-weight:900;font-size:13px;cursor:pointer;">ВОЙТИ</button>`;
          list.appendChild(row);const ei=document.getElementById("seat-ed-inp"),ok=document.getElementById("seat-ed-ok");
          if(ei){const rk=document.getElementById("turbo-ru-kbd");if(rk){ei.readOnly=true;ei.setAttribute("inputmode","none");rk.style.setProperty("z-index","1000005","important");rk.style.setProperty("display","flex","important");window._lobbyEdInp=ei;}else ei.focus();ei.oninput=()=>{edSeatVal=ei.value.slice(0,7);};ei.onkeydown=ev=>{if(ev.key==="Enter"){ev.preventDefault();ok.click();}};}
          if(ok)ok.onclick=async ev=>{ev.stopPropagation();const rk=document.getElementById("turbo-ru-kbd");if(rk)rk.style.setProperty("display","none","important");window._lobbyEdInp=null;const nm=(ei?.value||edSeatVal).trim().slice(0,7);if(!nm){ei?.focus();return;}ok.disabled=true;ok.textContent="...";const nav=[document.getElementById("onl-watch"),document.getElementById("onl-back")];nav.forEach(x=>{if(x)x.disabled=true;});try{const claim=await claimSeat(i,nm);if(!claim.ok){nav.forEach(x=>{if(x)x.disabled=false;});if(claim.finished)showGameNotice("Партия завершена. Нажмите ОК на экране поздравления для нового теста.");edSeat=-1;renderRows(await getR());return;}clearInterval(lobbyTimer);lobbyTimer=null;adminDelMode=false;slot=claim.slot;st=claim.state;edSeat=-1;edSeatVal="";grid=st.grid.map(row=>row.slice());window.turnBaseGrid=(st.turnBaseGrid||st.grid).map(row=>row.slice());edCell=st.edCell||null;if(testRoomMode){window.__testRoomAwarded=false;testRoomRoundSeen=Number(st.testRound)||0;}try{const prefix=testRoomMode?"pknew_test_":"pknew_";localStorage.setItem(prefix+"myname",st.players[slot]);localStorage.setItem(prefix+"nick",st.players[slot]);}catch(e){}m.style.display="none";enterG();}catch(err){nav.forEach(x=>{if(x)x.disabled=false;});ok.disabled=false;ok.textContent="ОШИБКА";}};
        }else{
          const b=document.createElement("div");b.style.cssText=`position:relative;width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;font-family:inherit;font-weight:900;font-size:14px;display:flex;justify-content:space-between;align-items:center;cursor:${(occ&&!aw)||adminDelMode?"default":"pointer"};background:${mine?"#146c38":occ?"#2a1a1a":"#1e241b"};border:2px solid ${mine?"#FFD54F":occ?"#633":"#4CAF50"};color:${occ&&!aw?"#BBB":"#FFF"};`;
          const xBtn=adminDelMode?`<button class="seat-del-x" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:28px;height:28px;padding:0;margin:0;line-height:1;border-radius:6px;border:1.5px solid #FFF;background:#D50000;color:#FFF;font-family:sans-serif;font-weight:900;font-size:15px;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:5;">✕</button>`:"";
          b.innerHTML=`<span>${pNm}</span>${xBtn}<span style="font-size:11px;">${mine?"ВЕРНУТЬСЯ":aw?"ОТОШЁЛ":occ?"ЗАНЯТО":"СЕСТЬ"}</span>`;
          const xb=b.querySelector(".seat-del-x");if(xb)xb.onclick=async ev=>{ev.stopPropagation();xb.disabled=true;xb.textContent="...";await kickSeatForce(i);renderRows(await getR());};
          b.onclick=async ev=>{ev.stopPropagation();if(adminDelMode||(occ&&!aw))return;if(!seat){edSeat=i;edSeatVal="";renderRows(st);return;}b.textContent="ПОДКЛЮЧЕНИЕ...";const nav=[document.getElementById("onl-watch"),document.getElementById("onl-back")];nav.forEach(x=>{if(x)x.disabled=true;});try{const claim=await claimSeat(i,"");if(!claim.ok){nav.forEach(x=>{if(x)x.disabled=false;});renderRows(await getR());return;}clearInterval(lobbyTimer);lobbyTimer=null;slot=claim.slot;st=claim.state;grid=st.grid.map(row=>row.slice());window.turnBaseGrid=(st.turnBaseGrid||st.grid).map(row=>row.slice());edCell=st.edCell||null;if(testRoomMode){window.__testRoomAwarded=false;testRoomRoundSeen=Number(st.testRound)||0;}m.style.display="none";enterG();}catch(err){nav.forEach(x=>{if(x)x.disabled=false;});renderRows(await getR());}};
          list.appendChild(b);
        }
      }
    };
    let s0=await getR();if(m.style.display==="none"||testRoomMode!==lobbyIsTest||DB!==lobbyDB)return;if(!s0){list.innerHTML="Ошибка Firebase";return;}
    if(hasExpiredSeat(s0)){await cleanupExpiredSeats();if(m.style.display==="none"||testRoomMode!==lobbyIsTest||DB!==lobbyDB)return;s0=await getR()||s0;}
    renderRows(s0);
    if(lobbyTimer)clearInterval(lobbyTimer);
    lobbyTimer=setInterval(async()=>{if(m.style.display==="none"||testRoomMode!==lobbyIsTest||DB!==lobbyDB){clearInterval(lobbyTimer);lobbyTimer=null;return;}let sn=await getR();if(m.style.display==="none"||testRoomMode!==lobbyIsTest||DB!==lobbyDB)return;if(sn&&hasExpiredSeat(sn)){await cleanupExpiredSeats();if(m.style.display==="none"||testRoomMode!==lobbyIsTest||DB!==lobbyDB)return;sn=await getR()||sn;}if(m.style.display!=="none"&&testRoomMode===lobbyIsTest&&DB===lobbyDB&&sn)renderRows(sn);},1500);
  }
  window.openLobby=openLobby;
  window.openTestLobby=function(){if(slot!==-1){showGameNotice("Сначала покиньте текущий стол.");return;}if(typeof closeModal==="function")closeModal("modal-settings");return openLobby("test");};

  function lockNames(){
    document.querySelectorAll(".p-name").forEach(el=>{el.readOnly=true;el.disabled=true;el.tabIndex=-1;el.style.pointerEvents="none";el.style.cursor="default";});
  }
  function enterG(){if(typeof closeSplash==="function"){try{closeSplash();}catch(e){}}const sp=document.getElementById("splash");if(sp)sp.style.display="none";const rt=document.getElementById("root");if(rt)rt.style.display="block";if(typeof splashVisible!=="undefined")splashVisible=false;try{if(typeof buildUI==="function"&&!document.querySelector(".p-name"))buildUI();}catch(e){}try{if(typeof fitStage==="function")fitStage();}catch(e){}lockNames();syncUI(st,true);}
  window.startKlooTest=function(count){
    const n=Math.max(1,Math.min(4,Number(count)||1));
    const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
    const sp=document.getElementById("splash"),rt=document.getElementById("root");
    testSnapshot={st:clone(st),slot,grid:clone(grid),players:clone(players),edCell:clone(edCell),turnBaseGrid:clone(window.turnBaseGrid),selR,selC,splashDisplay:sp?sp.style.display:"",rootDisplay:rt?rt.style.display:"",splashVisible:typeof splashVisible!=="undefined"?splashVisible:true,landKbdOpen:window.landKbdOpen,fieldVisible};
    testMode=true;window.klooTestModeActive=true;testFinished=false;testPlayerCount=n;rolling=false;passing=false;edCell=null;slot=0;selR=-1;selC=-1;window.landKbdOpen=false;fieldVisible=true;
    const seeded=Array.from({length:16},()=>Array(12).fill(""));
    for(let r=0;r<=12;r++)for(let c=0;c<n*3;c++)seeded[r][c]="0";
    // Seed 180 points in the Poker cell of the first game for every test player.
    for(let i=0;i<n;i++){seeded[13][i*3]="180";seeded[13][i*3+1]="0";seeded[13][i*3+2]="0";}
    // Chance (row 15) starts at zero for every player and each of their three games in test mode.
    for(let i=0;i<n;i++)for(let g=0;g<3;g++)seeded[15][i*3+g]="0";
     for(let i=0;i<n;i++){seeded[14][i*3+1]="0";seeded[14][i*3+2]="0";}
    grid=seeded.map(rw=>[...rw]);players=Array.from({length:4},(_,i)=>i<n?("ТЕСТ-"+(i+1)):("ИГРОК-"+(i+1)));
    const seats=Array.from({length:4},(_,i)=>i<n?{uid:UID,name:players[i],away:false,ping:Date.now(),lastSeen:Date.now(),hb:1}:null);
    st=Object.assign(defSt(),{grid:seeded.map(rw=>[...rw]),players:[...players],seats,turn:0,dig:true,dice:[1,2,3,4,5],firstDice:null,frz:[false,false,false,false,false],rc:0,rEnd:0,spd:[1,1,1,1,1],diceOwner:null,turnBaseGrid:seeded.map(rw=>[...rw]),edCell:null});
    window.turnBaseGrid=seeded.map(rw=>[...rw]);hash="";lastSeenRollSeq=null;
    enterG();syncUI(st,true);dock();renderLocalVisibility();
  };
  window.restartKlooTest=function(){
    if(!testMode||!testSnapshot)return;
    const n=Math.max(1,Math.min(4,Number(testPlayerCount)||1));
    testFinished=false;rolling=false;passing=false;edCell=null;slot=0;selR=-1;selC=-1;
    window.landKbdOpen=false;fieldVisible=true;
    const seeded=Array.from({length:16},()=>Array(12).fill(""));
    for(let r=0;r<=12;r++)for(let c=0;c<n*3;c++)seeded[r][c]="0";
    for(let i=0;i<n;i++){seeded[13][i*3]="180";seeded[13][i*3+1]="0";seeded[13][i*3+2]="0";}
    for(let i=0;i<n;i++)for(let g=0;g<3;g++)seeded[15][i*3+g]="0";
    for(let i=0;i<n;i++){seeded[14][i*3+1]="0";seeded[14][i*3+2]="0";}
    grid=seeded.map(rw=>[...rw]);
    players=Array.from({length:4},(_,i)=>i<n?("ТЕСТ-"+(i+1)):("ИГРОК-"+(i+1)));
    const seats=Array.from({length:4},(_,i)=>i<n?{uid:UID,name:players[i],away:false,ping:Date.now(),lastSeen:Date.now(),hb:1}:null);
    st=Object.assign(defSt(),{grid:seeded.map(rw=>[...rw]),players:[...players],seats,turn:0,dig:true,dice:[1,2,3,4,5],firstDice:null,frz:[false,false,false,false,false],rc:0,rEnd:0,spd:[1,1,1,1,1],diceOwner:null,turnBaseGrid:seeded.map(rw=>[...rw]),edCell:null});
    window.turnBaseGrid=seeded.map(rw=>[...rw]);hash="";lastSeenRollSeq=null;
    const pk=document.getElementById("port-kbd-overlay");if(pk)pk.style.display="none";
    const finished=document.getElementById("kloo-test-finished");if(finished)finished.style.display="none";
    // In a restart, force the renderer to copy every cell, including the active player's columns.
    syncUI(st,true,true);dock();renderLocalVisibility();
  };
  window.exitKlooTest=function(){
    if(!testSnapshot)return;
    const snap=testSnapshot;testSnapshot=null;testMode=false;window.klooTestModeActive=false;testFinished=false;testPlayerCount=0;rolling=false;passing=false;
    slot=snap.slot;st=snap.st;grid=snap.grid||Array.from({length:16},()=>Array(12).fill(""));players=snap.players||["ИГРОК-1","ИГРОК-2","ИГРОК-3","ИГРОК-4"];edCell=snap.edCell||null;selR=snap.selR;selC=snap.selC;fieldVisible=snap.fieldVisible!==false;window.landKbdOpen=snap.landKbdOpen;
    if(snap.turnBaseGrid)window.turnBaseGrid=snap.turnBaseGrid;else try{delete window.turnBaseGrid;}catch(e){}
    const sp=document.getElementById("splash"),rt=document.getElementById("root");if(sp)sp.style.display=snap.splashDisplay;if(rt)rt.style.display=snap.rootDisplay;if(typeof splashVisible!=="undefined")splashVisible=snap.splashVisible;
    hash="";if(st){syncUI(st,true);dock();renderLocalVisibility();}else{const d=document.getElementById("onl-dice-dock");if(d)d.style.display="none";}
    if(typeof window.onKlooTestExit==="function")window.onKlooTestExit();
  };
  function mountExitLeave(){
    const ex=document.querySelector("#modal-exit .modal-box"),gr=ex?.querySelector("div[style*='grid-template-columns']");if(!ex||!gr||document.getElementById("btn-leave-table"))return;
    const btns=Array.from(gr.querySelectorAll("button"));if(btns.length<4)return;
    gr.innerHTML="";gr.style.display="flex";gr.style.flexDirection="column";gr.style.gap="10px";
    const r1=document.createElement("div");r1.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:12px;";r1.append(btns[0],btns[1]);
    const mid=document.createElement("button");mid.id="btn-leave-table";mid.className="m-btn";mid.textContent="ПОКИНУТЬ СТОЛ";
    mid.style.cssText="width:100%;background:linear-gradient(180deg,#FFD54F 0%,#FF8F00 100%);color:#1a1000;border:2px solid #FFF8E1;font-weight:900;letter-spacing:1px;box-shadow:0 0 14px rgba(255,179,0,0.55);";
    mid.onclick=async()=>{if(testMode){showGameNotice("В тестовом режиме используйте кнопку ВЫХОД после завершения теста.");return;}if(typeof closeModal==="function")closeModal("modal-exit");if(typeof stopMusic==="function")stopMusic();if(slot>=0&&slot<=3){try{await mutateRoom(raw=>{const idx=(raw.seats||[]).findIndex(x=>x&&x.uid===UID);if(idx<0)return false;removeSeatData(raw,idx);});}catch(e){alert(e.message||"Не удалось покинуть стол");return;}}slot=-1;const wasTestRoom=testRoomMode;if(wasTestRoom){for(let r=0;r<16;r++)for(let c=0;c<12;c++)grid[r][c]="";window.turnBaseGrid=grid.map(row=>row.slice());edCell=null;}if(typeof showSplash==="function")showSplash();if(wasTestRoom){testRoomMode=false;DB=NORMAL_DB;useRoomIdentity(false);}};
    const r2=document.createElement("div");r2.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:12px;";r2.append(btns[2],btns[3]);
    gr.append(r1,mid,r2);
  }
  function mountSw(){
    mountExitLeave();lockNames();const sh=document.getElementById("splash-hint");if(sh&&sh.innerHTML.includes("ВХОДА В ИГРУ"))sh.innerHTML=sh.innerHTML.replace("ВХОДА В ИГРУ","ВХОДА В ОНЛАЙН");
    const box=document.querySelector("#modal-settings .modal-box"),btn=box?.querySelector("button[onclick*='openLeaders']");if(!box||!btn||document.getElementById("sw-onl-dice"))return;
    if(st&&!st.dig&&!testRoomMode)st.dig=true;
  }
  let lastFrzTs=0,editingSeat=-1,editingNameVal="";
if(typeof window.svgIcon==="function"&&!window.svgIcon._onlPatched){
  const _si=window.svgIcon;
  window.svgIcon=function(k){
    if(k==="sound"){
      const myT=st&&slot===st.turn,canOk=myT&&!rolling&&(!st.dig||st.rc>0);
      const isP=document.getElementById("stage")?.classList.contains("port");if((!st||st.dig)&&!isP)return `<img src="icons/port_kbd.png" style="max-width:86%;max-height:86%;object-fit:contain;pointer-events:none;">`;
      return okSVG(!canOk);
    }
    return _si.apply(this,arguments);
  };
  window.svgIcon._onlPatched=true;
}
let _wakeLock=null;
async function keepScreenAwake(){
  try{
    if("wakeLock" in navigator&&document.visibilityState==="visible"&&!_wakeLock){
      _wakeLock=await navigator.wakeLock.request("screen");
      _wakeLock.addEventListener("release",()=>{_wakeLock=null;});
    }
  }catch(e){}
}
document.addEventListener("pointerdown",keepScreenAwake,{passive:true});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")keepScreenAwake();});
setInterval(keepScreenAwake,15000);
keepScreenAwake();

window.openRulesAny=function(){
  const isP=document.getElementById("stage")?.classList.contains("port");
  const ro=document.getElementById("rules-full-overlay");
  if(ro){ro.style.setProperty("z-index","999999","important");ro.style.display=(ro.style.display==="flex")?"none":"flex";return;}
  const el=document.getElementById(isP?"port-rules-overlay":"land-rules");
  if(el){
    if(el.parentElement!==document.body)document.body.appendChild(el);
    el.style.cssText="position:fixed;inset:0;width:100%;height:100%;object-fit:fill;z-index:999999;cursor:pointer;display:"+(el.style.display==="block"?"none":"block")+";";
  }
};
function dock(){const _isP0=document.getElementById("stage")?.classList.contains("port"),_h0=_isP0?document.getElementById("stage"):(document.getElementById("land-right")||document.getElementById("stage")),_d0=document.getElementById("onl-dice-dock");if(_d0&&_h0&&_d0.parentElement!==_h0)_h0.appendChild(_d0);
    let d=document.getElementById("onl-dice-dock");if(!d){const sg=document.getElementById("stage");if(!sg)return;d=document.createElement("div");d.id="onl-dice-dock";sg.appendChild(d);}if(!st)return;
    const isP=document.getElementById("stage")?.classList.contains("port"),lp=document.getElementById("land-pad"),pk=document.getElementById("port-kbd-overlay");
    const myT=slot===st.turn,foreign=(!myT)||(st.dig&&st.rc===0&&!rolling),canOk=myT&&!rolling&&(!st.dig||st.rc>0),canFreeze=myT&&!rolling&&st.rc>0&&st.rc<3;
    document.querySelectorAll('.vkey[data-kind="sound"]').forEach(b=>{
      const inLand=Boolean(b.closest("#land-pad"));
      if(st.dig&&inLand){b.dataset.kbdControl="1";b.innerHTML=`<img src="icons/port_kbd.png" style="max-width:86%;max-height:86%;object-fit:contain;pointer-events:none;">`;b.onclick=null;}
      else{delete b.dataset.kbdControl;b.innerHTML=okSVG(!canOk);b.onclick=e=>{e.stopImmediatePropagation();passT();};}
    });
    document.querySelectorAll('img[src*="btn_dice3"]').forEach(img=>{
      img.removeAttribute("onclick");
      if(st.dig){const chanceChosen=(selR===15)||(edCell?.r===15);const canR=myT&&!rolling&&st.rc<3&&!(chanceChosen&&st.rc>=1);img.style.opacity=canR?"1":"0.4";img.style.pointerEvents=canR?"auto":"none";img.onclick=e=>{e.preventDefault();e.stopImmediatePropagation();roll4s();};}
      else{img.style.opacity="1";img.onclick=typeof toggleRules==="function"?toggleRules:null;}
    });
    if(!fieldVisible){d.style.display="none";if(!isP&&lp)lp.style.display="none";if(isP&&pk)pk.style.display="none";return;}
    if(!st.dig||(isP&&pk&&pk.style.display!=="none"&&pk.style.display!=="")||(!isP&&window.landKbdOpen)){if(!isP&&lp)lp.style.display="grid";d.style.display="none";return;}
    if(!isP&&lp)lp.style.display="none";
    const act=st.players[st.turn]||("ИГРОК-"+(st.turn+1));
    if(isP){
      const bEl=document.getElementById("calc-BONUS-p0"),sR=document.getElementById("stage").getBoundingClientRect(),topPx=bEl?(bEl.getBoundingClientRect().top-sR.top)+"px":(pk?.style.top||"76%");
      d.style.cssText=`position:absolute;z-index:35;background:#3E4147;border-top:2px solid #FFF;display:flex;flex-direction:column;left:0;right:0;bottom:0;top:${topPx};padding:4px 6px 6px;gap:4px;box-sizing:border-box;`;
      d.innerHTML=`<div style="display:flex;justify-content:space-between;font-family:'BookmanLocal',serif;font-size:13px;font-weight:900;color:${myT?"#8ce99a":"#FFD54F"};padding:0 2px;"><span>${myT?"ВАШ ХОД":"ХОДИТ: "+act}</span><span>БРОСОК: ${st.rc}/3</span></div><div style="flex:1;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;align-items:center;justify-items:center;">${st.dice.map((v,i)=>`<div class="onl-die" data-i="${i}" style="width:100%;aspect-ratio:1/1;cursor:${canFreeze?"pointer":"default"};pointer-events:${canFreeze?"auto":"none"};">${dieSVG(v,st.frz[i],foreign)}</div>`).join("")}</div>`;
    }else{
      const rk=document.getElementById("land-right"),r=rk?.getBoundingClientRect(),sr=document.getElementById("stage").getBoundingClientRect();
      const pw=r?r.width:window.innerWidth*0.24,ph=r?r.height:window.innerHeight,midH=ph*(170/232),gap=6;
      const sz=Math.max(54,Math.floor(Math.min((pw-gap*3)/2,(midH-gap*4)/3)));
      const rkImg=st.rc>=3?"icons/ruka3.png":(st.rc===2?"icons/ruka2.png":(st.rc===1?"icons/ruka1.png":"icons/ruka0.png"));
      const _rh=document.getElementById("land-right");if(_rh&&d.parentElement!==_rh)_rh.appendChild(d);d.style.cssText="position:absolute;inset:0;z-index:35;background:#3E4147;border:1px solid #000;display:grid;grid-template-rows:minmax(0,22fr) minmax(0,170fr) minmax(0,40fr);width:100%;height:100%;box-sizing:border-box;overflow:hidden;";
      const bx=i=>`<div class="onl-die" data-i="${i}" style="width:${sz}px;height:${sz}px;cursor:${canFreeze?"pointer":"default"};pointer-events:${canFreeze?"auto":"none"};flex-shrink:0;">${dieSVG(st.dice[i],st.frz[i],foreign)}</div>`;
      d.innerHTML=`<div style="display:flex;align-items:center;justify-content:center;border-bottom:2px solid #000;font-family:'BookmanLocal',serif;font-size:clamp(24px,4.8vh,48px);font-weight:900;color:#FFF;padding:0 6px;line-height:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${act}</div><div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${gap}px;"><div style="display:flex;gap:${gap}px;">${bx(0)}${bx(1)}</div><div>${bx(2)}</div><div style="display:flex;gap:${gap}px;">${bx(3)}${bx(4)}</div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:2px;background:#000;border-top:2px solid #000;min-height:0;"><div style="background:#3E4147;display:flex;align-items:center;justify-content:center;padding:3px;pointer-events:none;"><img src="${rkImg}" style="max-width:92%;max-height:92%;object-fit:contain;"></div><button id="onl-kbd" data-kbd-control="1" style="background:#3E4147;border:none;padding:3px;display:flex;align-items:center;justify-content:center;cursor:pointer;"><img src="icons/port_kbd.png" style="max-width:92%;max-height:92%;object-fit:contain;"></button><button id="onl-done" ${canOk?"":"disabled"} style="background:#3E4147;border:none;padding:3px;display:flex;align-items:center;justify-content:center;cursor:${canOk?"pointer":"default"};opacity:${canOk?"1":"0.45"};"><img src="icons/ruka-like.png" style="max-width:92%;max-height:92%;object-fit:contain;"></button></div>`;
    }
    d.querySelectorAll(".onl-die").forEach(el=>el.onpointerdown=async e=>{
      e.preventDefault();e.stopPropagation();
      if(myT&&!rolling&&st.rc>0&&st.rc<3){
        const i=+el.dataset.i,desired=!Boolean(st.frz[i]);st.frz[i]=desired;lastFrzTs=Date.now();
        if(testMode){dock();return;}
        freezePending++;lock=true;dock();
        freezeQueue=freezeQueue.catch(()=>{}).then(async()=>{
          const tx=await mutateRoom(raw=>{
            if(raw.turn!==slot||raw.seats?.[slot]?.uid!==UID||Number(raw.rc||0)<=0||Number(raw.rc||0)>=3||Number(raw.rEnd||0)>Date.now())return false;
            raw.frz=Array.from({length:5},(_,k)=>Boolean(raw.frz?.[k]));raw.frz[i]=desired;
          });
          if(!tx.ok)throw new Error("Состояние заморозки изменилось на сервере");
          freezeServerState=tx.state;
        }).catch(async()=>{
          try{freezeServerState=await getR();}catch(e){}
        }).finally(()=>{
          freezePending=Math.max(0,freezePending-1);lock=freezePending>0;
          if(freezePending===0&&freezeServerState){st=Object.assign(defSt(),freezeServerState);syncUI(st,true);freezeServerState=null;}
        });
      }
    });
    if(window.PokerKloo3D&&typeof window.PokerKloo3D.sync==="function"){
      window.PokerKloo3D.sync(st.dice,st.frz,rolling,d,isFreshGame(),foreign);
    }
    if(document.getElementById("onl-roll"))document.getElementById("onl-roll").onclick=roll4s;if(document.getElementById("onl-done"))document.getElementById("onl-done").onclick=passT;
  }

  async function roll4s(){
    if(testRoomMode)return;
    const chanceChosen=(selR===15)||(edCell?.r===15);if(!st||slot!==st.turn||rolling||st.rc>=3||(chanceChosen&&st.rc>=1))return;
    window.landKbdOpen=false;if(typeof portKbdVis!=="undefined")portKbdVis=false;fieldVisible=true;renderLocalVisibility();rolling=true;
    const sp=[0,1,2,3,4].map(()=>0.55+Math.random()*1.15);let fin=null;
    if(testMode){
      if(testFinished){rolling=false;return;}
      const nr=Number(st.rc||0)+1;
      fin=Array.from({length:5},(_,i)=>(st.frz?.[i]&&nr>1)?Number(st.dice?.[i]||1):((crypto.getRandomValues(new Uint32Array(1))[0]%6)+1));
      if(nr===1)st.firstDice=[...fin];
      st.rc=nr;st.dice=fin;st.diceOwner=slot;st.spd=sp;st.rollSeq=(Number(st.rollSeq)||0)+1;st.rollStartedAt=Date.now();st.rEnd=st.rollStartedAt+4000;
      st=Object.assign(defSt(),st);lastSeenRollSeq=Number(st.rollSeq)||0;syncUI(st,true);
      anim(fin,sp,()=>{rolling=false;syncUI(st,true);dock();},Number(st.rollStartedAt)||Date.now());
      return;
    }
    try{
      const tx=await mutateRoom(raw=>{
        if(raw.turn!==slot||raw.seats?.[slot]?.uid!==UID||Number(raw.rc||0)>=3||(chanceChosen&&Number(raw.rc||0)>=1)||Number(raw.rEnd||0)>Date.now())return false;
        const nr=Number(raw.rc||0)+1;fin=Array.from({length:5},(_,i)=>(raw.frz?.[i]&&nr>1)?Number(raw.dice?.[i]||1):((crypto.getRandomValues(new Uint32Array(1))[0]%6)+1));
        if(nr===1)raw.firstDice=[...fin];
        raw.rc=nr;raw.dice=fin;raw.diceOwner=slot;raw.spd=sp;
        raw.rollSeq=(Number(raw.rollSeq)||0)+1;raw.rollStartedAt=Date.now();raw.rEnd=raw.rollStartedAt+4000;
      });
      if(!tx.ok){rolling=false;st=Object.assign(defSt(),tx.state);syncUI(st,true);dock();return;}
      st=Object.assign(defSt(),tx.state);lastSeenRollSeq=Number(st.rollSeq)||0;syncUI(st,true);
      anim(fin,sp,()=>{rolling=false;syncUI(st,true);dock();},Number(st.rollStartedAt)||Date.now());
    }catch(err){rolling=false;alert(err.message||"Не удалось выполнить бросок");}
  }
  function anim(fin,sp,cb,startedAt=Date.now()){
    timers.forEach(clearInterval);timers=Array();
    const total=4000,now=Date.now(),elapsed=Math.max(0,now-Number(startedAt||now));
    const use3D=Boolean(window.PokerKloo3D&&typeof window.PokerKloo3D.roll==="function");
    const myT=slot===st.turn,foreign=(!myT)||(st.dig&&st.rc===0&&!rolling);
    if(use3D){
      window.PokerKloo3D.roll(fin,st.frz,startedAt,total,foreign);
    }else{
      for(let i=0;i<5;i++){
        if(st.frz[i]&&st.rc>1)continue;
        st.dice[i]=Math.floor(Math.random()*6)+1;
        const firstEl=document.querySelector(`.onl-die[data-i="${i}"]`);if(firstEl)firstEl.innerHTML=dieSVG(st.dice[i],false);
        const tick=setInterval(()=>{
          st.dice[i]=Math.floor(Math.random()*6)+1;
          const el=document.querySelector(`.onl-die[data-i="${i}"]`);if(el)el.innerHTML=dieSVG(st.dice[i],false);
        },Math.max(55,Math.round(95/(Number(sp?.[i])||1))));
        timers.push(tick);
      }
    }
    const remaining=Math.max(0,total-elapsed);
    setTimeout(()=>{
      timers.forEach(clearInterval);timers=Array();
      for(let i=0;i<5;i++)st.dice[i]=fin[i];
      if(use3D){
        window.PokerKloo3D.sync(fin,st.frz,false,document.getElementById("onl-dice-dock"),false,foreign);
      }else{
        for(let i=0;i<5;i++){
          const el=document.querySelector(`.onl-die[data-i="${i}"]`);
          if(el)el.innerHTML=dieSVG(fin[i],false);
        }
      }
      if(cb)cb();
    },remaining);
  }
  const _rst=window.resetGame;
  if(typeof _rst==="function"){
    window.resetGame=async function(){
      if(testMode){showGameNotice("В тестовом режиме сброс недоступен. Завершите тест или выйдите.");return false;}
      if(testRoomMode){
        if(slot<0||slot>3||st?.seats?.[slot]?.uid!==UID){showGameNotice("Очистить тестовый стол могут только игроки за столом.");return false;}
        await flushTestRoomWrite();
        _rst.apply(this,arguments);
        try{
          const tx=await mutateRoom(raw=>{
            if(raw.seats?.[slot]?.uid!==UID)return false;
            raw.grid=Array.from({length:16},()=>Array(12).fill(""));
            for(let i=0;i<4;i++)if(raw.seats?.[i])seedTestSeat(raw,i);
            raw.turn=(raw.seats||[]).findIndex(Boolean);if(raw.turn<0)raw.turn=0;
            raw.dig=false;raw.rc=0;raw.firstDice=null;raw.rEnd=0;raw.frz=[false,false,false,false,false];raw.diceOwner=null;raw.edCell=null;raw.testFinished=false;raw.testRound=(Number(raw.testRound)||0)+1;
          });
          if(!tx.ok)return false;
          st=Object.assign(defSt(),tx.state);grid=st.grid.map(row=>row.slice());window.turnBaseGrid=(st.turnBaseGrid||st.grid).map(row=>row.slice());window.__testRoomAwarded=false;testRoomRoundSeen=Number(st.testRound)||0;syncUI(st,true,true);return true;
        }catch(err){showGameNotice(err.message||"Не удалось очистить тестовый стол.");return false;}
      }
      if(st){
        const congratsRestart=window.__klooCongratsRestart===true;
        if(slot<0||slot>3){alert("Сброс таблицы доступен только игрокам за столом!");return false;}
        if(slot!==0&&!congratsRestart){alert("Сброс таблицы доступен только Игроку 1!");return false;}
        _rst.apply(this,arguments);edCell=null;rolling=false;timers.forEach(clearInterval);timers=Array();lock=true;dock();
        if(congratsRestart)window.turnBaseGrid=grid.map(rw=>[...rw]);
        let resetOk=false;
        pendingWrite=mutateRoom(raw=>{
          if(congratsRestart ? raw.seats?.[slot]?.uid!==UID : raw.seats?.[0]?.uid!==UID)return false;
          raw.grid=grid.map(rw=>[...rw]);raw.turnBaseGrid=grid.map(rw=>[...rw]);
          raw.turn=0;raw.rc=0;raw.firstDice=null;raw.rEnd=0;raw.frz=[false,false,false,false,false];
          raw.diceOwner=null;raw.edCell=null;
          if(congratsRestart){
            raw.dig=true;raw.dice=[1,2,3,4,5];raw.spd=[1,1,1,1,1];
            raw.rollSeq=(Number(raw.rollSeq)||0)+1;raw.rollStartedAt=Date.now()-5000;
          }
        }).then(tx=>{
          if(tx.ok){st=Object.assign(defSt(),tx.state);if(congratsRestart)lastSeenRollSeq=Number(st.rollSeq)||0;syncUI(st,true);resetOk=true;}
          else if(tx.state){st=Object.assign(defSt(),tx.state);syncUI(st,true);}
        }).catch(()=>{}).finally(()=>{lock=false;});
        await pendingWrite;
        return resetOk;
      }else{_rst.apply(this,arguments);return true;}
    };
    window.restartKlooGameAfterCongrats=async function(){
      const previous=window.__klooCongratsRestart;
      window.__klooCongratsRestart=true;
      try{const ok=await window.resetGame();if(ok===false)throw new Error("Не удалось сбросить общую партию. Возможно, она уже была перезапущена.");return true;}
      finally{window.__klooCongratsRestart=previous;}
    };
  }
  let passing=false;
  let gameNoticeTimer=null;
  function showGameNotice(message){
    const host=document.fullscreenElement||document.webkitFullscreenElement||document.body;
    let node=document.getElementById("onl-game-notice");
    if(!node){node=document.createElement("div");node.id="onl-game-notice";node.style.cssText="position:fixed;left:50%;bottom:max(24px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483647;max-width:min(90vw,520px);box-sizing:border-box;padding:13px 20px;border:2px solid #F5D77F;border-radius:12px;background:rgba(25,25,25,.96);color:#fff;font:600 16px/1.35 Arial,sans-serif;text-align:center;box-shadow:0 4px 18px rgba(0,0,0,.45);pointer-events:none;opacity:0;transition:opacity .15s ease";}
    if(node.parentElement!==host)host.appendChild(node);
    node.textContent=message;node.style.opacity="1";
    if(gameNoticeTimer)clearTimeout(gameNoticeTimer);
    gameNoticeTimer=setTimeout(()=>{node.style.opacity="0";setTimeout(()=>node.remove(),180);},2300);
  }
  ["fullscreenchange","webkitfullscreenchange"].forEach(eventName=>document.addEventListener(eventName,()=>{
    const node=document.getElementById("onl-game-notice");
    if(node){const host=document.fullscreenElement||document.webkitFullscreenElement||document.body;if(node.parentElement!==host)host.appendChild(node);}
  }));
  async function passT(){
    if((testMode&&testFinished)||(testRoomMode&&st?.testFinished)||rolling||passing)return;
    if(testRoomMode){
      if(!st||slot<0||slot>3||slot!==st.turn)return;
      await flushTestRoomWrite();
      let complete=true;for(let r=0;r<16;r++)for(let c=slot*3;c<slot*3+3;c++){const v=String(grid?.[r]?.[c]??"").trim();if(!v||!VALID_VALUES[r].includes(parseInt(v,10)))complete=false;}
      if(!complete){showGameNotice("Заполните все ячейки своей колонки перед передачей хода.");return;}
      passing=true;
      try{
        const tx=await mutateRoom(raw=>{
          if(raw.turn!==slot||raw.seats?.[slot]?.uid!==UID)return false;
          raw.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>String(raw.grid?.[r]?.[c]??"")));
          for(let r=0;r<16;r++)for(let c=slot*3;c<slot*3+3;c++)raw.grid[r][c]=String(grid?.[r]?.[c]??"");
          raw.turnBaseGrid=raw.grid.map(row=>row.slice());raw.turn=nxtT(raw,slot);raw.testFinished=Boolean(raw.seats.some(Boolean)&&raw.seats.every((seat,i)=>!seat||cntF(raw.grid,i)>=48));raw.dig=false;raw.rc=0;raw.firstDice=null;raw.frz=[false,false,false,false,false];raw.rEnd=0;raw.diceOwner=null;raw.edCell=null;
        });
        if(!tx.ok){if(tx.state){st=Object.assign(defSt(),tx.state);syncUI(st,true,true);}return;}
        st=Object.assign(defSt(),tx.state);grid=st.grid.map(row=>row.slice());window.turnBaseGrid=(st.turnBaseGrid||st.grid).map(row=>row.slice());edCell=null;syncUI(st,true,true);dock();
      }catch(err){showGameNotice(err.message||"Не удалось сохранить тестовую комнату.");}
      finally{passing=false;}
      return;
    }
    if(st&&slot===st.turn&&st.dig){
      if(st.rc<=0){showGameNotice("Сначала сделайте бросок!");return;}
      let filled=[];for(let rr=0;rr<16;rr++){for(let cc=slot*3;cc<slot*3+3;cc++){const bV=(window.turnBaseGrid&&window.turnBaseGrid[rr])?window.turnBaseGrid[rr][cc].trim():"";if(bV===""&&grid[rr][cc].trim()!=="")filled.push({r:rr,c:cc});}}
      if(filled.length===0){showGameNotice("Сначала запишите очки в свою колонку!");return;}
      const kp=(edCell&&filled.some(x=>x.r===edCell.r&&x.c===edCell.c))?edCell:filled[filled.length-1];
      if(filled.length>1){for(const x of filled){if(x.r!==kp.r||x.c!==kp.c){grid[x.r][x.c]="";if(st.grid&&st.grid[x.r])st.grid[x.r][x.c]="";}}if(typeof refreshAll==="function")refreshAll();}
      edCell={r:kp.r,c:kp.c};
    }
    if(!st||slot<0||slot>3||rolling||passing)return;
    if(st.dig&&!edCell){showGameNotice("Сначала запишите очки в свою колонку!");return;}
    if(testMode){
      if(testFinished)return;
      if(st.dig&&edCell){const value=String(grid?.[edCell.r]?.[edCell.c]??"").trim();if(!value||!isAllowedVal(edCell.r,edCell.c,value,false)){showGameNotice("Неверное значение для этого броска!");return;}}
      passing=true;
      st.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>String(grid?.[r]?.[c]??"")));
      const allDone=Array.from({length:testPlayerCount},(_,i)=>cntF(st.grid,i)>=48).every(Boolean);
      st.rc=0;st.firstDice=null;st.frz=Array(5).fill(false);st.rEnd=0;st.diceOwner=null;st.edCell=null;
      if(allDone){testFinished=true;passing=false;edCell=null;syncUI(st,true);dock();if(typeof window.showKlooTestFinished==="function")window.showKlooTestFinished();return;}
      const next=nxtT(st,slot);st.turn=next;slot=next;st.turnBaseGrid=st.grid.map(rw=>[...rw]);window.turnBaseGrid=st.turnBaseGrid.map(rw=>[...rw]);edCell=null;
      if(typeof portKbdVis!=="undefined")portKbdVis=false;const pk=document.getElementById("port-kbd-overlay");if(pk)pk.style.display="none";
      if(typeof selR!=="undefined"){selR=-1;selC=-1;}passing=false;syncUI(st,true);dock();return;
    }
    passing=true;try{await pendingWrite;}catch(e){}
    const roomDB=DB;
    let committed=false,latest=null;
    for(let attempt=0;attempt<5&&!committed;attempt++){
      let rr;try{rr=await fetch(roomDB+"?t="+Date.now(),{cache:"no-store",headers:{"X-Firebase-ETag":"true"}});}catch(err){passing=false;throw err;}
      if(!rr.ok){passing=false;throw new Error("Firebase read failed");}
      const etag=rr.headers.get("ETag"),raw=await rr.json();
      if(!raw||raw.turn!==slot||!raw.seats||raw.seats[slot]?.uid!==UID||Number(raw.rc||0)<=0&&raw.dig||Number(raw.rEnd||0)>Date.now()){latest=raw;break;}
      st=Object.assign(defSt(),raw);
      if(st.dig&&edCell){if(edCell.r<0||edCell.r>=16||edCell.c<slot*3||edCell.c>=slot*3+3){latest=raw;break;}const locVal=String(grid?.[edCell.r]?.[edCell.c]??"").trim();if(!locVal||!isAllowedVal(edCell.r,edCell.c,locVal,false)){latest=raw;break;}}
      const next=Object.assign(defSt(),raw);next.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>raw.grid?.[r]?.[c]!=null?String(raw.grid[r][c]):""));
      if(edCell){next.grid[edCell.r][edCell.c]=String(grid[edCell.r][edCell.c]??"").trim();}next.turn=nxtT(next,slot);next.rc=0;next.firstDice=null;next.frz=Array(5).fill(false);next.rEnd=0;next.edCell=null;next.turnBaseGrid=next.grid.map(rw=>[...rw]);
      let wr;try{wr=await fetch(roomDB,{method:"PUT",headers:{"Content-Type":"application/json","If-Match":etag||"null_etag"},body:JSON.stringify(next)});}catch(err){passing=false;throw err;}
      if(wr.status===412)continue;
      if(!wr.ok){passing=false;throw new Error("Firebase write failed");}
      latest=next;committed=true;
    }
    if(!committed){if(latest){st=Object.assign(defSt(),latest);syncUI(st,true);}passing=false;return;}
    edCell=null;passing=false;st=latest;
    if(typeof portKbdVis!=="undefined")portKbdVis=false;const pk=document.getElementById("port-kbd-overlay");if(pk)pk.style.display="none";
    if(typeof selR!=="undefined"){selR=-1;selC=-1;}dock();syncUI(st,true);
  }
  function syncUI(s,f,forceGrid){
    if(!s)return;
    if(Date.now()-lastFrzTs<3000&&st&&Array.isArray(st.frz))s.frz=[...st.frz];
    for(let i=0;i<4;i++){if(!s.seats||!s.seats[i])s.players[i]="ИГРОК-"+(i+1);}
    if(!(slot>=0&&slot<=3&&slot===s.turn)){if(Array.isArray(s.turnBaseGrid))window.turnBaseGrid=s.turnBaseGrid.map(r=>[...r]);if(s.edCell!==undefined)edCell=s.edCell;}const aw=s.seats.map((x,i)=>isAway(x,i)),h=JSON.stringify({g:s.grid,p:s.players,aw,t:s.turn,d:s.dice,f:s.frz,r:s.rc,dg:s.dig,tf:s.testFinished,tr:s.testRound});if(!f&&h===hash)return;hash=h;
    for(let r=0;r<16;r++)for(let c=0;c<12;c++){if(!forceGrid&&slot>=0&&slot<=3&&slot===s.turn&&Math.floor(c/3)===slot)continue;grid[r][c]=s.grid[r][c]||"";}
    for(let i=0;i<4;i++){players[i]=s.players[i]||("ИГРОК-"+(i+1));const disp=aw[i]?"ОТОШЁЛ":players[i],inp=document.getElementById("pname-"+i);if(inp&&inp.value!==disp){inp.value=disp;if(typeof adjustPlayerFont==="function")adjustPlayerFont(inp);}}
    if(typeof refreshAll==="function")refreshAll();lockNames();
    document.querySelectorAll(".p-name").forEach((el,i)=>{
      const idx=i%4,isP=document.getElementById("stage")?.classList.contains("port"),dk=document.getElementById("stage")?.classList.contains("dark");
      el.style.setProperty("opacity","1","important");
      if(isP){
        const bg=(idx===s.turn)?"#1B7A43":(dk?"#FFFFFF":"#000000");
        const fg=(idx===s.turn)?"#FFFFFF":(dk?"#000000":"#FFFFFF");
        el.style.setProperty("background",bg,"important");
        el.style.setProperty("color",fg,"important");
        el.style.setProperty("-webkit-text-fill-color",fg,"important");
      }else{
        if(aw[idx]){el.style.setProperty("background","#4e342e","important");el.style.setProperty("color","#FFB74D","important");}
        else if(idx===s.turn){el.style.setProperty("background","#146c38","important");el.style.setProperty("color","#FFF","important");}
        else{el.style.removeProperty("background");el.style.removeProperty("color");}
      }
    });
    const sw=document.getElementById("sw-onl-dice"),lr=document.getElementById("lbl-dice-real"),ld=document.getElementById("lbl-dice-dig");if(sw)sw.classList.toggle("on",Boolean(s.dig));if(lr)lr.classList.toggle("act",!s.dig);if(ld)ld.classList.toggle("act",Boolean(s.dig));dock();
  }
  let lastUserActivity=Date.now();
  ["pointerdown","keydown","touchstart","click"].forEach(ev=>document.addEventListener(ev,()=>{lastUserActivity=Date.now();},{passive:true}));
  let testRoomWriteTimer=null,testRoomWriteQueue=Promise.resolve();
  function queueTestRoomWrite(){
    testRoomWriteQueue=testRoomWriteQueue.catch(()=>{}).then(async()=>{
      if(!testRoomMode||!st||st.testFinished||slot<0||slot>3)return;
      const tx=await mutateRoom(raw=>{
        if(raw.seats?.[slot]?.uid!==UID||raw.turn!==slot)return false;
        raw.grid=Array.from({length:16},(_,r)=>Array.from({length:12},(_,c)=>String(raw.grid?.[r]?.[c]??"")));
        for(let r=0;r<16;r++)for(let c=slot*3;c<slot*3+3;c++)raw.grid[r][c]=String(grid?.[r]?.[c]??"");
        raw.turnBaseGrid=raw.grid.map(row=>row.slice());raw.dig=false;
      });
      if(tx.ok)st=Object.assign(defSt(),tx.state);
    }).catch(()=>{});
    return testRoomWriteQueue;
  }
  function scheduleTestRoomWrite(){if(!testRoomMode)return;if(testRoomWriteTimer)clearTimeout(testRoomWriteTimer);testRoomWriteTimer=setTimeout(()=>{testRoomWriteTimer=null;queueTestRoomWrite();},350);}
  async function flushTestRoomWrite(){if(testRoomWriteTimer){clearTimeout(testRoomWriteTimer);testRoomWriteTimer=null;queueTestRoomWrite();}await testRoomWriteQueue;}
  const pushNow=()=>{if(!testMode&&!testRoomMode&&st&&slot>=0&&slot<=3){pendingWrite=mutateRoom(raw=>{if(raw.seats?.[slot]?.uid!==UID||raw.turn!==slot)return false;for(let r=0;r<16;r++)for(let c=slot*3;c<slot*3+3;c++)raw.grid[r][c]=grid[r][c]??"";raw.seats[slot].ping=Date.now();raw.seats[slot].lastSeen={".sv":"timestamp"};raw.seats[slot].away=false;}).catch(()=>{});}};
  // Serialize presence writes so a delayed heartbeat cannot overwrite a later hide/show event.
  let presenceQueue=Promise.resolve();
  const writePresence=aw=>{
    if(testMode||slot<0||slot>3)return presenceQueue;
    presenceQueue=presenceQueue.catch(()=>{}).then(()=>mutateRoom(raw=>{
      if(raw.seats?.[slot]?.uid!==UID)return false;
      raw.seats[slot].away=Boolean(aw);
      if(!aw){raw.seats[slot].ping=Date.now();raw.seats[slot].lastSeen={".sv":"timestamp"};}
    })).catch(()=>{});
    return presenceQueue;
  };
  const sendAway=aw=>writePresence(aw);
  // Presence heartbeat is independent of the game polling/rolling/lock cycle.
  setInterval(()=>{
    if(document.visibilityState==="visible"&&slot>=0&&slot<=3)writePresence(false);
  },3000);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")lastUserActivity=Date.now();sendAway(document.visibilityState!=="visible");});
  window.addEventListener("pagehide",()=>sendAway(true));
  function isAllowedVal(r,c,raw,partial){
    const s=String(raw||"").trim();if(!s)return true;
    if(partial&&s==="-")return r<=5;
    let allowed;
    if(r===15){
      // In test mode, do not depend on filled/zero cells or turn-start snapshots.
      // Allow any score that the currently displayed dice produce for rows 6-14.
      if(testMode){
        allowed=[0];
        if(Number(st.rc)>0&&Array.isArray(st.dice)&&st.dice.length===5){
          for(let gr=6;gr<=14;gr++){
            for(const value of okDice(gr,st.dice,1,c,grid,null)){
              if(value>0)allowed.push(value);
            }
          }
        }
      }else{
        const first=Array.isArray(st.firstDice)&&st.firstDice.length===5?st.firstDice:(Number(st.rc)>0&&Array.isArray(st.dice)&&st.dice.length===5?st.dice:null);
        const source=Array.isArray(st.grid)?st.grid:(Array.isArray(st.turnBaseGrid)?st.turnBaseGrid:window.turnBaseGrid);
        allowed=first?okDice(15,first,1,c,source,first):[0];
      }
    }else{
      allowed=okDice(r,st.dice,st.rc,c,st.grid,st.firstDice);
    }
    allowed=allowed.filter(v=>(VALID_VALUES[r]||[]).includes(v)).map(String);
    if(partial)return allowed.some(a=>a===s||(a.startsWith(s)&&s.length<a.length));
    return allowed.includes(s);
  }
  setTimeout(()=>{mountSw();
    if(typeof selectCell==="function"){const _s=selectCell;selectCell=function(r,c){if(testRoomMode&&st?.testFinished)return;if(st&&(slot===99||Math.floor(c/3)!==slot||slot!==st.turn))return;if(st&&window.turnBaseGrid&&window.turnBaseGrid[r]&&window.turnBaseGrid[r][c]&&window.turnBaseGrid[r][c].trim()!==""&&!(testMode&&r===15))return;return _s.apply(this,arguments);};}
    if(typeof inputChar==="function"){const _ic=inputChar;inputChar=function(){if(testRoomMode&&(!st||st.testFinished||slot<0||slot>3||slot!==st.turn||selR<14||selR>15||selC<slot*3||selC>=slot*3+3))return;const r=selR,c=selC,prev=(r>=0&&c>=0)?(grid[r][c]||""):"",res=_ic.apply(this,arguments);if(st&&slot>=0&&slot<=3&&r>=0&&c>=0&&Math.floor(c/3)===slot&&slot===st.turn){const v=(grid[r][c]||"").trim();if(testRoomMode){if(r<14&&v!==prev){grid[r][c]=prev;if(typeof refreshAll==="function")refreshAll();}else if(r>=14&&r<=15)scheduleTestRoomWrite();return res;}if(v&&st.dig&&!isAllowedVal(r,c,v,true)){grid[r][c]=prev;if(typeof refreshAll==="function")refreshAll();return res;}if(v&&v!=="-"){if(!window.turnBaseGrid)window.turnBaseGrid=grid.map((rw,ri)=>rw.map((vl,ci)=>(ri===r&&ci===c)?prev:vl));for(let rr=0;rr<16;rr++){for(let cc=slot*3;cc<slot*3+3;cc++){if((rr!==r||cc!==c)&&(!window.turnBaseGrid[rr]||window.turnBaseGrid[rr][cc].trim()===""))grid[rr][cc]="";}}edCell={r,c};if(typeof refreshAll==="function")refreshAll();}}return res;};}
    if(typeof backspace==="function"){const _bk=backspace;backspace=function(){if(testRoomMode&&(!st||st.testFinished||slot<0||slot>3||slot!==st.turn||selR<14||selR>15||selC<slot*3||selC>=slot*3+3))return;const r=selR,c=selC,res=_bk.apply(this,arguments);if(testRoomMode){scheduleTestRoomWrite();return res;}if(st&&slot>=0&&slot<=3&&r>=0&&c>=0){if(!(grid[r][c]||"").trim()&&edCell&&edCell.r===r&&edCell.c===c)edCell=null;if(typeof refreshAll==="function")refreshAll();}return res;};}
    if(typeof sanitizeCell==="function"){const _z=sanitizeCell;sanitizeCell=function(r,c){if(testRoomMode&&(!st||st.testFinished||slot<0||slot>3||slot!==st.turn||r<14||r>15||Math.floor(c/3)!==slot))return;_z.apply(this,arguments);if(testRoomMode){scheduleTestRoomWrite();return;}if(!st||slot<0||slot>3||Math.floor(c/3)!==slot||slot!==st.turn)return;const v=(grid[r][c]||"").trim();if(!v){if(edCell&&edCell.r===r&&edCell.c===c)edCell=null;return;}if(st.dig&&!isAllowedVal(r,c,v,false)){grid[r][c]="";if(edCell&&edCell.r===r&&edCell.c===c)edCell=null;if(typeof refreshAll==="function")refreshAll();return;}if(!window.turnBaseGrid)window.turnBaseGrid=grid.map((rw,ri)=>rw.map((vl,ci)=>(ri===r&&ci===c)?"":vl));for(let rr=0;rr<16;rr++){for(let cc=slot*3;cc<slot*3+3;cc++){if((rr!==r||cc!==c)&&(!window.turnBaseGrid[rr]||window.turnBaseGrid[rr][cc].trim()===""))grid[rr][cc]="";}}edCell={r,c};if(typeof refreshAll==="function")refreshAll();setTimeout(()=>{const isP=document.getElementById("stage")?.classList.contains("port");if(!isP){window.landKbdOpen=false;if(typeof selR!=="undefined"){selR=-1;selC=-1;}}dock();},160);};}
  },450);
  function renderLocalVisibility(){
    const isP=document.getElementById("stage")?.classList.contains("port");
    if(isP){
      const k=document.getElementById("port-kbd-overlay");
      if(k)k.style.display=(fieldVisible&&typeof portKbdVis!=="undefined"&&portKbdVis)?"grid":"none";
      const b=document.getElementById("port-kbd-btn");if(b)b.classList.remove("locked");
    }else{
      fieldVisible=true;
      const lp=document.getElementById("land-pad"),od=document.getElementById("onl-dice-dock");
      if(st&&st.dig&&!window.landKbdOpen){
        if(lp)lp.style.setProperty("display","none","important");
        if(od)od.style.setProperty("display","grid","important");
      }else{
        if(lp)lp.style.setProperty("display","grid","important");
        if(od)od.style.setProperty("display","none","important");
      }
    }
    dock();
  }
  function localSingleTap(){
    const isP=document.getElementById("stage")?.classList.contains("port");
    if(!isP){
      window.landKbdOpen=!window.landKbdOpen;
      if(window.landKbdOpen&&typeof selR!=="undefined"&&selR<0&&st&&slot>=0&&slot<=3){
        for(let r=0;r<16;r++){let f=false;for(let c=slot*3;c<slot*3+3;c++){if(!(grid[r][c]||"").trim()){if(typeof selectCell==="function")selectCell(r,c);f=true;break;}}if(f)break;}
      }
      renderLocalVisibility();
      return;
    }
    if(!fieldVisible||typeof portKbdVis==="undefined")return;
    portKbdVis=!portKbdVis;if(typeof portKbdLock!=="undefined")portKbdLock=false;
    renderLocalVisibility();if(portKbdVis&&typeof fitStage==="function")fitStage();
  }
  function localDoubleTap(){
    const isP=document.getElementById("stage")?.classList.contains("port");
    if(!isP)return;
    window.landKbdOpen=false;if(typeof portKbdVis!=="undefined")portKbdVis=false;if(typeof portKbdLock!=="undefined")portKbdLock=false;
    fieldVisible=!fieldVisible;renderLocalVisibility();
  }
  function installLocalButton(){
    let tapTimer=null,lastFire=0;
    const stripBtn=()=>{if(typeof portKbdLock!=="undefined")portKbdLock=false;const b=document.getElementById("port-kbd-btn");if(b){b.removeAttribute("onclick");b.removeAttribute("ondblclick");b.classList.remove("locked");}};
    stripBtn();setInterval(stripBtn,500);
    const hitKbd=ev=>{
      const t=ev.target;
      if(!t||!t.closest)return null;
      const isP=document.getElementById("stage")?.classList.contains("port");
      if(isP)return t.closest("#port-kbd-btn");
      return t.closest("#onl-kbd")||(st&&st.dig?t.closest('.vkey[data-kind="sound"]'):null);
    };
    document.addEventListener("pointerup",ev=>{
      const el=hitKbd(ev);if(!el)return;
      ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();
      const isP=document.getElementById("stage")?.classList.contains("port");
      if(!isP){localSingleTap();return;}
      const now=Date.now();
      if(now-lastFire<360){if(tapTimer)clearTimeout(tapTimer);tapTimer=null;lastFire=0;localDoubleTap();return;}
      lastFire=now;tapTimer=setTimeout(()=>{tapTimer=null;localSingleTap();},370);
    },true);
    document.addEventListener("click",ev=>{
      const el=hitKbd(ev);if(!el)return;
      ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();
    },true);
    document.addEventListener("dblclick",ev=>{
      const el=hitKbd(ev);if(!el)return;
      ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();
    },true);
    document.addEventListener("click",ev=>{
      const d3=ev.target?.closest?.('img[src*="btn_dice3"]');if(!d3||!st||!st.dig)return;
      ev.preventDefault();ev.stopPropagation();ev.stopImmediatePropagation();roll4s();
    },true);
  }
if(typeof buildUI==="function"&&!buildUI._onlSync){const _ob=buildUI;buildUI=function(){_ob.apply(this,arguments);renderLocalVisibility();};buildUI._onlSync=true;}
  installLocalButton();
  let lostSince=Number(localStorage.getItem("pknew_lost_ts")||0)||0;
  function updLostBanner(ms){
    let b=document.getElementById("onl-lost-banner");
    if(ms<=0){if(b)b.remove();return;}
    if(!b){b=document.createElement("div");b.id="onl-lost-banner";b.style.cssText="position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:999999;background:rgba(160,15,15,0.95);color:#FFF;border:2px solid #FFD54F;border-radius:10px;padding:7px 14px;font-family:'BookmanLocal',serif;font-weight:900;font-size:14px;letter-spacing:0.5px;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,0.6);white-space:nowrap;";document.body.appendChild(b);}
    const left=Math.max(0,300000-ms),mm=String(Math.floor(left/60000)).padStart(2,"0"),ss=String(Math.floor((left%60000)/1000)).padStart(2,"0");
    b.textContent=`СВЯЗЬ ПОТЕРЯНА ${mm}:${ss}`;
  }
  async function forceLocalKick(){
    const wasTestRoom=testRoomMode;
    try{await mutateRoom(raw=>{const idx=(raw.seats||[]).findIndex(x=>x&&x.uid===UID);if(idx>=0)removeSeatData(raw,idx);});}catch(e){}
    if(wasTestRoom){rotateRoomIdentity(true);}
    lostSince=0;try{localStorage.removeItem("pknew_lost_ts");if(wasTestRoom){localStorage.removeItem("pknew_test_nick");localStorage.removeItem("pknew_test_myname");}else{localStorage.removeItem("pknew_nick");localStorage.removeItem("pknew_myname");}}catch(e){}
    updLostBanner(0);slot=-1;edCell=null;savedNick="";MY_NAME="";
    for(let r=0;r<16;r++)for(let c=0;c<12;c++)if(typeof grid!=="undefined")grid[r][c]="";
    if(typeof refreshAll==="function")refreshAll();const d=document.getElementById("onl-dice-dock");if(d)d.style.display="none";
    if(typeof stopMusic==="function")stopMusic();if(typeof showSplash==="function")showSplash();
    if(wasTestRoom){testRoomMode=false;DB=NORMAL_DB;useRoomIdentity(false);}
    setTimeout(()=>alert("Вы были отключены от стола за 5 минут отсутствия!"),200);
  }
  function shiftLocalColumnsLeft(count){
    if(!count||count<1)return;
    for(let r=0;r<16;r++){
      const row=grid[r].slice();
      for(let c=0;c<12;c++)grid[r][c]=(c<12-count*3)?(row[c+count*3]??""):"";
    }
    if(Array.isArray(window.turnBaseGrid))for(let r=0;r<16;r++){
      const row=window.turnBaseGrid[r].slice();
      for(let c=0;c<12;c++)window.turnBaseGrid[r][c]=(c<12-count*3)?(row[c+count*3]??""):"";
    }
    if(edCell&&Number.isInteger(edCell.c))edCell.c-=count*3;
    if(typeof refreshAll==="function")refreshAll();
  }
  function hasExpiredSeat(s){return Boolean(s&&Array.isArray(s.seats)&&s.seats.some(x=>x&&x.uid&&Date.now()-Number(x.lastSeen||x.ping||0)>=300000));}
  async function cleanupExpiredSeats(){
    const now=Date.now(),isTestRoom=testRoomMode;
    try{const tx=await mutateRoom(raw=>{
      if(!Array.isArray(raw.seats))return false;
      const expired=[];for(let i=3;i>=0;i--){const seat=raw.seats[i];if(seat&&seat.uid&&now-Number(seat.lastSeen||seat.ping||0)>=300000)expired.push(i);}
      if(!expired.length)return false;
      for(const idx of expired)removeSeatData(raw,idx,isTestRoom);
    });
      if(tx.ok&&slot>=0&&slot<=3){const old=slot,ni=(tx.state.seats||[]).findIndex(x=>x&&x.uid===UID);if(ni>=0){if(ni<old)shiftLocalColumnsLeft(old-ni);slot=ni;}else if(slot>=0){forceLocalKick();}}
    }catch(e){}
  }
  document.addEventListener("visibilitychange",()=>{
    if(slot>=0&&slot<=3){
      if(document.visibilityState!=="visible"){if(!lostSince){lostSince=Date.now();try{localStorage.setItem("pknew_lost_ts",String(lostSince));}catch(e){}}}
      else if(lostSince&&(Date.now()-lostSince>=300000)){forceLocalKick();}
    }
  });
  setInterval(async()=>{
    mountSw();
    if(testMode)return;
    if(slot>=0&&slot<=3&&lostSince){
      const el=Date.now()-lostSince;
      if(el>=22000)updLostBanner(el);
    }
    if(lock||rolling||slot===-1)return;
    const s=await getR();
    if(!s){if(slot>=0&&slot<=3&&!lostSince){lostSince=Date.now();try{localStorage.setItem("pknew_lost_ts",String(lostSince));}catch(e){}}return;}
    if(testRoomMode){const round=Number(s.testRound)||0;if(testRoomRoundSeen===null)testRoomRoundSeen=round;else if(round!==testRoomRoundSeen){testRoomRoundSeen=round;window.__testRoomAwarded=false;}}
    const ownIndex=(s.seats||[]).findIndex(x=>x&&x.uid===UID);
    if(slot>=0&&slot<=3&&ownIndex<0){forceLocalKick();return;}
    if(ownIndex>=0){if(slot>=0&&slot<=3&&ownIndex<slot)shiftLocalColumnsLeft(slot-ownIndex);slot=ownIndex;}
    if(document.visibilityState==="visible"&&lostSince){lostSince=0;try{localStorage.removeItem("pknew_lost_ts");}catch(e){}updLostBanner(0);}
    const incomingRollSeq=Number(s.rollSeq)||0;
    const isNewRoll=lastSeenRollSeq===null ? Boolean(incomingRollSeq&&Number(s.rollStartedAt)&&Date.now()-Number(s.rollStartedAt)<4000) : incomingRollSeq!==lastSeenRollSeq;
    if(incomingRollSeq)lastSeenRollSeq=incomingRollSeq;
    st=s;
    if(Math.random()<0.12)cleanupExpiredSeats();
    if(isNewRoll&&!rolling){
      rolling=true;syncUI(s,true);
      // Start remote animation on local receipt; never compare clocks of different devices.
      anim(s.dice,s.spd,()=>{rolling=false;syncUI(st,true);},Date.now());
    }else syncUI(s,false);
  },900);
  function installTestRoomEntry(){
    const settings=document.getElementById("modal-settings"),header=settings&&settings.querySelector(".m-hdr"),title=header&&header.querySelector(".m-title");
    if(!settings||!header||!title||document.getElementById("settings-test-question"))return;
    const style=document.createElement("style");style.id="online-test-room-entry-style";style.textContent="#modal-settings .m-hdr{position:relative}#settings-test-question{position:absolute;right:44px;top:0;width:36px;height:36px;display:none;align-items:center;justify-content:center;padding:0;background:#D50000;color:#FFF;border:0;border-radius:6px;font-family:Arial,sans-serif;font-size:23px;line-height:1;font-weight:900;cursor:pointer;z-index:2}";document.head.appendChild(style);
    const question=document.createElement("button");question.id="settings-test-question";question.type="button";question.textContent="?";question.setAttribute("aria-label","Открыть онлайн тестовый стол");header.appendChild(question);
    let lastTap=0,visible=false;const show=on=>{visible=Boolean(on);question.style.display=visible?"flex":"none";};
    title.style.userSelect="none";title.addEventListener("pointerup",ev=>{if(ev.pointerType==="mouse"&&ev.button!==0)return;const now=Date.now();if(now-lastTap<420){lastTap=0;show(!visible);}else lastTap=now;});title.addEventListener("dblclick",ev=>ev.preventDefault());
    question.addEventListener("click",ev=>{ev.preventDefault();ev.stopPropagation();show(false);lastTap=0;if(typeof window.openTestLobby==="function")window.openTestLobby();});
    const oldClose=window.closeModal;if(typeof oldClose==="function"&&!oldClose._testRoomWrapped){const wrapped=function(id){if(id==="modal-settings"){show(false);lastTap=0;}return oldClose.apply(this,arguments);};wrapped._testRoomWrapped=true;window.closeModal=wrapped;}
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",installTestRoomEntry);else installTestRoomEntry();
  const oldSaveAuto=window.saveAuto;
  if(typeof oldSaveAuto==="function")window.saveAuto=function(){if(testRoomMode)return;return oldSaveAuto.apply(this,arguments);};
  const oldCheck=window.checkLeaderboard;
  if(typeof oldCheck==="function")window.checkLeaderboard=function(pIdx,score,winnerIndexes){
    if(testRoomMode){if(!st?.testFinished||window.__testRoomAwarded)return;window.__testRoomAwarded=true;const leaders=Number(score)>200&&typeof getLeaders==="function"?getLeaders().slice().sort((a,b)=>Number(b.score)-Number(a.score)):[];const rank=Number(score)>200?leaders.filter(x=>Number(x.score)>=Number(score)).length+1:0;if(typeof window.showKlooWinnerAward==="function")window.showKlooWinnerAward(rank>0?"leader":"winner",pIdx,score,rank,winnerIndexes);return;}
    return oldCheck.apply(this,arguments);
  };
})();