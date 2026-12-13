(function () {
  'use strict';

  var Core = window.AppCore;
  var STORAGE_KEY = 'grim_check_v1_state';

  var state = Core.cloneInput(Core.DEFAULT_INPUT);
  var selectedIdx = 1; // Default highlight row 2 (GRIM fail) for immediate visual insight
  var lastUndoSnapshot = null;
  var lastUndoLabel = '';
  var lastResult = null;

  var els = {
    presetBar: document.getElementById('presetBar'),
    errorBanner: document.getElementById('errorBanner'),
    errorList: document.getElementById('errorList'),
    verdictRow: document.getElementById('verdictRow'),
    verdictTitle: document.getElementById('verdictTitle'),
    countPills: document.getElementById('countPills'),
    inpMin: document.getElementById('inpMin'),
    inpMax: document.getElementById('inpMax'),
    inpSdType: document.getElementById('inpSdType'),
    inpRound: document.getElementById('inpRound'),
    btnAddRow: document.getElementById('btnAddRow'),
    auditList: document.getElementById('auditList'),
    microTitle: document.getElementById('microTitle'),
    microSub: document.getElementById('microSub'),
    gridSvg: document.getElementById('gridSvg'),
    microBox: document.getElementById('microBox'),
    undoBar: document.getElementById('undoBar'),
    undoText: document.getElementById('undoText'),
    btnUndo: document.getElementById('btnUndo'),
    sugList: document.getElementById('sugList'),
    btnReset: document.getElementById('btnReset'),
    btnImportJson: document.getElementById('btnImportJson'),
    fileImport: document.getElementById('fileImport'),
    btnCsv: document.getElementById('btnCsv'),
    btnMd: document.getElementById('btnMd'),
    btnJson: document.getElementById('btnJson'),
    btnPng: document.getElementById('btnPng'),
    statusMsg: document.getElementById('statusMsg')
  };

  function setStatus(m) { els.statusMsg.textContent = m; }
  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function saveLocal() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function loadLocal() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      var chk = Core.validateInput(parsed);
      if (chk.ok) { state = Core.cloneInput(chk.input); return true; }
    } catch (e) {}
    return false;
  }

  function renderAuditRowsDom() {
    if (selectedIdx >= state.rows.length) selectedIdx = Math.max(0, state.rows.length - 1);
    els.auditList.innerHTML = state.rows.map(function (r, idx) {
      return '<div class="audit-row' + (idx === selectedIdx ? ' selected' : '') + '" data-row-idx="' + idx + '">' +
        '<div class="audit-inputs">' +
          '<div class="field"><label>条目名称</label><input type="text" class="row-lbl" data-f="label" maxlength="24" value="' + escHtml(r.label) + '"></div>' +
          '<div class="field"><label>样本 N</label><input type="number" data-f="n" min="2" max="500" step="1" value="' + r.n + '"></div>' +
          '<div class="field"><label>题项数</label><input type="number" data-f="items" min="1" max="20" step="1" value="' + r.items + '"></div>' +
          '<div class="field"><label>报告均数</label><input type="text" data-f="meanStr" value="' + escHtml(r.meanStr) + '"></div>' +
          '<div class="field"><label>报告 SD (可选)</label><input type="text" data-f="sdStr" placeholder="留空仅测GRIM" value="' + escHtml(r.sdStr) + '"></div>' +
          '<button type="button" class="btn sm" data-focus-row="' + idx + '">查看网格</button>' +
          '<button type="button" class="btn sm" data-del-row="' + idx + '"' + (state.rows.length <= 1 ? ' disabled' : '') + '>删</button>' +
        '</div>' +
        '<div class="audit-diag">' +
          '<span class="badge muted" id="rowBadge_' + idx + '">—</span>' +
          '<span class="diag-text" id="rowDiag_' + idx + '">—</span>' +
        '</div>' +
      '</div>';
    }).join('');
    els.btnAddRow.disabled = state.rows.length >= 8;
  }

  function syncInputs() {
    els.inpMin.value = String(state.minVal);
    els.inpMax.value = String(state.maxVal);
    els.inpSdType.value = state.sdType;
    els.inpRound.value = state.rounding;
    renderAuditRowsDom();
  }

  function readRawInputs() {
    var rowEls = Array.from(els.auditList.querySelectorAll('.audit-row'));
    var rows = rowEls.map(function (el) {
      return {
        label: el.querySelector('[data-f="label"]').value,
        n: Number(el.querySelector('[data-f="n"]').value),
        items: Number(el.querySelector('[data-f="items"]').value),
        meanStr: el.querySelector('[data-f="meanStr"]').value,
        sdStr: el.querySelector('[data-f="sdStr"]').value
      };
    });
    return {
      minVal: Number(els.inpMin.value),
      maxVal: Number(els.inpMax.value),
      sdType: els.inpSdType.value,
      rounding: els.inpRound.value,
      rows: rows
    };
  }

  function setExportsEnabled(on) {
    els.btnCsv.disabled = !on;
    els.btnMd.disabled = !on;
    els.btnJson.disabled = !on;
    els.btnPng.disabled = !on;
  }

  function renderGridSvg(rowRes) {
    var W = 540, H = 165;
    var parts = ['<rect x="0" y="0" width="540" height="165" fill="#fbfaf7"/>'];
    if (!rowRes) {
      parts.push('<text x="270" y="88" text-anchor="middle" fill="#a61e2a" font-size="13">参数无效，无法绘制网格刻度</text>');
      els.gridSvg.innerHTML = parts.join('');
      return;
    }

    var pts = rowRes.neighborGrid || [];
    if (pts.length === 0) {
      parts.push('<text x="270" y="88" text-anchor="middle" fill="#a61e2a" font-size="13">报告均数 ' + escHtml(rowRes.meanStr) + ' 超出量表刻度，无邻域整数网格点</text>');
      els.gridSvg.innerHTML = parts.join('');
      return;
    }

    var reported = Number(rowRes.meanStr);
    var minX = Math.min(reported, pts[0].exactMean);
    var maxX = Math.max(reported, pts[pts.length - 1].exactMean);
    var padSpan = Math.max(0.02, (maxX - minX) * 0.14);
    var x0 = minX - padSpan;
    var x1 = maxX + padSpan;
    var pL = 32, pR = 508, axisY = 92;

    function sx(v) { return pL + ((v - x0) / (x1 - x0)) * (pR - pL); }

    // Rounding band around reported mean
    var halfStep = 0.5 / Math.pow(10, rowRes.meanDp);
    var bL = Math.max(pL, sx(reported - halfStep));
    var bR = Math.min(pR, sx(reported + halfStep));
    var bandColor = rowRes.grimStatus === 'fail' ? 'rgba(166,30,42,0.14)' : 'rgba(28,107,72,0.15)';
    parts.push('<rect x="' + bL.toFixed(1) + '" y="46" width="' + Math.max(2, bR - bL).toFixed(1) + '" height="74" fill="' + bandColor + '" rx="4"/>');

    // Main number line
    parts.push('<line x1="' + pL + '" y1="' + axisY + '" x2="' + pR + '" y2="' + axisY + '" stroke="#9ca3af" stroke-width="2"/>');

    // Reported mean vertical indicator
    var rx = sx(reported);
    var repCol = rowRes.grimStatus === 'fail' ? '#a61e2a' : '#293264';
    parts.push('<line x1="' + rx.toFixed(1) + '" y1="36" x2="' + rx.toFixed(1) + '" y2="124" stroke="' + repCol + '" stroke-width="2" stroke-dasharray="4,3"/>');
    parts.push('<text x="' + rx.toFixed(1) + '" y="26" text-anchor="middle" fill="' + repCol + '" font-size="11.5" font-weight="800" font-family="monospace">报告均数 ' + escHtml(rowRes.meanStr) + '</text>');

    // Integer-sum grid ticks
    pts.forEach(function (pt, i) {
      var px = sx(pt.exactMean);
      var col = pt.matched ? '#1c6b48' : '#586074';
      var r = pt.matched ? 6 : 4.5;
      parts.push('<circle cx="' + px.toFixed(1) + '" cy="' + axisY + '" r="' + r + '" fill="' + col + '" stroke="#fff" stroke-width="1.5"/>');
      var topY = (i % 2 === 0) ? 62 : 76;
      parts.push('<text x="' + px.toFixed(1) + '" y="' + topY + '" text-anchor="middle" fill="' + col + '" font-size="10.5" font-weight="700" font-family="monospace">' + escHtml(pt.roundedStr) + '</text>');
      parts.push('<text x="' + px.toFixed(1) + '" y="138" text-anchor="middle" fill="#6b7280" font-size="10" font-family="monospace">S=' + pt.sum + '</text>');
    });

    parts.push('<text x="270" y="156" text-anchor="middle" fill="#586074" font-size="10.5">阴影带为「' + escHtml(rowRes.meanStr) + '」的舍入反区间；圆点为分母 D=' + rowRes.effectiveDenom + ' 下相邻整数和 S/D 精确位置</text>');
    els.gridSvg.innerHTML = parts.join('');
  }

  function renderMicroscope(res) {
    if (!res || !res.ok || !res.rows[selectedIdx]) {
      renderGridSvg(null);
      els.microBox.innerHTML = '<p style="margin:0">请先修正输入参数。</p>';
      return;
    }
    var r = res.rows[selectedIdx];
    els.microTitle.textContent = '放大镜：' + r.label;
    els.microSub.textContent = 'N=' + r.n + ' · 题项=' + r.items + ' · 有效分母 D=' + r.effectiveDenom;
    renderGridSvg(r);

    var lines = [];
    lines.push('<li><strong>GRIM 均数核验</strong>：' + escHtml(r.grimReason) + '</li>');
    if (r.suggestedN !== null) {
      lines.push('<li><strong>缺失值反推</strong>：若均数 ' + escHtml(r.meanStr) + ' 准确，最近的可行样本量为 <strong>N=' + r.suggestedN + '</strong>（差 ' + Math.abs(r.suggestedN - r.n) + ' 人）。</li>');
    }
    lines.push('<li><strong>GRIMMER 标准差核验</strong>：' + escHtml(r.grimmerReason) + '</li>');
    if (r.grimmerDetail) {
      var gd = r.grimmerDetail;
      lines.push('<li><strong>刻度内离散 SD 极值</strong>：在量表 [' + res.input.minVal + ', ' + res.input.maxVal + '] 上，SD 理论区间为 [' + gd.sdMinAllowed.toFixed(2) + ', ' + gd.sdMaxAllowed.toFixed(2) + ']；' + (gd.validQCount > 0 ? ('共命中 ' + gd.validQCount + ' 个合法奇偶平方和 Q。') : '邻域内无合法奇偶平方和命中。') + '</li>');
    }
    els.microBox.innerHTML = '<strong>逐层算术诊断</strong><ul class="micro-lines">' + lines.join('') + '</ul>';
  }

  function renderError(errors) {
    lastResult = null;
    els.errorBanner.classList.add('show');
    els.errorList.innerHTML = errors.map(function (e) { return '<li>' + escHtml(e) + '</li>'; }).join('');
    els.verdictRow.className = 'verdict-row danger';
    els.verdictTitle.textContent = '参数无效，已暂停核验';
    els.countPills.innerHTML = '';
    var rowEls = els.auditList.querySelectorAll('.audit-row');
    for (var i = 0; i < rowEls.length; i++) {
      var b = document.getElementById('rowBadge_' + i);
      var d = document.getElementById('rowDiag_' + i);
      if (b) { b.className = 'badge muted'; b.textContent = '已暂停'; }
      if (d) { d.textContent = '请先修正标红的输入参数'; }
    }
    renderMicroscope(null);
    els.sugList.innerHTML = '<div class="sug-item"><p>请修正输入参数后查看排查改法。</p></div>';
    setExportsEnabled(false);
  }

  function renderResult(res) {
    lastResult = res;
    var s = res.summary;
    els.errorBanner.classList.remove('show');
    els.errorList.innerHTML = '';
    setExportsEnabled(true);

    els.verdictRow.className = 'verdict-row ' + s.overallTone;
    els.verdictTitle.textContent = s.overallTitle;
    els.countPills.innerHTML =
      '<span class="cp">通过 ' + s.passCount + '</span>' +
      '<span class="cp">GRIM 异常 ' + s.failGrimCount + '</span>' +
      '<span class="cp">GRIMMER 异常 ' + s.failGrimmerCount + '</span>' +
      '<span class="cp">过密 ' + s.naCount + '</span>';

    res.rows.forEach(function (r, idx) {
      var b = document.getElementById('rowBadge_' + idx);
      var d = document.getElementById('rowDiag_' + idx);
      if (b) { b.className = 'badge ' + r.tone; b.textContent = r.badgeText; }
      if (d) {
        var msg = r.grimStatus === 'pass' && r.sdStr ? r.grimmerReason : r.grimReason;
        d.textContent = msg;
      }
      var rowEl = els.auditList.querySelector('.audit-row[data-row-idx="' + idx + '"]');
      if (rowEl) rowEl.classList.toggle('selected', idx === selectedIdx);
    });

    renderMicroscope(res);

    if (!res.suggestions || res.suggestions.length === 0) {
      els.sugList.innerHTML = '<div class="sug-item"><h4>当前清单未发现离散算术冲突</h4><p>所有可检行均通过 GRIM 与 GRIMMER 必要条件检验；可切换上方案例或手动修改某行均数/SD 观察网格响应。</p></div>';
    } else {
      els.sugList.innerHTML = res.suggestions.map(function (sg, i) {
        return '<div class="sug-item"><h4>' + escHtml(sg.title) + '</h4><p>' + escHtml(sg.summary) + '</p>' +
          '<button type="button" class="btn primary" data-sug-idx="' + i + '">试改验证</button></div>';
      }).join('');
    }
  }

  function recompute(persist) {
    var raw = readRawInputs();
    var res = Core.analyze(raw);
    if (!res.ok) { renderError(res.errors); return; }
    state = Core.cloneInput(res.input);
    if (persist !== false) saveLocal();
    renderResult(res);
  }

  // Exports
  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }
  function csvSafe(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    if (!lastResult || !lastResult.ok) return;
    var lines = [['条目', '样本N', '题项', '报告均数', '报告SD', 'GRIM结果', 'GRIMMER结果', '最近可行均数', '最近可行SD', '说明'].map(csvSafe).join(',')];
    lastResult.rows.forEach(function (r) {
      lines.push([r.label, r.n, r.items, r.meanStr, r.sdStr, r.grimStatus, r.grimmerStatus, r.nearestMeanStr || '', r.nearestSdStr || '', r.grimStatus === 'pass' && r.sdStr ? r.grimmerReason : r.grimReason].map(csvSafe).join(','));
    });
    triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), 'grim-check-audit.csv');
    setStatus('已导出 CSV（逐行均差核验单）。');
  }

  function exportMd() {
    if (!lastResult || !lastResult.ok) return;
    var inp = lastResult.input;
    var s = lastResult.summary;
    var md = [
      '# 均差核验单 — GRIM / GRIMMER 算术可行性报告',
      '',
      '> 提示：算术不通过不构成造假定论，可能源于排版笔误、缺失值未更新 N 或连续测量刻度；默认样例为虚构示例。',
      '',
      '- 量表刻度：[' + inp.minVal + ', ' + inp.maxVal + '] · SD 口径：' + (inp.sdType === 'sample' ? '样本 (N−1)' : '总体 (N)') + ' · 舍入：' + inp.rounding,
      '- **总评**：' + s.overallTitle,
      '',
      '| 条目 | N | 题数 | 报告均数 | 报告 SD | 核验结果 | 诊断说明 |',
      '|---|---|---|---|---|---|---|'
    ];
    lastResult.rows.forEach(function (r) {
      var note = r.grimStatus === 'pass' && r.sdStr ? r.grimmerReason : r.grimReason;
      md.push('| ' + r.label + ' | ' + r.n + ' | ' + r.items + ' | ' + r.meanStr + ' | ' + (r.sdStr || '—') + ' | ' + r.badgeText + ' | ' + note + ' |');
    });
    triggerDownload(new Blob([md.join('\n')], { type: 'text/markdown;charset=utf-8' }), 'grim-check-report.md');
    setStatus('已导出 Markdown 核验报告。');
  }

  function exportJson() {
    if (!lastResult || !lastResult.ok) return;
    var payload = {
      app: 'grim-check',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      input: lastResult.input,
      summary: lastResult.summary
    };
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), 'grim-check-backup.json');
    setStatus('已导出 JSON 备份。');
  }

  function wrapText(ctx, text, maxW) {
    var lines = [], cur = '';
    for (var i = 0; i < text.length; i++) {
      var t = cur + text[i];
      if (ctx.measureText(t).width > maxW && cur.length > 0) { lines.push(cur); cur = text[i]; } else { cur = t; }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function exportPng() {
    if (!lastResult || !lastResult.ok) return;
    var inp = lastResult.input;
    var s = lastResult.summary;
    var W = 1080, H = 1350;
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f7f6f2';
    ctx.fillRect(0, 0, W, H);

    // Header
    ctx.fillStyle = '#293264';
    ctx.fillRect(0, 0, W, 224);
    ctx.fillStyle = '#c5cae4';
    ctx.font = 'bold 24px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('GRIM 均数颗粒度 + GRIMMER 离散方差算术核验', 64, 72);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText('均差核验单', 64, 144);
    ctx.fillStyle = '#d4d8ee';
    ctx.font = '22px monospace';
    ctx.fillText('刻度 [' + inp.minVal + ', ' + inp.maxVal + ']  |  SD: ' + (inp.sdType === 'sample' ? '样本 N-1' : '总体 N') + '  |  共 ' + s.total + ' 行', 64, 192);

    // Summary banner
    var vBg = s.overallTone === 'danger' ? '#fcebed' : (s.overallTone === 'warn' ? '#fdf2dc' : '#e6f4ed');
    var vInk = s.overallTone === 'danger' ? '#a61e2a' : (s.overallTone === 'warn' ? '#945c0c' : '#1c6b48');
    ctx.fillStyle = vBg;
    ctx.fillRect(64, 254, W - 128, 94);
    ctx.fillStyle = vInk;
    ctx.font = 'bold 26px -apple-system, "PingFang SC", sans-serif';
    wrapText(ctx, s.overallTitle, W - 176).slice(0, 2).forEach(function (ln, idx) {
      ctx.fillText(ln, 88, 294 + idx * 34);
    });

    // Rows list (up to 6 rows nicely rendered)
    var showRows = lastResult.rows.slice(0, 6);
    showRows.forEach(function (r, idx) {
      var y = 376 + idx * 136;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(64, y, W - 128, 120);
      ctx.strokeStyle = '#d8d6ce';
      ctx.lineWidth = 2;
      ctx.strokeRect(64, y, W - 128, 120);
      var barCol = r.tone === 'safe' ? '#1c6b48' : (r.tone === 'danger' ? '#a61e2a' : '#6b7280');
      ctx.fillStyle = barCol;
      ctx.fillRect(64, y, 10, 120);

      ctx.fillStyle = '#1a1f2e';
      ctx.font = 'bold 23px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(r.label.slice(0, 18), 94, y + 38);

      ctx.fillStyle = barCol;
      ctx.font = 'bold 22px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(r.badgeText, W - 88, y + 38);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#293264';
      ctx.font = 'bold 21px monospace';
      ctx.fillText('N=' + r.n + (r.items > 1 ? (' ×' + r.items + '题') : '') + '  |  均数 ' + r.meanStr + '  |  SD ' + (r.sdStr || '未填'), 94, y + 74);

      ctx.fillStyle = '#586074';
      ctx.font = '18px -apple-system, "PingFang SC", sans-serif';
      var note = r.grimStatus === 'pass' && r.sdStr ? r.grimmerReason : r.grimReason;
      ctx.fillText(note.slice(0, 56) + (note.length > 56 ? '…' : ''), 94, y + 104);
    });

    if (lastResult.rows.length > 6) {
      ctx.fillStyle = '#586074';
      ctx.font = '19px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText('（卡片展示前 6 行，完整 ' + lastResult.rows.length + ' 行明细请导出 CSV / Markdown）', 64, 1212);
    }

    // Footer disclaimer
    ctx.fillStyle = '#586074';
    ctx.font = '19px -apple-system, "PingFang SC", sans-serif';
    var foot = '声明：默认样例为虚构数据；算术不通过不等于学术造假定论，可能源于排版笔误、缺失值未更新 N 或连续测量刻度。';
    wrapText(ctx, foot, W - 128).slice(0, 2).forEach(function (ln, li) {
      ctx.fillText(ln, 64, 1252 + li * 28);
    });

    canvas.toBlob(function (blob) {
      if (!blob) return;
      triggerDownload(blob, 'grim-check-card.png');
      setStatus('已导出 1080×1350 核验单 PNG。');
    }, 'image/png');
  }

  // Presets
  Core.PRESETS.forEach(function (p) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = p.label;
    btn.title = p.note;
    btn.addEventListener('click', function () {
      lastUndoSnapshot = null;
      els.undoBar.classList.remove('show');
      state = Core.cloneInput(p.input);
      selectedIdx = 0;
      syncInputs();
      recompute(true);
      setStatus('已切换案例：' + p.label);
    });
    els.presetBar.appendChild(btn);
  });

  [els.inpMin, els.inpMax, els.inpSdType, els.inpRound].forEach(function (el) {
    el.addEventListener('input', function () { recompute(true); });
    el.addEventListener('change', function () { recompute(true); });
  });

  els.auditList.addEventListener('input', function (ev) {
    var rowEl = ev.target.closest('.audit-row');
    if (rowEl) selectedIdx = Number(rowEl.getAttribute('data-row-idx'));
    recompute(true);
  });
  els.auditList.addEventListener('change', function () { recompute(true); });
  els.auditList.addEventListener('click', function (ev) {
    var focusBtn = ev.target.closest('button[data-focus-row]');
    if (focusBtn) {
      selectedIdx = Number(focusBtn.getAttribute('data-focus-row'));
      if (lastResult && lastResult.ok) renderResult(lastResult);
      return;
    }
    var delBtn = ev.target.closest('button[data-del-row]');
    if (delBtn && state.rows.length > 1) {
      var idx = Number(delBtn.getAttribute('data-del-row'));
      state.rows.splice(idx, 1);
      if (selectedIdx >= state.rows.length) selectedIdx = state.rows.length - 1;
      renderAuditRowsDom();
      recompute(true);
      setStatus('已移除 1 行条目并重算。');
    }
  });

  els.btnAddRow.addEventListener('click', function () {
    if (state.rows.length >= 8) return;
    state.rows.push({ label: '新增条目 ' + (state.rows.length + 1), n: 15, items: 1, meanStr: '4.13', sdStr: '1.06' });
    selectedIdx = state.rows.length - 1;
    renderAuditRowsDom();
    recompute(true);
    setStatus('已新增 1 行核验条目。');
  });

  els.sugList.addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-sug-idx]');
    if (!btn || !lastResult || !lastResult.ok) return;
    var sug = lastResult.suggestions[Number(btn.getAttribute('data-sug-idx'))];
    if (!sug || !sug.patch) return;
    lastUndoSnapshot = Core.cloneInput(state);
    lastUndoLabel = sug.title;
    if (sug.patch.rows) state.rows = Core.cloneInput({ rows: sug.patch.rows }).rows;
    syncInputs();
    recompute(true);
    els.undoText.textContent = '已试改：' + lastUndoLabel;
    els.undoBar.classList.add('show');
    setStatus('已应用试改并重新核验。');
  });

  els.btnUndo.addEventListener('click', function () {
    if (!lastUndoSnapshot) return;
    state = Core.cloneInput(lastUndoSnapshot);
    lastUndoSnapshot = null;
    els.undoBar.classList.remove('show');
    syncInputs();
    recompute(true);
    setStatus('已撤销上次试改，恢复原数据。');
  });

  els.btnReset.addEventListener('click', function () {
    lastUndoSnapshot = null;
    els.undoBar.classList.remove('show');
    state = Core.cloneInput(Core.DEFAULT_INPUT);
    selectedIdx = 1;
    syncInputs();
    recompute(true);
    setStatus('已恢复默认虚构检验单。');
  });

  els.btnImportJson.addEventListener('click', function () {
    els.fileImport.value = '';
    els.fileImport.click();
  });

  els.fileImport.addEventListener('change', function () {
    var f = els.fileImport.files && els.fileImport.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var cand = parsed && parsed.input ? parsed.input : parsed;
        var chk = Core.validateInput(cand);
        if (!chk.ok) {
          setStatus('导入失败：JSON 参数无效（' + chk.errors[0] + '），已保留当前清单。');
          return;
        }
        state = Core.cloneInput(chk.input);
        selectedIdx = 0;
        lastUndoSnapshot = null;
        els.undoBar.classList.remove('show');
        syncInputs();
        recompute(true);
        setStatus('已导入 JSON 备份并重新核验。');
      } catch (e) {
        setStatus('导入失败：文件不是合法的 JSON 格式，已保留当前清单。');
      }
    };
    reader.readAsText(f, 'utf-8');
  });

  els.btnCsv.addEventListener('click', exportCsv);
  els.btnMd.addEventListener('click', exportMd);
  els.btnJson.addEventListener('click', exportJson);
  els.btnPng.addEventListener('click', exportPng);

  var restored = loadLocal();
  syncInputs();
  recompute(false);
  setStatus(restored ? '已从本机浏览器恢复上次保存的均差核验单。' : '当前加载默认虚构 7 点量表示例（4 行典型对照）。');
})();
