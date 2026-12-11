(function () {
  'use strict';

  var canvas = document.getElementById('sky');
  var ctx = canvas.getContext('2d');

  var BUCKETS = 16;
  var BG = BUCKETS;
  var BG_COUNT = 1200;
  var BG_RADIUS = 45;
  var BG_RGB = [207, 214, 255];
  var DEFAULT_YAW = 0;
  var DEFAULT_PITCH = 0.55;
  var DEFAULT_DIST = 13;
  var PITCH_MIN = -1.35;
  var PITCH_MAX = 1.35;
  var DIST_MIN = 3.5;
  var DIST_MAX = 40;
  var FOV = 60 * Math.PI / 180;
  var SIZE_K = 0.024;

  var isTouch = window.matchMedia('(pointer:coarse)').matches;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var params = {
    count: isTouch ? 6000 : 12000,
    arms: 4,
    spin: 1.2,
    randomness: 0.35,
    randomnessPower: 3,
    radius: 6,
    inside: '#ffb46b',
    outside: '#5a6bff'
  };

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(c) {
    return '#' + c.map(function (v) {
      var h = Math.round(clamp(v, 0, 255)).toString(16);
      return h.length < 2 ? '0' + h : h;
    }).join('');
  }
  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function rgba(c, a) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + a + ')';
  }
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    var a = s * Math.min(l, 1 - l);
    function f(n) {
      var k = (n + h / 30) % 12;
      var v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(v * 255);
    }
    return rgbToHex([f(0), f(8), f(4)]);
  }
  function fmtCount(n) { return Math.round(n).toLocaleString('id-ID'); }

  function makeSprite(rgb, baseAlpha) {
    var c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, rgba(rgb, baseAlpha));
    grad.addColorStop(0.25, rgba(rgb, baseAlpha * 0.55));
    grad.addColorStop(1, rgba(rgb, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return c;
  }

  // particle data
  var N = 0;
  var X = null, Y = null, Z = null, S = null, B = null, order = null;
  var sprites = [];
  var coreRgb = [255, 200, 150];

  // canvas metrics
  var dpr = 1, W = 1, H = 1, focal = 1;
  var centerX = 1, centerY = 1;
  var simTime = 0;
  var PH = null; // twinkle phase per background star

  // camera state
  var yaw = DEFAULT_YAW, pitch = DEFAULT_PITCH, dist = DEFAULT_DIST, targetDist = DEFAULT_DIST;
  var vYaw = 0, vPitch = 0;
  var galaxyAngle = 0;
  var resetting = false;
  var lastInteraction = performance.now();
  var pointers = new Map();
  var lastTs = null, running = false;
  var regenTimer = 0;

  // per-frame projection scratch
  var cg = 1, sg = 0, cyw = 1, syw = 0, cpw = 1, spw = 0;
  var P = { x: 0, y: 0, zc: 1 };

  function project(x, y, z, rot) {
    if (rot) {
      var nx = x * cg - z * sg;
      z = x * sg + z * cg;
      x = nx;
    }
    var x1 = x * cyw - z * syw;
    var z1 = x * syw + z * cyw;
    P.x = x1;
    P.y = y * cpw - z1 * spw;
    P.zc = y * spw + z1 * cpw + dist;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    W = canvas.width;
    H = canvas.height;
    focal = (H / 2) / Math.tan(FOV / 2);
    if (window.innerWidth >= 900) {
      centerX = W * 0.63;
      centerY = H * 0.5;
    } else {
      centerX = W * 0.5;
      centerY = H * 0.6;
    }
  }

  function buildColors() {
    var a = hexToRgb(params.inside);
    var b = hexToRgb(params.outside);
    coreRgb = mix(a, [255, 255, 255], 0.3);
    sprites = [];
    for (var k = 0; k < BUCKETS; k++) {
      var col = k === 0 ? coreRgb : mix(a, b, k / (BUCKETS - 1));
      sprites.push(makeSprite(col, 1));
    }
    sprites.push(makeSprite(BG_RGB, 0.5));
  }

  function updateHeroCount() {
    var el = $('star-count');
    if (el) el.textContent = fmtCount(params.count);
  }

  function generate() {
    clearTimeout(regenTimer);
    var count = Math.max(1, Math.round(params.count));
    var arms = params.arms;
    var spin = params.spin;
    var randomness = params.randomness;
    var power = params.randomnessPower;
    var radius = params.radius;
    var bulge = Math.round(count * 0.08);
    var total = count + bulge + BG_COUNT;

    N = total;
    X = new Float32Array(total);
    Y = new Float32Array(total);
    Z = new Float32Array(total);
    S = new Float32Array(total);
    B = new Uint8Array(total);
    PH = new Float32Array(total);
    buildColors();

    function rnd(r) {
      return Math.pow(Math.random(), power) * (Math.random() < 0.5 ? 1 : -1) * randomness * r;
    }

    var i, r, branch, spinA, t;
    for (i = 0; i < count; i++) {
      r = Math.pow(Math.random(), 1.6) * radius;
      branch = (i % arms) / arms * Math.PI * 2;
      spinA = r * spin;
      X[i] = Math.cos(branch + spinA) * r + rnd(r);
      Y[i] = rnd(r) * 0.35;
      Z[i] = Math.sin(branch + spinA) * r + rnd(r);
      S[i] = 0.35 + Math.pow(Math.random(), 5) * 2.4;
      t = Math.min(r / radius, 1);
      B[i] = Math.min(BUCKETS - 1, Math.floor(t * BUCKETS));
    }

    var th, ph, sph;
    for (i = count; i < count + bulge; i++) {
      r = Math.pow(Math.random(), 3) * radius * 0.18;
      th = Math.random() * Math.PI * 2;
      ph = Math.acos(2 * Math.random() - 1);
      sph = Math.sin(ph);
      X[i] = r * sph * Math.cos(th);
      Y[i] = r * Math.cos(ph) * 0.6;
      Z[i] = r * sph * Math.sin(th);
      S[i] = 0.6 + Math.pow(Math.random(), 3) * 2.0;
      B[i] = 0;
    }

    for (i = count + bulge; i < total; i++) {
      th = Math.random() * Math.PI * 2;
      ph = Math.acos(2 * Math.random() - 1);
      sph = Math.sin(ph);
      X[i] = BG_RADIUS * sph * Math.cos(th);
      Y[i] = BG_RADIUS * Math.cos(ph);
      Z[i] = BG_RADIUS * sph * Math.sin(th);
      S[i] = 0.3 + Math.random() * 0.6;
      PH[i] = Math.random() * Math.PI * 2;
      B[i] = BG;
    }

    // counting sort by bucket so drawing groups by sprite
    var counts = new Uint32Array(BUCKETS + 2);
    for (i = 0; i < total; i++) counts[B[i] + 1]++;
    for (i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    order = new Uint32Array(total);
    for (i = 0; i < total; i++) order[counts[B[i]]++] = i;

    updateHeroCount();
  }

  function update(dt, now) {
    if (resetting) {
      yaw += (DEFAULT_YAW - yaw) * 0.1;
      pitch += (DEFAULT_PITCH - pitch) * 0.1;
      targetDist = DEFAULT_DIST;
      vYaw = 0;
      vPitch = 0;
      if (Math.abs(yaw - DEFAULT_YAW) < 0.002 && Math.abs(pitch - DEFAULT_PITCH) < 0.002) {
        yaw = DEFAULT_YAW;
        pitch = DEFAULT_PITCH;
        resetting = false;
      }
    } else if (pointers.size === 0) {
      yaw += vYaw;
      pitch += vPitch;
      vYaw *= 0.94;
      vPitch *= 0.94;
      if (!reduceMotion && now - lastInteraction > 3000) yaw += dt * 0.03;
    }
    pitch = clamp(pitch, PITCH_MIN, PITCH_MAX);
    dist += (targetDist - dist) * 0.12;
  }

  function render() {
    cg = Math.cos(galaxyAngle);
    sg = Math.sin(galaxyAngle);
    cyw = Math.cos(yaw);
    syw = Math.sin(yaw);
    cpw = Math.cos(pitch);
    spw = Math.sin(pitch);

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(4,5,10,1)';
    ctx.fillRect(0, 0, W, H);

    var sizeK = SIZE_K * dpr;
    var minSize = 0.85 * dpr;
    var maxSize = 9 * dpr;
    var mx = -20 * dpr, mxMax = W + 20 * dpr, myMax = H + 20 * dpr;
    var bgStart = N - BG_COUNT;

    // background stars first (no galaxy spin, twinkle)
    ctx.globalCompositeOperation = 'lighter';
    var bgStartIdx = bgStart;
    for (var q = bgStartIdx; q < N; q++) {
      var bi = order[q];
      project(X[bi], Y[bi], Z[bi], false);
      var bz = P.zc;
      if (bz < 0.2) continue;
      var bk = focal / bz;
      var bsx = centerX + P.x * bk;
      var bsy = centerY - P.y * bk;
      if (bsx < mx || bsx > mxMax || bsy < mx || bsy > myMax) continue;
      var bsize = S[bi] * bk * sizeK;
      bsize = Math.max(minSize, Math.min(bsize, maxSize));
      var tw = reduceMotion ? 0.4 : 0.25 + 0.3 * (0.5 + 0.5 * Math.sin(simTime * 1.6 + PH[bi]));
      ctx.globalAlpha = tw;
      ctx.drawImage(sprites[BG], bsx - bsize, bsy - bsize, bsize * 2, bsize * 2);
    }

    // warm core glow at the origin
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    project(0, 0, 0, false);
    var k0 = focal / P.zc;
    var ox = centerX + P.x * k0;
    var oy = centerY - P.y * k0;
    var gr = 2.2 * k0;
    var grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, gr);
    grad.addColorStop(0, rgba(coreRgb, 0.35));
    grad.addColorStop(1, rgba(coreRgb, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(ox - gr, oy - gr, gr * 2, gr * 2);

    // particles
    ctx.globalCompositeOperation = 'lighter';
    var lastA = -1;
    for (var j = 0; j < bgStart; j++) {
      var i = order[j];
      var b = B[i];
      project(X[i], Y[i], Z[i], b !== BG);
      var zc = P.zc;
      if (zc < 0.2) continue;
      var k = focal / zc;
      var sx = centerX + P.x * k;
      var sy = centerY - P.y * k;
      if (sx < mx || sx > mxMax || sy < mx || sy > myMax) continue;
      var size = S[i] * k * sizeK;
      size = Math.max(minSize, Math.min(size, maxSize));
      var a = Math.min(1, 0.6 + 4 / zc);
      a = Math.round(a * 20) / 20;
      if (a !== lastA) {
        ctx.globalAlpha = a;
        lastA = a;
      }
      ctx.drawImage(sprites[b], sx - size, sy - size, size * 2, size * 2);
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(ts) {
    if (document.hidden) {
      running = false;
      return;
    }
    requestAnimationFrame(frame);
    var dt = lastTs === null ? 0.016 : Math.min((ts - lastTs) / 1000, 0.05);
    lastTs = ts;
    simTime += dt;
    if (!reduceMotion) galaxyAngle += dt * 0.06;
    update(dt, performance.now());
    render();
  }

  // ---- input: pointer, wheel, dblclick ----
  function touchInteraction() {
    lastInteraction = performance.now();
  }

  canvas.addEventListener('pointerdown', function (e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    resetting = false;
    touchInteraction();
    canvas.classList.add('dragging');
  });

  canvas.addEventListener('pointermove', function (e) {
    var p = pointers.get(e.pointerId);
    if (!p) return;
    touchInteraction();
    var nx = e.clientX, ny = e.clientY;
    if (pointers.size === 1) {
      var dx = nx - p.x, dy = ny - p.y;
      yaw += dx * 0.005;
      pitch += dy * 0.005;
      vYaw = dx * 0.005;
      vPitch = dy * 0.005;
    } else if (pointers.size >= 2) {
      var other = null;
      pointers.forEach(function (v, id) {
        if (other === null && id !== e.pointerId) other = v;
      });
      if (other) {
        var prevD = Math.hypot(p.x - other.x, p.y - other.y);
        var newD = Math.hypot(nx - other.x, ny - other.y);
        if (prevD > 0 && newD > 0) {
          targetDist = clamp(targetDist * prevD / newD, DIST_MIN, DIST_MAX);
        }
      }
    }
    p.x = nx;
    p.y = ny;
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    touchInteraction();
    if (pointers.size === 0) {
      canvas.classList.remove('dragging');
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    touchInteraction();
    targetDist = clamp(targetDist * Math.exp(e.deltaY * 0.001), DIST_MIN, DIST_MAX);
  }, { passive: false });

  canvas.addEventListener('dblclick', function () {
    resetting = true;
    vYaw = 0;
    vPitch = 0;
    touchInteraction();
  });

  // ---- controls ----
  function scheduleRegen() {
    clearTimeout(regenTimer);
    regenTimer = setTimeout(generate, 150);
  }

  function syncInputs() {
    $('in-count').value = params.count;
    $('out-count').textContent = fmtCount(params.count);
    $('in-arms').value = params.arms;
    $('out-arms').textContent = String(params.arms);
    $('in-spin').value = params.spin;
    $('out-spin').textContent = params.spin.toFixed(1);
    $('in-randomness').value = params.randomness;
    $('out-randomness').textContent = params.randomness.toFixed(2);
    $('in-inside').value = params.inside;
    $('in-outside').value = params.outside;
    updateHeroCount();
  }

  function bindRange(id, outId, key, show) {
    var el = $(id);
    var out = $(outId);
    el.addEventListener('input', function () {
      var v = Number(el.value);
      params[key] = v;
      out.textContent = show(v);
      if (key === 'count') updateHeroCount();
      scheduleRegen();
    });
  }

  bindRange('in-count', 'out-count', 'count', fmtCount);
  bindRange('in-arms', 'out-arms', 'arms', function (v) { return String(Math.round(v)); });
  bindRange('in-spin', 'out-spin', 'spin', function (v) { return v.toFixed(1); });
  bindRange('in-randomness', 'out-randomness', 'randomness', function (v) { return v.toFixed(2); });

  $('in-inside').addEventListener('input', function (e) {
    params.inside = e.target.value;
    scheduleRegen();
  });
  $('in-outside').addEventListener('input', function (e) {
    params.outside = e.target.value;
    scheduleRegen();
  });

  function randomize() {
    params.arms = 2 + Math.floor(Math.random() * 6);
    var sp;
    do {
      sp = -2.5 + Math.random() * 5;
    } while (Math.abs(sp) < 0.4);
    params.spin = Math.round(sp * 10) / 10;
    params.randomness = Math.round((0.15 + Math.random() * 0.45) * 100) / 100;
    params.inside = hslToHex(15 + Math.random() * 40, 95, 65);
    params.outside = hslToHex(190 + Math.random() * 100, 85, 60);
    syncInputs();
    generate();
  }

  $('btn-random').addEventListener('click', randomize);

  $('btn-png').addEventListener('click', function () {
    canvas.toBlob(function (blob) {
      if (!blob) return;
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'galaksi.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }, 'image/png');
  });

  var panel = $('panel');
  var toggle = $('btn-toggle');
  toggle.addEventListener('click', function () {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !running) {
      running = true;
      lastTs = null;
      requestAnimationFrame(frame);
    }
  });

  window.addEventListener('resize', resize);

  // ---- init ----
  resize();
  syncInputs();
  generate();
  running = true;
  requestAnimationFrame(frame);
})();
