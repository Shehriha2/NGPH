/* Message notifications (like phone chat apps): asks permission once, then shows a notification
   and an unread count on the tab/app icon whenever a new chat message arrives. */
(function(){
  const N = { supported: 'Notification' in window };
  let _swReg = null;

  N.init = async function(){
    if (!N.supported) return;
    try { if ('serviceWorker' in navigator) _swReg = await navigator.serviceWorker.register('sw.js'); } catch(e){ console.warn('SW', e); }
    N.renderBanner();
  };

  N.renderBanner = function(){
    const old = document.getElementById('bcotNotifyBar'); if (old) old.remove();
    if (!N.supported || Notification.permission !== 'default') return;
    const bar = document.createElement('div');
    bar.id = 'bcotNotifyBar';
    bar.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9500;background:#1a4f8b;color:#fff;padding:10px 14px;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.3);display:flex;align-items:center;gap:10px;font:600 13px Arial,sans-serif;max-width:92vw;';
    bar.innerHTML = '<span>🔔 Get notified when you receive a message?</span>' +
      '<button id="bcotNotifyYes" style="background:#16a34a;color:#fff;border:none;border-radius:8px;padding:6px 12px;font-weight:700;cursor:pointer;">Allow</button>' +
      '<button id="bcotNotifyNo" style="background:transparent;color:#cbd5e1;border:none;cursor:pointer;font-size:16px;">✕</button>';
    document.body.appendChild(bar);
    document.getElementById('bcotNotifyYes').onclick = async () => {
      try { await Notification.requestPermission(); } catch(e){}
      N.renderBanner();
      if (Notification.permission === 'granted') N.show('Notifications are on', 'You will be alerted when a new message arrives.', 'bcot-ok');
    };
    document.getElementById('bcotNotifyNo').onclick = () => bar.remove();
  };

  N.show = async function(title, body, tag, url){
    if (!N.supported || Notification.permission !== 'granted') return;
    const opts = { body, tag: tag || undefined, icon: 'icon.svg', badge: 'icon.svg', data: { url: url || location.href }, renotify: !!tag };
    try {
      const reg = _swReg || (('serviceWorker' in navigator) ? await navigator.serviceWorker.getRegistration() : null);
      if (reg && reg.showNotification) { await reg.showNotification(title, opts); return; }
    } catch(e){}
    try { new Notification(title, opts); } catch(e){}
  };

  const _title = document.title;
  N.setCount = function(n){
    document.title = n > 0 ? `(${n}) ${_title}` : _title;
    try { if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n); else if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch(e){}
  };

  window.BCOT_NOTIFY = N;
})();
