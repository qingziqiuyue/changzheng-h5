/* ==========================================================================
   微信公众号接入（可选增强）
   功能：
   1. 微信内首次进入时显示"右上角分享"引导（不依赖后台，零配置也能用）；
   2. 配置了 AppID 与签名接口后，加载微信 JS-SDK，自定义分享卡片。
   约束：
   - 全部为 ES5 语法，外层 try / catch，任何失败都不影响页面本身；
   - 未配置时不会请求任何外部脚本，不拖慢页面。
   ========================================================================== */

(function () {
  'use strict';

  var isWeChat = /MicroMessenger/i.test(navigator.userAgent);
  var cfg = window.WX_H5_CONFIG || {};

  /* 非微信环境直接结束 */
  if (!isWeChat) { return; }

  if (document.documentElement.classList) {
    document.documentElement.classList.add('is-wechat');
  }

  try {
    /* ---------- 1. 右上角分享引导 ---------- */
    if (cfg.shareGuide !== false) {
      window.setTimeout(function () {
        try { showShareGuide(); } catch (e) { /* 忽略 */ }
      }, 500);
    }

    /* ---------- 2. JS-SDK 自定义分享 ---------- */
    if (cfg.enabled && cfg.appId && cfg.signatureUrl) {
      setupJsSdk();
    }
  } catch (e) {
    /* 静默失败，不影响主页面 */
  }

  /* ====================================================================== */

  function showShareGuide() {
    /* 同一天内只提醒一次，避免每次从公众号进入都弹遮罩 */
    var LOCAL_KEY = 'cz_wx_share_guide_shown_at';
    var SESSION_KEY = 'cz_wx_share_guide_shown';

    try {
      if (window.localStorage) {
        var last = Number(localStorage.getItem(LOCAL_KEY) || 0);
        if (last && Date.now() - last < 24 * 60 * 60 * 1000) { return; }
        localStorage.setItem(LOCAL_KEY, String(Date.now()));
      } else if (window.sessionStorage) {
        if (sessionStorage.getItem(SESSION_KEY)) { return; }
        sessionStorage.setItem(SESSION_KEY, '1');
      }
    } catch (e) { /* 隐私模式等场景忽略，照常显示 */ }

    var el = document.createElement('div');
    el.className = 'wx-guide';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '分享引导');
    el.innerHTML =
      '<svg class="wx-guide__arrow" viewBox="0 0 96 96" aria-hidden="true">' +
        '<path d="M14 82C30 62 46 42 76 20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>' +
        '<path d="M56 18L78 18L78 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>' +
      '<p class="wx-guide__title">点击右上角 <b>···</b></p>' +
      '<p class="wx-guide__desc">发送给朋友，或分享到朋友圈</p>' +
      '<button class="wx-guide__close" type="button">知道了</button>';

    var closed = false;
    function close() {
      if (closed) { return; }
      closed = true;
      el.className += ' is-hide';
      window.setTimeout(function () {
        if (el.parentNode) { el.parentNode.removeChild(el); }
      }, 320);
      window.clearTimeout(timer);
    }

    var timer = window.setTimeout(close, 9000);

    el.addEventListener('click', close);
    document.body.appendChild(el);
  }

  /* ====================================================================== */

  function setupJsSdk() {
    var canonical = location.href.split('#')[0];

    requestSignature(canonical, function (err, data) {
      if (err || !data || !data.signature) { return; }
      loadSdk(function () {
        if (!window.wx) { return; }
        applyConfig(data, canonical);
      });
    });
  }

  function requestSignature(url, cb) {
    var joiner = cfg.signatureUrl.indexOf('?') >= 0 ? '&' : '?';
    var endpoint = cfg.signatureUrl + joiner + 'url=' + encodeURIComponent(url);

    var xhr = new XMLHttpRequest();
    xhr.open('GET', endpoint, true);
    xhr.timeout = 8000;

    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) { return; }
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          cb(null, JSON.parse(xhr.responseText));
        } catch (e) {
          cb(e);
        }
      } else {
        cb(new Error('HTTP ' + xhr.status));
      }
    };
    xhr.ontimeout = function () { cb(new Error('timeout')); };
    xhr.onerror = function () { cb(new Error('network')); };
    xhr.send();
  }

  function loadSdk(cb) {
    if (window.wx) { cb(); return; }

    var s = document.createElement('script');
    s.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js';
    s.onload = cb;
    s.onerror = function () { /* 加载失败则放弃 */ };
    document.head.appendChild(s);
  }

  function applyConfig(data, canonical) {
    window.wx.config({
      debug: false,
      appId: data.appId || cfg.appId,
      timestamp: data.timestamp,
      nonceStr: data.nonceStr,
      signature: data.signature,
      jsApiList: [
        'updateAppMessageShareData',
        'updateTimelineShareData',
        'onMenuShareAppMessage',
        'onMenuShareTimeline'
      ]
    });

    window.wx.ready(function () {
      var share = cfg.share || {};
      var link = share.link || canonical;
      var imgUrl = share.imgUrl || '';

      var friendData = {
        title: share.title || document.title,
        desc: share.desc || '',
        link: link,
        imgUrl: imgUrl
      };

      if (window.wx.updateAppMessageShareData) {
        window.wx.updateAppMessageShareData(friendData);
        window.wx.updateTimelineShareData({
          title: friendData.title,
          link: friendData.link,
          imgUrl: friendData.imgUrl
        });
      } else {
        /* 旧版 JS-SDK 接口 */
        window.wx.onMenuShareAppMessage(friendData);
        window.wx.onMenuShareTimeline({
          title: friendData.title,
          link: friendData.link,
          imgUrl: friendData.imgUrl
        });
      }
    });

    window.wx.error(function (res) {
      /* 签名失败等只记录，不影响页面 */
      if (window.console && window.console.warn) {
        window.console.warn('[wechat] JS-SDK 配置失败：', res);
      }
    });
  }
})();
