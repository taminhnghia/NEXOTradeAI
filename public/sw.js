'use strict';
// No app or account responses cached: keep authentication and paper journal private.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
 let data={};try{data=e.data?.json()||{}}catch{}
 const title='NEXO Trade AI';const messages={'open LONG':'Mở LONG mô phỏng','open SHORT':'Mở SHORT mô phỏng','take LONG':'TP/chốt LONG mô phỏng','take SHORT':'TP/chốt SHORT mô phỏng','risk LONG':'SL/cảnh báo rủi ro LONG mô phỏng','risk SHORT':'SL/cảnh báo rủi ro SHORT mô phỏng','close LONG':'Đóng LONG mô phỏng','close SHORT':'Đóng SHORT mô phỏng','remind36':'Đã 36 giờ từ lần đăng nhập. TIM vui lòng xác thực lại.','warn47':'Còn 1 giờ trước khi BOT khóa mở lệnh mới.','lock48':'Đã 48 giờ. BOT khóa mở lệnh mới; cần xác thực và bật lại.','target':'Đã đạt mục tiêu phiên mô phỏng.','daily':'Báo cáo ngày mô phỏng đã sẵn sàng. Mở ứng dụng để xem.'};const body=messages[data.kind]||'Nhật ký mô phỏng có cập nhật mới. Mở ứng dụng để xem.';
 e.waitUntil(self.registration.showNotification(title,{body,icon:'/icon-192.png'}))
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{const c=clients.find(x=>new URL(x.url).origin===self.location.origin);if(c)return c.focus();return self.clients.openWindow('/')}))});
