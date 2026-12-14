/* ==========================================================================
   长征 · 二万五千里 —— 交互脚本

   兼容性策略：
   1. 用 ES5 语法书写，避免旧内核（QQ 浏览器 X5、部分安卓自带浏览器）解析失败；
   2. 不依赖 NodeList.forEach，统一用 each() 遍历；
   3. IntersectionObserver 缺失时改用 scroll / resize 检测，动画照常触发；
   4. 没有 requestAnimationFrame 时用 setTimeout 兜底，数字滚动仍可运行；
   5. 整个过程包在 try / catch 中，任何异常都退回 <html class="no-js">，
      CSS 会据此把内容全部显示出来，保证不会白屏。
   ========================================================================== */

(function () {
  'use strict';

  var root = document.documentElement;

  /* 能执行到这里说明脚本已运行，撤掉"无脚本"标记 */
  if (root.classList) {
    root.classList.remove('no-js');
  } else {
    root.className = root.className.replace(/\bno-js\b/, '');
  }

  try {
    init();
  } catch (err) {
    /* 出错则恢复静态可读状态，绝不留下白屏 */
    if (root.classList) {
      root.classList.add('no-js');
    } else {
      root.className += ' no-js';
    }
    if (window.console && window.console.error) {
      window.console.error('[changzheng] 初始化失败，已回退为静态显示：', err);
    }
  }

  /* ======================================================================
     主流程
     ====================================================================== */
  function init() {
    var reduceMotion = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
    var supportsIO = typeof window.IntersectionObserver === 'function';

    /* 遍历工具：兼容不支持 NodeList.forEach 的内核 */
    function each(list, fn) {
      for (var i = 0; i < list.length; i++) {
        fn(list[i], i);
      }
    }

    /* 动画帧：旧浏览器没有 requestAnimationFrame 时用 setTimeout 兜底 */
    function requestFrame(cb) {
      if (window.requestAnimationFrame) {
        window.requestAnimationFrame(cb);
      } else {
        window.setTimeout(function () { cb(Date.now()); }, 16);
      }
    }

    function scrollTop() {
      return window.pageYOffset ||
        document.documentElement.scrollTop ||
        document.body.scrollTop || 0;
    }

    /* 滚动触发一次：
       优先 IntersectionObserver；不支持时退化为 scroll / resize 检测，
       让旧内核同样能看到入场、数字与地图动画。 */
    function watchOnce(elements, ratio, callback) {
      var list = [];
      each(elements, function (el) { list.push(el); });
      if (!list.length) { return; }

      if (supportsIO) {
        var observer = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              callback(entry.target);
              observer.unobserve(entry.target);
            }
          });
        }, { threshold: ratio });

        each(list, function (el) { observer.observe(el); });
        return;
      }

      var ticking = false;

      function check() {
        ticking = false;
        var vh = window.innerHeight || document.documentElement.clientHeight;
        var remaining = [];

        for (var i = 0; i < list.length; i++) {
          var el = list[i];
          var r = el.getBoundingClientRect();
          var shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
          var base = Math.min(r.height || 1, vh) || 1;

          if (shown > 0 && shown / base >= ratio) {
            callback(el);
          } else {
            remaining.push(el);
          }
        }

        list = remaining;
        if (!list.length) {
          window.removeEventListener('scroll', schedule, false);
          window.removeEventListener('resize', schedule, false);
        }
      }

      function schedule() {
        if (!ticking) {
          ticking = true;
          requestFrame(check);
        }
      }

      window.addEventListener('scroll', schedule, false);
      window.addEventListener('resize', schedule, false);
      check();
    }

    /* ------------------------------------------------------------------
       1. 顶部阅读进度 + 首屏视差
       ------------------------------------------------------------------ */
    var progressBar = document.getElementById('progressBar');
    var heroInner = document.querySelector('.hero__inner');
    var scrollTicking = false;

    function onScrollFrame() {
      var docEl = document.documentElement;
      var scrollable = docEl.scrollHeight - window.innerHeight;
      var ratio = scrollable > 0 ? scrollTop() / scrollable : 0;

      if (progressBar) {
        progressBar.style.width =
          (Math.min(Math.max(ratio, 0), 1) * 100).toFixed(2) + '%';
      }

      if (heroInner && !reduceMotion) {
        var y = Math.min(scrollTop(), window.innerHeight);
        heroInner.style.transform = 'translateY(' + (y * 0.16).toFixed(1) + 'px)';
        heroInner.style.opacity = Math.max(1 - y / (window.innerHeight * 0.85), 0).toFixed(3);
      }

      scrollTicking = false;
    }

    function onScroll() {
      if (!scrollTicking) {
        scrollTicking = true;
        requestFrame(onScrollFrame);
      }
    }

    window.addEventListener('scroll', onScroll, false);
    window.addEventListener('resize', onScroll, false);
    onScrollFrame();

    /* ------------------------------------------------------------------
       2. 滚动入场
       ------------------------------------------------------------------ */
    var revealEls = document.querySelectorAll('.reveal');

    if (reduceMotion) {
      each(revealEls, function (el) { el.classList.add('is-in'); });
    } else {
      watchOnce(revealEls, 0.15, function (el) {
        el.classList.add('is-in');
      });
    }

    /* ------------------------------------------------------------------
       3. 数字滚动
       ------------------------------------------------------------------ */
    var counters = document.querySelectorAll('.count');

    function formatCount(value, format) {
      if (format === 'thousand') {
        try {
          return value.toLocaleString('en-US');
        } catch (e) {
          return String(value);
        }
      }
      return String(value);
    }

    function runCounter(el) {
      var target = parseFloat(el.getAttribute('data-to') || '0');
      var format = el.getAttribute('data-format') || '';
      var duration = 1600;
      var startTime = null;

      if (reduceMotion) {
        el.textContent = formatCount(target, format);
        return;
      }

      function step(now) {
        if (startTime === null) { startTime = now; }
        var p = Math.min((now - startTime) / duration, 1);
        var eased = 1 - Math.pow(1 - p, 3); /* easeOutCubic */
        el.textContent = formatCount(Math.round(target * eased), format);

        if (p < 1) {
          requestFrame(step);
        } else {
          el.textContent = formatCount(target, format);
        }
      }

      requestFrame(step);
    }

    if (reduceMotion) {
      each(counters, function (el) {
        el.textContent = formatCount(
          parseFloat(el.getAttribute('data-to') || '0'),
          el.getAttribute('data-format') || ''
        );
      });
    } else {
      watchOnce(counters, 0.5, runCounter);
    }

    /* ------------------------------------------------------------------
       4. 路线地图绘制
       ------------------------------------------------------------------ */
    var mapSvg = document.getElementById('mapSvg');
    var route = document.getElementById('route');
    var loop = document.getElementById('loop');
    var routeNodes = document.querySelectorAll('#mapSvg .route-node');

    function drawMap() {
      if (route) { route.style.strokeDashoffset = '0'; }

      window.setTimeout(function () {
        if (loop) { loop.style.strokeDashoffset = '0'; }
      }, reduceMotion ? 0 : 2500);

      each(routeNodes, function (node, index) {
        window.setTimeout(function () {
          node.classList.add('is-on');
        }, reduceMotion ? 0 : 300 + index * 270);
      });
    }

    if (!mapSvg) {
      /* 没有地图元素时无需处理 */
    } else if (reduceMotion) {
      drawMap();
    } else {
      watchOnce([mapSvg], 0.35, drawMap);
    }

    /* ------------------------------------------------------------------
       5. 点亮长征路
       ------------------------------------------------------------------ */
    var lightBtn = document.getElementById('lightBtn');
    var trailBox = document.getElementById('trailBox');
    var trailResult = document.getElementById('trailResult');

    var RESULT_TEXT = '12,500 公里。你点了一下，他们走了一年。';

    if (lightBtn && trailBox) {
      lightBtn.addEventListener('click', function () {
        var isLit = trailBox.classList.toggle('is-lit');

        if (isLit) {
          trailResult.classList.remove('is-show');
          trailResult.textContent = '';
          lightBtn.textContent = '重新走过';

          window.setTimeout(function () {
            trailResult.textContent = RESULT_TEXT;
            trailResult.classList.add('is-show');
          }, reduceMotion ? 0 : 2900);
        } else {
          trailResult.classList.remove('is-show');
          trailResult.textContent = '';
          lightBtn.textContent = '点亮这段路';
        }
      });
    }

    /* ------------------------------------------------------------------
       6. 首屏「开始这段路」
       ------------------------------------------------------------------ */
    var startBtn = document.getElementById('startBtn');
    var act01 = document.getElementById('act-01');

    if (startBtn && act01) {
      startBtn.addEventListener('click', function () {
        try {
          act01.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'start'
          });
        } catch (e) {
          /* 旧内核不认识 options 对象，退化为直接定位 */
          act01.scrollIntoView(true);
        }
      });
    }
  }
})();
