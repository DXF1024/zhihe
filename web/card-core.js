/* 数字名片：HTML 渲染 + 导出 PNG + 复制链接。
 *
 * 两处共用：
 *   - 社区页里的「生成数字名片」弹层（src/dialogs.js）
 *   - /card 独立页（card.js），给分享链接和二维码用
 *
 * 导出 PNG 用 Canvas 重绘一遍，不依赖截图库；坐标是 840×1180 的设计稿，
 * 实际按 2 倍像素输出。底部二维码/页脚锚在画布底部，内容多时画布自动加高。
 */

(function (global) {
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const memberMeta = m => [m.role, m.company, m.industry].filter(Boolean).join(' · ');

  const markSvg = (cls = 'brand-logo') =>
    `<svg class="${cls}" viewBox="0 0 40 40" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="7.5" y="11.5" width="17" height="17" rx="4" transform="rotate(45 16 20)"/><rect x="15.5" y="11.5" width="17" height="17" rx="4" transform="rotate(45 24 20)"/></g><circle cx="20" cy="20" r="2.1" fill="currentColor"/></svg>`;

  /* ---------------- 二维码 ---------------- */

  function qr(text) {
    try {
      const q = global.qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q.createDataURL(6, 8);
    } catch (e) {
      return '';
    }
  }

  /* ---------------- HTML（弹层与独立页同一套结构） ---------------- */

  function html(m, isSelf, qrUrl) {
    const tags = (m.tags || []).slice(0, 8);
    const provides = (m.provides || []).slice(0, 4);
    const needs = (m.needs || []).slice(0, 4);
    const events = (m.events || []).length;
    const updated = String(m.updated_at || '').slice(0, 7).replace('-', '.');

    return `<article class="dcard">
      <div class="dc-band">
        ${markSvg('dc-wm')}
        <div class="dc-brand">ZHIHE · AI KNOWLEDGE HUB</div>
        <div class="dc-era">知合 · ${isSelf ? '我的数字名片' : '成员数字名片'}</div>
      </div>
      <div class="dc-body">
        <div class="dc-av" style="background:${esc(m.color || '#1F4A3D')}">${esc((m.name || '?').slice(0, 1))}</div>
        <div class="dc-name">${esc(m.name || '')}</div>
        ${m.alias ? `<div class="dc-alias">${esc(m.alias)}</div>` : ''}
        ${memberMeta(m) ? `<div class="dc-role">${esc(memberMeta(m))}</div>` : ''}
        ${m.contact ? `<div class="dc-contact" title="${esc(m.contact)}">联系方式：${esc(m.contact)}</div>` : ''}
        ${m.bio ? `<p class="dc-bio">${esc(m.bio)}</p>` : ''}

        ${tags.length ? `<div class="dc-sec"><div class="dc-k">关注领域</div>
          <div class="dc-tags">${tags.map(t => `<span class="dc-tag">${esc(t)}</span>`).join('')}</div></div>` : ''}

        ${provides.length ? `<div class="dc-sec"><div class="dc-k">能提供</div>
          <div class="dc-list">${provides.map(x => `<div class="dc-li">${esc(x)}</div>`).join('')}</div></div>` : ''}

        ${needs.length ? `<div class="dc-sec"><div class="dc-k">正在找</div>
          <div class="dc-tags">${needs.map(x => `<span class="dc-need">${esc(x)}</span>`).join('')}</div></div>` : ''}

        <div class="dc-stats">
          <div><b>${events}</b><span>参与活动</span></div>
          <div><b>${(m.tags || []).length}</b><span>领域标签</span></div>
          <div><b>${updated || '—'}</b><span>最近更新</span></div>
        </div>

        <div class="dc-foot">
          <div class="dc-qr">${qrUrl ? `<img id="qr-img" alt="名片二维码" src="${qrUrl}">` : ''}</div>
          <div class="dc-foot-txt"><b>扫码打开这张名片</b>
            <span>需要登录社区账号才能查看。把链接发给成员，比截图更清楚。</span></div>
        </div>
      </div>
    </article>`;
  }

  /* ---------------- Canvas 基础件 ---------------- */

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBrandMark(ctx, cx, cy, size, color, alpha = 1) {
    const k = size / 40;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.2 * k;
    ctx.lineJoin = 'round';
    for (const dx of [-4, 4]) {
      ctx.save();
      ctx.translate(cx + dx * k, cy);
      ctx.rotate(Math.PI / 4);
      roundRect(ctx, -8.5 * k, -8.5 * k, 17 * k, 17 * k, 4 * k);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 2.1 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    const chars = Array.from(String(text || '').replace(/\s+/g, ' '));
    const lines = [];
    let cur = '';
    let i = 0;
    let truncated = false;
    for (; i < chars.length; i++) {
      const next = cur + chars[i];
      if (cur && ctx.measureText(next).width > maxWidth) {
        lines.push(cur);
        cur = chars[i];
        if (lines.length === maxLines) { truncated = true; break; }
      } else {
        cur = next;
      }
    }
    if (!truncated && lines.length < maxLines && cur) lines.push(cur);
    if (truncated && lines.length) lines[lines.length - 1] = lines[lines.length - 1].replace(/.$/, '…');
    let yy = y;
    for (const line of lines) {
      ctx.fillText(line, x, yy);
      yy += lineHeight;
    }
    return yy;
  }

  function fitText(ctx, text, maxWidth) {
    let s = String(text || '');
    if (ctx.measureText(s).width <= maxWidth) return s;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxWidth) s = s.slice(0, -1);
    return s + '…';
  }

  function drawChips(ctx, items, x, top, maxWidth, bg, fg, font) {
    ctx.font = font;
    let cx = x, cy = top;
    const h = 30, pad = 12, gap = 8;
    for (const raw of items) {
      const text = fitText(ctx, raw, maxWidth - pad * 2);
      const w = Math.min(ctx.measureText(text).width + pad * 2, maxWidth);
      if (cx + w > x + maxWidth) { cx = x; cy += h + gap; }
      roundRect(ctx, cx, cy, w, h, 7);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, cx + pad, cy + h / 2 + 1);
      cx += w + gap;
    }
    ctx.textBaseline = 'alphabetic';
    return cy + h;
  }

  function drawList(ctx, title, items, x, y, dotColor, sans) {
    ctx.fillStyle = '#A9A093';
    ctx.font = `700 11px ${sans}`;
    ctx.fillText(title, x, y);
    let yy = y + 28;
    const list = (items || []).slice(0, 3);
    if (!list.length) {
      ctx.fillStyle = '#A9A093';
      ctx.font = `400 14px ${sans}`;
      ctx.fillText('—', x, yy);
      return yy + 16;
    }
    for (const item of list) {
      ctx.beginPath();
      ctx.arc(x + 4, yy - 6, 3, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.fillStyle = '#4A443C';
      ctx.font = `400 16px ${sans}`;
      ctx.fillText(fitText(ctx, item, 580), x + 16, yy);
      yy += 28;
    }
    return yy;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  /* ---------------- Canvas 排版 ---------------- */

  const W = 840;
  const PAD = 118;              // 正文左边距
  const RIGHT = 722;            // 正文右边线

  const SANS = '"PingFang SC","Microsoft YaHei",sans-serif';
  const SERIF = '"Songti SC",Georgia,serif';
  const INK = '#1E1B16', INK2 = '#4A443C', MUTED = '#8A8174', FAINT = '#A9A093';
  const LINE = '#E7DFD2', BRAND = '#1F4A3D', ACCENT = '#B4611F';

  /** 画整张名片；返回内容结尾的 y（底部页脚锚在 H 上）。 */
  function paint(ctx, m, qrImg, H) {
    const cardY = 44;
    const cardH = H - 88;
    const bandBottom = 254;

    ctx.fillStyle = '#F6F2EA';
    ctx.fillRect(0, 0, W, H);

    roundRect(ctx, 80, cardY, 680, cardH, 36);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    roundRect(ctx, 80, cardY, 680, cardH, 36);
    ctx.clip();

    const grad = ctx.createLinearGradient(80, cardY, 760, bandBottom + 10);
    grad.addColorStop(0, '#204A3D');
    grad.addColorStop(1, '#173A30');
    ctx.fillStyle = grad;
    ctx.fillRect(80, cardY, 680, bandBottom - cardY);

    drawBrandMark(ctx, 700, 156, 196, '#F2EDE3', 0.055);

    drawBrandMark(ctx, 134, 90, 34, '#F2EDE3', 0.95);
    ctx.fillStyle = 'rgba(242,237,227,.6)';
    ctx.font = `600 13px ${SANS}`;
    ctx.fillText('ZHIHE · AI KNOWLEDGE HUB', 162, 94);
    ctx.fillStyle = 'rgba(242,237,227,.88)';
    ctx.font = `500 19px ${SANS}`;
    ctx.fillText('知合 · 数字名片', 162, 124);
    ctx.restore();

    // 头像：上沿探进墨绿条，下沿落在白底上
    const avX = 152, avY = 280, avR = 58;
    ctx.beginPath();
    ctx.arc(avX, avY, avR + 6, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.fillStyle = m.color || BRAND;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 44px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((m.name || '?').slice(0, 1), avX, avY + 2);

    // 姓名与头像同高、落在白底上（原来基线 292 会压到墨绿条上，所以整体下移）
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK;
    ctx.font = `600 44px ${SERIF}`;
    ctx.fillText(fitText(ctx, m.name || '', RIGHT - 232), 232, 316);
    if (m.alias) {
      ctx.fillStyle = FAINT;
      ctx.font = `400 15px ${SANS}`;
      ctx.fillText(fitText(ctx, m.alias, RIGHT - 232), 232, 344);
    }

    let y = 396;
    const meta = memberMeta(m);
    if (meta) {
      ctx.fillStyle = '#6B6459';
      ctx.font = `400 19px ${SANS}`;
      y = wrapText(ctx, meta, PAD, y, RIGHT - PAD, 28, 2) + 12;
    }
    if (m.contact) {
      ctx.fillStyle = MUTED;
      ctx.font = `400 14px ${SANS}`;
      ctx.fillText('联系方式：' + fitText(ctx, m.contact, 520), PAD, y);
      y += 28;
    }

    const tags = (m.tags || []).slice(0, 6);
    if (tags.length) {
      y = drawChips(ctx, tags, PAD, y, RIGHT - PAD, '#E6EFE9', BRAND, `500 13px ${SANS}`) + 18;
    }

    if (m.bio) {
      ctx.fillStyle = INK2;
      ctx.font = `400 18px ${SANS}`;
      y = wrapText(ctx, m.bio, PAD, y, RIGHT - PAD, 31, 3) + 14;
    }

    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(RIGHT, y);
    ctx.stroke();
    y += 34;

    y = drawList(ctx, '能提供', m.provides, PAD, y, ACCENT, SANS) + 18;
    y = drawList(ctx, '正在找', m.needs, PAD, y, BRAND, SANS) + 10;
    const contentEnd = y;

    // 底部固定区块：数字、虚线、二维码、页脚
    const statsY = Math.max(contentEnd + 40, H - 350);
    const stats = [
      [String((m.events || []).length), '参与活动'],
      [String((m.tags || []).length), '领域标签'],
      [String(m.updated_at || '').slice(0, 7).replace('-', '.') || '—', '最近更新'],
    ];
    let sx = PAD;
    for (const [value, label] of stats) {
      ctx.fillStyle = INK;
      ctx.font = `600 26px ${SERIF}`;
      ctx.fillText(value, sx, statsY);
      ctx.fillStyle = FAINT;
      ctx.font = `400 11px ${SANS}`;
      ctx.fillText(label, sx, statsY + 22);
      sx += 190;
    }

    const footY = Math.max(statsY + 90, H - 250);
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    ctx.moveTo(PAD, footY);
    ctx.lineTo(RIGHT, footY);
    ctx.stroke();
    ctx.setLineDash([]);

    if (qrImg) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(626, footY + 14, 96, 96);
      ctx.drawImage(qrImg, 630, footY + 18, 88, 88);
      ctx.strokeStyle = LINE;
      ctx.strokeRect(626, footY + 14, 96, 96);
    }

    ctx.fillStyle = INK;
    ctx.font = `600 18px ${SERIF}`;
    ctx.fillText('知合', PAD, footY + 46);
    ctx.fillStyle = MUTED;
    ctx.font = `400 11px ${SANS}`;
    ctx.fillText('让知识找到人，让人找到彼此。', PAD, footY + 68);
    ctx.fillStyle = FAINT;
    ctx.font = `400 10px ${SANS}`;
    ctx.fillText('名片仅社区成员登录后可见', PAD, footY + 88);

    return contentEnd;
  }

  /** 生成名片 PNG（2 倍像素），返回 canvas。 */
  async function png(m, qrUrl) {
    const qrImg = qrUrl ? await loadImage(qrUrl).catch(() => null) : null;

    // 先量一遍内容高度，内容多就加高画布，保证底部区块不压正文
    const probe = document.createElement('canvas').getContext('2d');
    const contentEnd = paint(probe, m, null, 1180);
    const H = Math.max(1180, Math.ceil(contentEnd + 430));

    const cv = document.createElement('canvas');
    cv.width = W * 2;
    cv.height = H * 2;
    const ctx = cv.getContext('2d');
    ctx.scale(2, 2);
    paint(ctx, m, qrImg, H);
    return cv;
  }

  function fileName(m) {
    return `数字名片-${(m.name || '未命名').replace(/[\\/:*?"<>|]/g, '_')}.png`;
  }

  /** 下载 PNG；失败抛错，由调用方给提示。 */
  async function download(m, qrUrl) {
    const cv = await png(m, qrUrl);
    const blob = await new Promise(resolve => cv.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('浏览器不支持导出图片');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName(m);
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    return fileName(m);
  }

  /* ---------------- 复制链接 ---------------- */

  /**
   * 复制文本，逐级兜底：
   * 1) clipboard API（https / localhost 才可用）
   * 2) textarea + execCommand（http 局域网 IP 下也能用）
   * 3) 把链接放进 prompt 让用户手动复制
   * 返回 'clipboard' | 'exec' | 'prompt'。
   */
  function copy(text) {
    return new Promise(resolve => {
      const manual = () => {
        try { global.prompt('浏览器不允许自动复制，请手动复制这个链接：', text); } catch (e) {}
        resolve('prompt');
      };
      const fallback = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
          document.body.appendChild(ta);
          ta.select();
          ta.setSelectionRange(0, text.length);
          const ok = document.execCommand('copy');
          ta.remove();
          if (ok) resolve('exec'); else manual();
        } catch (e) {
          manual();
        }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => resolve('clipboard')).catch(fallback);
      } else {
        fallback();
      }
    });
  }

  global.CardCore = { html, qr, png, download, copy, fileName, memberMeta, markSvg };
})(window);
