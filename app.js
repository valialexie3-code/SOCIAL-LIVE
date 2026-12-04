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
