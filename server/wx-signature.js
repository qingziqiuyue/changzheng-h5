/* ==========================================================================
   微信公众号 JS-SDK 签名服务（最小可用示例，零依赖）
   运行环境：Node.js 18+
   作用：用服务端的 AppSecret 换取 access_token / jsapi_ticket，
         为当前页面 URL 生成 wx.config 所需的签名。
   为什么必须放服务端：
     AppSecret 一旦写进前端代码，任何人都能拿到并冒用你的公众号。

   启动（PowerShell）：
     $env:WX_APPID="wx你的appid"
     $env:WX_APPSECRET="你的appsecret"
     $env:PORT="3001"
     node server/wx-signature.js

   接口：
     GET /api/wx-signature?url=<当前页面地址，不含 #>
       -> { appId, timestamp, nonceStr, signature, url }
     GET /health -> { ok: true }

   部署提示：
   - 公众号后台「设置与开发 → 基本配置 → IP 白名单」需加入本服务出口 IP；
   - 建议通过 Nginx / 云函数网关以 HTTPS 暴露，前端 wechat-config.js 填该地址；
   - 生产环境请配置 ALLOW_ORIGIN 为你的 H5 域名，不要长期使用 *。
   ========================================================================== */

'use strict';

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { URL } = require('url');

const APPID = process.env.WX_APPID || '';
const APPSECRET = process.env.WX_APPSECRET || '';
const PORT = Number(process.env.PORT || 3001);
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*';

/* 缓存 access_token / jsapi_ticket，避免每次请求都调用微信接口 */
const tokenCache = { value: '', expiresAt: 0 };
const ticketCache = { value: '', expiresAt: 0 };

/* --------------------------------------------------------------------------
   1. 微信签名算法
   -------------------------------------------------------------------------- */
function buildSignature(jsapiTicket, nonceStr, timestamp, url) {
  const raw =
    'jsapi_ticket=' + jsapiTicket +
    '&noncestr=' + nonceStr +
    '&timestamp=' + timestamp +
    '&url=' + url;
  return crypto.createHash('sha1').update(raw, 'utf8').digest('hex');
}

function randomNonce() {
  return crypto.randomBytes(8).toString('hex');
}

/* --------------------------------------------------------------------------
   2. 调用微信接口
   -------------------------------------------------------------------------- */
function getJson(url, cb) {
  let done = false;
  function finish(err, data) {
    if (done) { return; }
    done = true;
    cb(err, data);
  }

  const req = https.get(url, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => {
      if (res.statusCode !== 200) {
        finish(new Error('微信接口 HTTP ' + res.statusCode));
        return;
      }
      try {
        finish(null, JSON.parse(body));
      } catch (e) {
        finish(new Error('微信接口返回了非 JSON 内容'));
      }
    });
  });

  req.setTimeout(8000, () => req.destroy(new Error('微信接口超时')));
  req.on('error', (err) => finish(err));
}

function getAccessToken(cb) {
  if (tokenCache.value && Date.now() < tokenCache.expiresAt) {
    cb(null, tokenCache.value);
    return;
  }

  const url =
    'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential' +
    '&appid=' + encodeURIComponent(APPID) +
    '&secret=' + encodeURIComponent(APPSECRET);

  getJson(url, (err, data) => {
    if (err) { cb(err); return; }
    if (data.errcode) {
      cb(new Error('获取 access_token 失败：' + data.errcode + ' ' + (data.errmsg || '')));
      return;
    }
    tokenCache.value = data.access_token;
    tokenCache.expiresAt = Date.now() + (Number(data.expires_in || 7200) - 300) * 1000;
    cb(null, data.access_token);
  });
}

function getJsapiTicket(cb) {
  if (ticketCache.value && Date.now() < ticketCache.expiresAt) {
    cb(null, ticketCache.value);
    return;
  }

  getAccessToken((err, token) => {
    if (err) { cb(err); return; }

    const url =
      'https://api.weixin.qq.com/cgi-bin/ticket/getticket?access_token=' +
      encodeURIComponent(token) + '&type=jsapi';

    getJson(url, (err2, data) => {
      if (err2) { cb(err2); return; }
      if (data.errcode) {
        cb(new Error('获取 jsapi_ticket 失败：' + data.errcode + ' ' + (data.errmsg || '')));
        return;
      }
      ticketCache.value = data.ticket;
      ticketCache.expiresAt = Date.now() + (Number(data.expires_in || 7200) - 300) * 1000;
      cb(null, data.ticket);
    });
  });
}

/* --------------------------------------------------------------------------
   3. HTTP 服务
   -------------------------------------------------------------------------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': ALLOW_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': ALLOW_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  let pathname = '';
  let pageUrl = '';
  try {
    const u = new URL(req.url, 'http://localhost');
    pathname = u.pathname;
    pageUrl = (u.searchParams.get('url') || '').split('#')[0];
  } catch (e) {
    sendJson(res, 400, { error: 'bad request' });
    return;
  }

  if (pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      configured: Boolean(APPID && APPSECRET)
    });
    return;
  }

  if (pathname !== '/api/wx-signature') {
    sendJson(res, 404, { error: 'not found' });
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'method not allowed' });
    return;
  }

  if (!APPID || !APPSECRET) {
    sendJson(res, 500, { error: '缺少 WX_APPID / WX_APPSECRET 环境变量' });
    return;
  }

  if (!pageUrl || !/^https?:\/\//i.test(pageUrl)) {
    sendJson(res, 400, { error: 'url 参数缺失或非法' });
    return;
  }

  getJsapiTicket((err, ticket) => {
    if (err) {
      sendJson(res, 500, { error: err.message });
      return;
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const nonceStr = randomNonce();
    const signature = buildSignature(ticket, nonceStr, timestamp, pageUrl);

    sendJson(res, 200, {
      appId: APPID,
      timestamp,
      nonceStr,
      signature,
      url: pageUrl
    });
  });
});

/* --------------------------------------------------------------------------
   4. 启动
   -------------------------------------------------------------------------- */
if (require.main === module) {
  server.listen(PORT, () => {
    console.log('[wx-signature] listening on http://127.0.0.1:' + PORT);
    if (!APPID || !APPSECRET) {
      console.warn('[wx-signature] 未配置 WX_APPID / WX_APPSECRET，签名接口会返回 500');
    }
    if (ALLOW_ORIGIN === '*') {
      console.warn('[wx-signature] ALLOW_ORIGIN 当前为 *，上线前建议改为 H5 域名');
    }
  });
}

module.exports = { buildSignature, server };
