seconst $ = s => document.querySelector(s);
let token = localStorage.getItem('stll_token') || '';
let me = null, mode = 'login', socket = null, localStream = null, currentLive = null, viewerRoom = null;
const peers = new Map(), viewerPeers = new Map();
const authView=$('#authView'), appView=$('#appView');
function api(url, opts={}) { return fetch(url,{...opts,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`} : {}),...(opts.headers||{})}}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'A apărut o eroare');return d;});}
function showError(msg){$('#authError').textContent=msg;}
function setMode(m){mode=m;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===m));$('#authSubmit').innerHTML=m==='login'?'Intră în cont <span>→</span>':'Creează cont <span>→</span>';$('#password').autocomplete=m==='login'?'current-password':'new-password';showError('');}
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.tab)));
$('#authForm').addEventListener('submit',async e=>{e.preventDefault();showError('');try{const data=await api('/api/'+(mode==='login'?'login':'register'),{method:'POST',body:JSON.stringify({username:$('#username').value,password:$('#password').value})});token=data.token;localStorage.setItem('stll_token',token);me=data.user;enterApp();}catch(err){showError(err.message);}});
async function enterApp(){try{const d=await api('/api/me');me=d.user;authView.classList.add('hidden');appView.classList.remove('hidden');$('#userBadge').textContent='@'+me.username;$('#userBadge').classList.remove('hidden');connectSocket();}catch{logout();}}
function logout(){if(socket)socket.disconnect();token='';me=null;localStorage.removeItem('stll_token');authView.classList.remove('hidden');appView.classList.add('hidden');$('#userBadge').classList.add('hidden');}
$('#logout').onclick=logout;
function connectSocket(){socket=io({auth:{token}});socket.on('live:gift', g => {
  const msg = {
    roomId: g.roomId,
    system: true,
    text: `🎁 @${g.username} a trimis ${g.label} (+${g.points} puncte)`
socket.on('rtc:offer', async ({from, offer}) => {
  if (!viewerRoom || !localStream) return;

  const pc = makePeer(from, true);

  localStream.getTracks().forEach(track => {
    pc.addTrack(track, localStream);
  });

  await pc.setRemoteDescription(offer);

  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  socket.emit('rtc:answer', {
    to: from,
    answer
  });
});
socket.on('rtc:answer',async({from,answer})=>{const pc=peers.get(from)||viewerPeers.get(from);if(pc)await pc.setRemoteDescription(answer);});
socket.on('rtc:ice',async({from,candidate})=>{const pc=peers.get(from)||viewerPeers.get(from);if(pc&&candidate)try{await pc.addIceCandidate(candidate);}catch(e){console.warn(e);}});
socket.on('live:joined',d=>{$('#viewerTitle').textContent='LIVE cu '+d.host;$('#viewer').classList.remove('hidden');$('#viewerMessages').innerHTML='';});
socket.on('live:ended',()=>{if(viewerRoom)leaveViewer();if(currentLive)stopLocalUI();});
}function makePeer(id,isViewer){
  const pc=new RTCPeerConnection({
    iceServers:[{urls:'stun:stun.l.google.com:19302'}]
  });

  (isViewer?viewerPeers:peers).set(id,pc);

  let guestVideo=null;
  let guestBox=null;

  if(!isViewer){
    guestBox=document.createElement('div');
    guestBox.style.cssText='margin:10px;padding:10px;background:#172342;border-radius:12px;';

    const label=document.createElement('div');
    label.textContent='🎥 Participant LIVE';
    label.style.cssText='color:white;margin-bottom:8px;font-weight:bold;';

    guestVideo=document.createElement('video');
    guestVideo.autoplay=true;
    guestVideo.playsInline=true;
    guestVideo.style.cssText='width:100%;max-width:400px;border-radius:10px;background:#000;';

    guestBox.append(label,guestVideo);
    $('#studio').appendChild(guestBox);
  }

  pc.onicecandidate=e=>{
    if(e.candidate){
      socket.emit('rtc:ice',{to:id,candidate:e.candidate});
    }
  };

  pc.ontrack=e=>{
    const stream=e.streams[0]||new MediaStream([e.track]);

    if(isViewer){
      $('#remoteVideo').srcObject=stream;
      $('#viewerMessage').classList.add('hidden');
    }else if(guestVideo){
      guestVideo.srcObject=stream;
    }
  };

  pc.onconnectionstatechange=()=>{
    if(['failed','closed','disconnected'].includes(pc.connectionState)){
      pc.close();
      peers.delete(id);
      viewerPeers.delete(id);

      if(guestBox)guestBox.remove();
    }
  };

  return pc;
}
function renderLives(lives){const el=$('#liveList');if(!lives.length){el.innerHTML='<div class="empty">Nu este nimeni LIVE acum. Fii primul!</div>';return;}el.innerHTML='';lives.forEach(l=>{const item=document.createElement('div');item.className='live-item';const info=document.createElement('div');const b=document.createElement('b');b.textContent='● '+l.host;const sm=document.createElement('small');sm.textContent=l.viewers+' spectatori';info.append(b,sm);const btn=document.createElement('button');btn.className='join';btn.textContent='Urmărește';btn.onclick=()=>joinLive(l.id);item.append(info,btn);el.append(item);});}
function appendMessage(container,m){const div=document.createElement('div');div.className='message'+(m.system?' system':'');if(m.system)div.textContent=m.text;else{const b=document.createElement('b');b.textContent=m.username+':';const span=document.createElement('span');span.textContent=m.text;div.append(b,span);}container.append(div);container.scrollTop=container.scrollHeight;}
$('#startLive').onclick=async()=>{try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera necesită HTTPS sau localhost.');$('#cameraStatus').textContent='Se solicită accesul la cameră și microfon…';localStream=await navigator.mediaDevices.getUserMedia({video:true,audio:true});$('#localVideo').srcObject=localStream;$('#cameraMessage').classList.add('hidden');socket.emit('live:start');$('#cameraStatus').textContent='Camera este activă.';}catch(e){$('#cameraStatus').textContent=e.message;alert(e.message);}};
$('#stopLive').onclick=()=>{if(currentLive)socket.emit('live:stop',{roomId:currentLive});stopLocalUI();};
function stopLocalUI(){if(localStream)localStream.getTracks().forEach(t=>t.stop());localStream=null;peers.forEach(p=>p.close());peers.clear();currentLive=null;$('#localVideo').srcObject=null;$('#studio').classList.add('hidden');$('#cameraMessage').classList.remove('hidden');$('#cameraStatus').textContent='Transmisia s-a oprit.';}
$('#overlayInput').addEventListener('input',e=>$('#overlayText').textContent=e.target.value);
$('#chatForm').onsubmit=e=>{e.preventDefault();const text=$('#chatInput').value.trim();if(text&&currentLive){socket.emit('chat:send',{roomId:currentLive,text});$('#chatInput').value='';}};
async function joinLive(id){
  try{
    viewerRoom=id;
    $('#viewer').classList.remove('hidden');
    $('#viewerMessage').classList.remove('hidden');
    $('#remoteVideo').srcObject=null;
    $('#viewerMessages').innerHTML='';
function makePeer(id,isViewer){
  const pc=new RTCPeerConnection({
    iceServers:[{urls:'stun:stun.l.google.com:19302'}]
  });

  (isViewer?viewerPeers:peers).set(id,pc);

  let guestVideo=null;
  let guestBox=null;

  if(!isViewer){
    guestBox=document.createElement('div');
    guestBox.style.cssText='margin:10px;padding:10px;background:#172342;border-radius:12px;';

    const label=document.createElement('div');
    label.textContent='🎥 Participant LIVE';
    label.style.cssText='color:white;margin-bottom:8px;font-weight:bold;';

    guestVideo=document.createElement('video');
    guestVideo.autoplay=true;
    guestVideo.playsInline=true;
    guestVideo.style.cssText='width:100%;max-width:400px;border-radius:10px;background:#000;';

    guestBox.append(label,guestVideo);
    $('#studio').appendChild(guestBox);
  }

  pc.onicecandidate=e=>{
    if(e.candidate){
      socket.emit('rtc:ice',{to:id,candidate:e.candidate});
    }
  };

  pc.ontrack=e=>{
    const stream=e.streams[0]||new MediaStream([e.track]);

    if(isViewer){
      $('#remoteVideo').srcObject=stream;
      $('#viewerMessage').classList.add('hidden');
    }else if(guestVideo){
      guestVideo.srcObject=stream;
    }
  };

  pc.onconnectionstatechange=()=>{
    if(['failed','closed','disconnected'].includes(pc.connectionState)){
      pc.close();
      peers.delete(id);
      viewerPeers.delete(id);

      if(guestBox)guestBox.remove();
    }
  };

  return pc;
}
    if(!localStream){
      localStream=await navigator.mediaDevices.getUserMedia({
        video:true,
        audio:true
      });
    }

    socket.emit('live:join',{roomId:id});

  }catch(e){
    alert('Nu pot activa camera sau microfonul: '+e.message);
  }
}
function leaveViewer(){viewerPeers.forEach(p=>p.close());viewerPeers.clear();viewerRoom=null;$('#viewer').classList.add('hidden');$('#remoteVideo').srcObject=null;}
$('#leaveViewer').onclick=leaveViewer;
$('#viewerChatForm').onsubmit=e=>{e.preventDefault();const text=$('#viewerChatInput').value.trim();if(text&&viewerRoom){socket.emit('chat:send',{roomId:viewerRoom,text});$('#viewerChatInput').value='';}};
if(token)enterApp();document.querySelectorAll('[data-live-gift]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!socket || !socket.connected) {
      alert('Nu ești conectat la server.');
      return;
    }

    if (!viewerRoom) {
      alert('Intră într-un LIVE pentru a trimite cadouri.');
      return;
    }

    socket.emit('live:gift', {
      roomId: viewerRoom,
      gift: btn.dataset.liveGift
    });
  });
});
