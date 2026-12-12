// websocket link to server/. Loads after cats.js and takes over `net.send`.
// ?ws=ws://host:port overrides the target (handy when serving the overlay from somewhere else).
(()=>{
  const url = q.get('ws') || (location.protocol==='https:'?'wss://':'ws://')+location.host;
  let ws=null, retry=1000, denied=false;
  function connect(){
    ws=new WebSocket(url);
    ws.onopen=()=>{ retry=1000; lastState=''; let token=''; if(PLAY) try{ token=localStorage.getItem('chatcats_link')||''; }catch{}
      ws.send(JSON.stringify({type:'hello',role:PLAY?'play':'overlay',key:q.get('key')||'',token})); logLine('server','','connected'); };
    ws.onclose=()=>{ ws=null; if(denied) return; setTimeout(connect, retry); retry=Math.min(retry*2, 10000); };
    ws.onerror=()=>ws?.close();
    ws.onmessage=e=>{ let m; try{ m=JSON.parse(e.data); }catch{ return; }
      if(m.type==='denied'){ logLine('server','','denied — add ?key=<ADMIN_KEY> to the overlay URL'); denied=true; return; }
      if(m.type==='init') applyInit(m);
      else if(PLAY){   // companion: mirror state, visual-only events
        if(m.type==='state') applyState(m);
        else if(m.type==='props' && Array.isArray(m.props)) applyRemoteProps(m.props);
        else if(m.type==='event' && ['fish','laser','confetti'].includes(m.name)) events[m.name](m);
        else if(m.type==='banner') banner(m.text,m.ms);
        else if(m.type==='config'){ if(m.env&&!envLocked) setEnv(m.env); if(m.species){ SPECIES_MODE=m.species; syncRoomButtons(); } if(m.daynight!=null&&q.get('daynight')==null){ DAYNIGHT=!!m.daynight; applyTimeOfDay(); } if(m.holiday!=null&&!q.get('holiday')) setHoliday(m.holiday); if(m.webPlay!=null){ PAD_MODE=+m.webPlay; document.body.classList.toggle('nopad',!PAD_MODE); } }
        else if(m.type==='cooldown' && m.ms && window.onPadCooldown) window.onPadCooldown(m.ms);
        else if(['linkcode','linked','padmsg'].includes(m.type)) window.onPadMsg?.(m);
        else if(m.type==='full'){ const h=document.getElementById('playhint'); if(h) h.textContent='room is full, try again later'; }
      }
      else if(m.type==='chat') handleChat(m.user, m.msg, m.key, m.away||0, m.lvl||0);
      else if(m.type==='event' && events[m.name]) events[m.name](m);
      else if(m.type==='props' && Array.isArray(m.props)) applyRemoteProps(m.props);
      else if(m.type==='zones' && !zonesLocked && Array.isArray(m.zones)){ zones=m.zones; rebuildZones(); }
      else if(m.type==='twitch') handleTwitch(m);
      else if(m.type==='vibe') vibe(m.kind);
      else if(m.type==='energy') setEnergy(m.perMin);
      else if(m.type==='cooldown'){ const c=cats.get(m.key); if(c) c.say('⏳'); }
      else if(m.type==='config'){ if(m.maxCats) MAX_CATS=m.maxCats; if(m.env&&!envLocked) setEnv(m.env); if(m.species){ SPECIES_MODE=m.species; syncRoomButtons(); } if(m.daynight!=null&&q.get('daynight')==null){ DAYNIGHT=!!m.daynight; applyTimeOfDay(); } if(m.holiday!=null&&!q.get('holiday')) setHoliday(m.holiday); if(m.autoRefillMin!=null) AUTO_REFILL_MIN=+m.autoRefillMin; if(m.chaos!=null) CHAOS=+m.chaos; if(m.volume!=null) SFX.volume(m.volume); }
      else if(m.type==='watchers') watchers=m.n;
      else if(m.type==='poke') handlePoke(m.x,m.z);
      else if(m.type==='playlink') banner('🐾 play along: '+m.url, 10000);
    };
  }
  net.connected=()=>!!(ws&&ws.readyState===1);
  net.send=o=>{ if(ws&&ws.readyState===1) ws.send(JSON.stringify(o)); };
  if(q.get('ws')!=='0') connect();
})();
