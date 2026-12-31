import {createAuthClient} from '@neon/auth';
const $=id=>document.getElementById(id);
const state=window.NexoCloud;
let pushKey=null,registration=null;
let auth=null,leaseId=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''),leaseUntil=0,loginDeadline=0,revision=0,owned=false,working=false,arming=false,dirty=null,inFlight=null,fault=false,viewer=false,remoteRevision=-1,authenticated=false,lastNotice='';
const msg=s=>{if(lastNotice!==s){$('cloudStatus').textContent=s;lastNotice=s}};
const tick=()=>Date.now();
function emit(){window.dispatchEvent(new Event('nexo-cloud-change'))}
function allowed(){return state.mode==='local'||(state.mode==='cloud'&&owned&&!arming&&!fault&&tick()<leaseUntil&&tick()<loginDeadline)}
state.canMutate=allowed;
function ui(){
 $('pushControls').hidden=!(authenticated&&pushKey&&registration&&'PushManager' in window);
 $('cloudLoginForm').hidden=state.mode!=='cloud'||authenticated;
 $('cloudLogout').hidden=!authenticated;
 $('cloudAcquire').hidden=!authenticated||owned||fault;
 $('cloudAcquire').disabled=working;
 $('cloudRelease').hidden=!owned;
 $('cloudRetry').hidden=!fault;
 $('cloudMode').textContent=state.mode==='local'?'Mô phỏng tại thiết bị':owned&&allowed()?'Thiết bị điều khiển':authenticated?'Chỉ xem':'Đăng nhập';
 document.body.dataset.cloudPrivate=state.mode==='local'||authenticated?'visible':'locked';
 emit();
}
async function api(action,body,authorized=true){
 const headers={'Accept':'application/json'};
 if(authorized){const {data,error}=await auth.token();if(error||!data?.token)throw Error('UNAUTHORIZED');headers.Authorization='Bearer '+data.token}
 if(body)headers['Content-Type']='application/json';
 const r=await fetch('/api/paper'+(action?'?action='+action:''),{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(12000)});
 let j;try{j=await r.json()}catch{throw Error('CLOUD_UNAVAILABLE')}
 if(!r.ok||!j.ok)throw Error(j.error||'CLOUD_UNAVAILABLE');
 return j;
}
function setLease(j){owned=true;leaseUntil=tick()+Math.max(0,j.leaseRemainingMs-5000);loginDeadline=j.loginDeadline;revision=j.revision}
function lose(reason){
 const was=owned;owned=false;fault=true;leaseUntil=0;
 window.NexoPaper?.pauseCloud(reason);
 msg(reason+(dirty?' · Có dữ liệu chưa đồng bộ; xuất CSV trước khi kết nối lại.':''));
 if(was||authenticated)window.NexoNotify?.push(reason,'bad');
 ui();
}
function errorMsg(e){return e.message==='REAUTH_REQUIRED'?'Quá 48 giờ kể từ đăng nhập; cần đăng nhập lại.':e.message==='LEASE_OR_REVISION_CONFLICT'?'Phiên đã thay đổi hoặc đang do thiết bị khác điều khiển.':e.message==='UNAUTHORIZED'?'Phiên đăng nhập không còn hợp lệ.':e.message==='OWNER_NOT_VERIFIED'?'Tài khoản chủ chưa xác minh email.':'Cloud không khả dụng; đã dừng thao tác để tránh ghi đè.'}
async function drain(){
 if(inFlight)return inFlight;
 inFlight=(async()=>{
  while(dirty&&allowed()&&state.mode==='cloud'){
   const snapshot=dirty;dirty=null;
   try{const j=await api('',{action:'save',leaseId,revision,snapshot});setLease(j);remoteRevision=j.revision;msg('Đã đồng bộ · phiên điều khiển duy nhất.')}
   catch(e){dirty=dirty||snapshot;lose(errorMsg(e));return}
  }
 })().finally(()=>{inFlight=null});
 return inFlight;
}
state.save=snapshot=>{if(state.mode==='cloud'&&allowed()){dirty=snapshot;void drain()}};
async function refresh(){
 if(!authenticated||working||fault)return;
 if(owned){
   if(!allowed()){lose('Phiên điều khiển đã hết hạn.');return}
   if(inFlight||dirty){await drain();return}
   try{const j=await api('',{action:'renew',leaseId});if(j.revision!==revision)throw Error('LEASE_OR_REVISION_CONFLICT');setLease(j);ui()}catch(e){lose(errorMsg(e))}
 }else if(viewer){
   try{const j=await api('state');loginDeadline=j.loginDeadline;if(j.revision!==remoteRevision&&j.snapshot){window.NexoPaper?.loadSnapshot(j.snapshot);remoteRevision=j.revision}
    msg(j.leaseActive?'Thiết bị khác đang điều khiển · chỉ xem.':'Đã kết nối · nhận quyền điều khiển để bắt đầu.');ui()
   }catch(e){lose(errorMsg(e))}
 }
}
async function session(){
 const {data,error}=await auth.getSession();
 if(error||!data?.user){authenticated=false;viewer=false;msg('Đăng nhập tài khoản chủ để đồng bộ.');ui();return}
 authenticated=true;
 try{const j=await api('state');viewer=true;loginDeadline=j.loginDeadline;remoteRevision=j.revision;
 if(j.snapshot)window.NexoPaper?.loadSnapshot(j.snapshot);else window.NexoPaper?.clearPrivate();
 msg(j.leaseActive?'Thiết bị khác đang điều khiển · chỉ xem.':'Đã đăng nhập · nhận quyền điều khiển để mở lệnh.');ui()}
 catch(e){if(e.message==='REAUTH_REQUIRED'||e.message==='UNAUTHORIZED'||e.message==='OWNER_NOT_VERIFIED'){await auth.signOut().catch(()=>{});authenticated=false;viewer=false;window.NexoPaper?.clearPrivate();msg(errorMsg(e));ui()}else lose(errorMsg(e))}
}
async function acquire(){
 if(working||fault||!authenticated)return;working=true;arming=true;ui();
 try{
  const local=window.NexoPaper?.localSnapshot();
  const j=await api('',{action:'acquire',leaseId});setLease(j);
  if(j.snapshot){window.NexoPaper?.loadSnapshot(j.snapshot);remoteRevision=j.revision}
  else {
   if(!confirm('Chưa có nhật ký đám mây. Nhập nhật ký mô phỏng của thiết bị này lên tài khoản? Nếu hủy, không thay đổi dữ liệu.')){await api('',{action:'release',leaseId});owned=false;leaseUntil=0;msg('Chưa nhập dữ liệu.');return}
   if(!local)throw Error('NO_LOCAL_SNAPSHOT');
   window.NexoPaper?.loadSnapshot(local);
   const result=await api('',{action:'save',leaseId,revision,snapshot:local});setLease(result);remoteRevision=revision;
  }
  msg('Đã nhận quyền điều khiển · BOT chưa tự khởi động.');
 }catch(e){lose(errorMsg(e))}finally{arming=false;working=false;ui()}
}
async function release(){
 if(!owned)return;working=true;
 window.NexoPaper?.pauseCloud('Đã dừng BOT trước khi rời quyền điều khiển.');
 try{await drain();if(dirty)throw Error('CLOUD_UNAVAILABLE');await api('',{action:'release',leaseId});owned=false;leaseUntil=0;msg('Đã rời quyền điều khiển · chỉ xem.')}
 catch(e){lose(errorMsg(e))}finally{working=false;ui()}
}
$('cloudLoginForm').addEventListener('submit',async e=>{
 e.preventDefault();if(working||!auth)return;working=true;$('cloudLogin').disabled=true;
 try{const {error}=await auth.signIn.email({email:$('cloudEmail').value.trim(),password:$('cloudPassword').value});$('cloudPassword').value='';if(error)throw Error('LOGIN');fault=false;await session()}
 catch{msg('Không đăng nhập được. Kiểm tra email, mật khẩu hoặc xác minh email.')}
 finally{working=false;$('cloudLogin').disabled=false;ui()}
});
$('cloudAcquire').onclick=acquire;$('cloudRelease').onclick=release;
$('cloudLogout').onclick=async()=>{
 if(owned)await release();
 if(dirty&&!confirm('Còn dữ liệu chưa đồng bộ. Đăng xuất sẽ bỏ bản trong bộ nhớ; hãy xuất CSV trước. Tiếp tục?'))return;
 try{await auth.signOut()}catch{msg('Không xác nhận được đăng xuất trên máy chủ.');return}
 dirty=null;owned=false;authenticated=false;viewer=false;fault=false;window.NexoPaper?.clearPrivate();msg('Đã đăng xuất.');ui()
};
$('cloudRetry').onclick=async()=>{
 if(dirty&&!confirm('Bản chưa đồng bộ sẽ không được tự ghi đè lên phiên máy chủ. Đã xuất CSV và muốn tải lại phiên cloud?'))return;
 dirty=null;fault=false;owned=false;leaseUntil=0;
 await session();ui()
};
const setPush=s=>$('pushStatus').textContent=s;
function fromBase64Url(s){const raw=atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4));return Uint8Array.from(raw,x=>x.charCodeAt(0))}
$('pushEnable').onclick=async()=>{
 try{if(!registration||!pushKey||!authenticated)throw Error();const permission=await Notification.requestPermission();if(permission!=='granted'){setPush('Chưa cấp quyền thông báo. Trên iPhone hãy mở web app từ màn hình chính.');return}let sub=await registration.pushManager.getSubscription();if(!sub)sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromBase64Url(pushKey)});await api('',{action:'subscribe',subscription:sub.toJSON()});setPush('Đã đăng ký thông báo cho thiết bị.')}
 catch{setPush('Không bật được thông báo. Kiểm tra cấu hình, đăng nhập và quyền hệ điều hành.')}
};
$('pushDisable').onclick=async()=>{try{const sub=await registration?.pushManager.getSubscription();if(sub){await api('',{action:'unsubscribe',endpoint:sub.endpoint});await sub.unsubscribe()}setPush('Đã tắt thông báo cho thiết bị.')}catch{setPush('Chưa xác nhận được thao tác tắt.')}};
$('cloudMode').onclick=()=>document.querySelector('#appSidebar [data-tab="realAccount"]')?.click();
(async()=>{
 try{
  const j=await api('config',null,false);state.mode=j.mode;pushKey=j.pushPublicKey;
  if('serviceWorker' in navigator){try{registration=await navigator.serviceWorker.register('/sw.js')}catch{}}

  if(j.mode==='local'){window.NexoPaper?.loadSnapshot(window.NexoPaper.localSnapshot());msg('Chế độ mô phỏng cục bộ · chưa bật đăng nhập hoặc đồng bộ.');ui();return}
  if(!j.ready||j.mode!=='cloud'){msg('Chưa cấu hình đủ Cloud · thao tác mô phỏng bị khóa.');ui();return}
  window.NexoPaper?.clearPrivate();auth=createAuthClient(j.authUrl);await session();
  setInterval(()=>{if(owned&&!allowed()){lose('Phiên điều khiển hết hạn · cần kết nối lại.')}},1000);
  setInterval(refresh,8000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
 }catch{state.mode='blocked';window.NexoPaper?.clearPrivate();msg('Không kiểm tra được Cloud · khóa thao tác, không ghi đè dữ liệu cục bộ.');ui()}
})();
