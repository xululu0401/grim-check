(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AppCore = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_INPUT = {
    sdType: 'sample',
    rounding: 'either',
    minVal: 1,
    maxVal: 7,
    rows: [
      { label: '对照组满意度（正常）', n: 18, items: 1, meanStr: '4.28', sdStr: '1.13' },
      { label: '实验组满意度（均数落空）', n: 18, items: 1, meanStr: '4.25', sdStr: '1.06' },
      { label: '回访意愿（SD 落空）', n: 12, items: 1, meanStr: '3.50', sdStr: '1.15' },
      { label: '大样本量表（过密不适用）', n: 120, items: 1, meanStr: '4.32', sdStr: '1.21' }
    ]
  };

  var PRESETS = [
    {
      id: 'default_four',
      label: '默认虚构示例（7点量表 · 4种典型情形）',
      note: '虚构示例：同时展示全部通过、GRIM 均数落空、GRIMMER 方差落空与大样本过密不适用',
      input: JSON.parse(JSON.stringify(DEFAULT_INPUT))
    },
    {
      id: 'parity_trap',
      label: '奇偶性陷阱示例（N=12 均3.50 · SD 1.13 撞奇偶）',
      note: '虚构示例：Q=161 会算出 1.13，但因 S=42 为偶数，任何整数平方和必为偶数，故 1.13 算术不可达',
      input: {
        sdType: 'sample', rounding: 'either', minVal: 1, maxVal: 7,
        rows: [
          { label: '偶和奇方陷阱', n: 12, items: 1, meanStr: '3.50', sdStr: '1.13' },
          { label: '最近合法 SD 下邻', n: 12, items: 1, meanStr: '3.50', sdStr: '1.09' },
          { label: '最近合法 SD 上邻', n: 12, items: 1, meanStr: '3.50', sdStr: '1.17' }
        ]
      }
    },
    {
      id: 'likert_5_multi_item',
      label: '5点复合量表示例（3题平均 · 分母3N）',
      note: '虚构示例：3 道 1–5 分题取均值，有效分母扩大为 3×N，均数步长变为 1/(3N)',
      input: {
        sdType: 'sample', rounding: 'either', minVal: 1, maxVal: 5,
        rows: [
          { label: '单题 N=15（落空）', n: 15, items: 1, meanStr: '3.50', sdStr: '' },
          { label: '3题复合 N=15（合法）', n: 15, items: 3, meanStr: '3.49', sdStr: '' },
          { label: '5点单题 SD 越界', n: 10, items: 1, meanStr: '4.50', sdStr: '1.90' }
        ]
      }
    },
    {
      id: 'rounding_compare',
      label: '舍入规则差异示例（4.25 在 N=16/20/24）',
      note: '虚构示例：半入与银行家偶入在 .x5 精确中点处的差异对照',
      input: {
        sdType: 'sample', rounding: 'half_even', minVal: 1, maxVal: 7,
        rows: [
          { label: 'N=8 精确中点 3.125→3.12', n: 8, items: 1, meanStr: '3.12', sdStr: '0.83' },
          { label: 'N=8 若四舍五入 3.125→3.13', n: 8, items: 1, meanStr: '3.13', sdStr: '0.83' },
          { label: 'N=16 精确 4.25', n: 16, items: 1, meanStr: '4.25', sdStr: '1.00' }
        ]
      }
    }
  ];

  function cloneInput(inp) {
    return {
      sdType: inp.sdType,
      rounding: inp.rounding,
      minVal: inp.minVal,
      maxVal: inp.maxVal,
      rows: (inp.rows || []).map(function (r) {
        return {
          label: String(r.label || ''),
          n: r.n,
          items: r.items,
          meanStr: String(r.meanStr == null ? '' : r.meanStr),
          sdStr: String(r.sdStr == null ? '' : r.sdStr)
        };
      })
    };
  }

  function parseDecimalStr(str, allowNeg) {
    var s = String(str == null ? '' : str).trim();
    var re = allowNeg ? /^-?\d+(?:\.\d{1,4})?$/ : /^\d+(?:\.\d{1,4})?$/;
    if (!re.test(s)) return null;
    var neg = s.charAt(0) === '-';
    var body = neg ? s.slice(1) : s;
    var parts = body.split('.');
    var intPart = parts[0];
    var fracPart = parts[1] || '';
    var dp = fracPart.length;
    var scale = Math.pow(10, dp);
    var bigScale = BigInt(scale);
    var bigAbs = BigInt(intPart + fracPart);
    var bigIntVal = neg ? -bigAbs : bigAbs;
    return {
      raw: s,
      dp: dp,
      scale: scale,
      bigScale: bigScale,
      bigIntVal: bigIntVal,
      numVal: Number(s)
    };
  }

  function formatBigScaled(bigVal, dp) {
    var neg = bigVal < 0n;
    var absStr = (neg ? -bigVal : bigVal).toString();
    if (dp === 0) return (neg ? '-' : '') + absStr;
    while (absStr.length <= dp) absStr = '0' + absStr;
    var head = absStr.slice(0, absStr.length - dp);
    var tail = absStr.slice(absStr.length - dp);
    return (neg ? '-' : '') + head + '.' + tail;
  }

  // Exact BigInt rounding of rational (num / den) to dp decimal places (den > 0)
  function roundRationalBig(num, den, dp, mode) {
    var neg = num < 0n;
    var absNum = neg ? -num : num;
    var scale = BigInt(Math.pow(10, dp));
    var scaled = absNum * scale;
    var q = scaled / den;
    var r = scaled % den;
    var twiceR = r * 2n;
    if (mode === 'half_up') {
      if (twiceR >= den) q = q + 1n;
    } else {
      // half_even
      if (twiceR > den) {
        q = q + 1n;
      } else if (twiceR === den && (q % 2n !== 0n)) {
        q = q + 1n;
      }
    }
    return neg ? -q : q;
  }

  function rationalMatchesTarget(num, den, parsed, rounding) {
    if (rounding === 'either') {
      return roundRationalBig(num, den, parsed.dp, 'half_up') === parsed.bigIntVal ||
             roundRationalBig(num, den, parsed.dp, 'half_even') === parsed.bigIntVal;
    }
    return roundRationalBig(num, den, parsed.dp, rounding) === parsed.bigIntVal;
  }

  // Exact BigInt check: does sqrt(varNum / varDen) round to parsed (non-negative) under given rounding?
  // varNum >= 0n, varDen > 0n
  function sqrtRationalMatchesMode(varNum, varDen, parsed, mode) {
    var t = parsed.bigIntVal; // >= 0n
    var twoScale = 2n * parsed.bigScale;
    var twoScaleSq = twoScale * twoScale;
    var lhs = varNum * twoScaleSq;

    // Upper bound U = (2t + 1) / (2 * scale)
    var uNum = 2n * t + 1n;
    var uRhs = varDen * uNum * uNum;
    var upperInclusive = (mode === 'half_even') && (t % 2n === 0n);
    var okUpper = upperInclusive ? (lhs <= uRhs) : (lhs < uRhs);
    if (!okUpper) return false;

    if (t === 0n) {
      return lhs >= 0n;
    }
    // Lower bound L = (2t - 1) / (2 * scale)
    var lNum = 2n * t - 1n;
    var lRhs = varDen * lNum * lNum;
    var lowerInclusive = (mode === 'half_up') || (t % 2n === 0n);
    return lowerInclusive ? (lhs >= lRhs) : (lhs > lRhs);
  }

  function sqrtRationalMatchesTarget(varNum, varDen, parsed, rounding) {
    if (varNum < 0n) return false;
    if (rounding === 'either') {
      return sqrtRationalMatchesMode(varNum, varDen, parsed, 'half_up') ||
             sqrtRationalMatchesMode(varNum, varDen, parsed, 'half_even');
    }
    return sqrtRationalMatchesMode(varNum, varDen, parsed, rounding);
  }

  function validateInput(raw) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, errors: ['输入对象为空或格式不正确'] };
    }
    var errors = [];
    if (raw.sdType !== 'sample' && raw.sdType !== 'population') {
      errors.push('标准差口径必须是 sample (N−1) 或 population (N)');
    }
    if (raw.rounding !== 'half_up' && raw.rounding !== 'half_even' && raw.rounding !== 'either') {
      errors.push('舍入口径必须是 half_up、half_even 或 either');
    }
    var minVal = Number(raw.minVal);
    var maxVal = Number(raw.maxVal);
    if (!Number.isInteger(minVal) || minVal < -100 || minVal > 1000) {
      errors.push('量表下界须为 -100 到 1,000 的整数');
    }
    if (!Number.isInteger(maxVal) || maxVal < -100 || maxVal > 1000) {
      errors.push('量表上界须为 -100 到 1,000 的整数');
    }
    if (Number.isInteger(minVal) && Number.isInteger(maxVal) && minVal >= maxVal) {
      errors.push('量表上界必须严格大于下界');
    }

    if (!Array.isArray(raw.rows) || raw.rows.length < 1 || raw.rows.length > 8) {
      errors.push('核验清单需包含 1 到 8 行条目');
    } else {
      raw.rows.forEach(function (r, idx) {
        var prefix = '第 ' + (idx + 1) + ' 行：';
        var label = String((r && r.label) || '').trim();
        if (!label || label.length > 24) {
          errors.push(prefix + '条目名称需为 1–24 字');
        }
        var n = Number(r && r.n);
        if (!Number.isInteger(n) || n < 2 || n > 500) {
          errors.push(prefix + '样本量 N 须为 2 到 500 的整数');
        }
        var items = Number(r && r.items);
        if (!Number.isInteger(items) || items < 1 || items > 20) {
          errors.push(prefix + '题项数须为 1 到 20 的整数');
        }
        var pm = parseDecimalStr(r && r.meanStr, true);
        if (!pm) {
          errors.push(prefix + '报告均数格式无效（需为数字，最多 4 位小数）');
        }
        var sdRaw = String((r && r.sdStr) == null ? '' : r.sdStr).trim();
        if (sdRaw !== '') {
          var ps = parseDecimalStr(sdRaw, false);
          if (!ps) {
            errors.push(prefix + '报告标准差格式无效（需为非负数字，最多 4 位小数，或留空）');
          }
        }
      });
    }

    if (errors.length > 0) {
      return { ok: false, errors: errors };
    }
    return {
      ok: true,
      errors: [],
      input: {
        sdType: raw.sdType,
        rounding: raw.rounding,
        minVal: minVal,
        maxVal: maxVal,
        rows: raw.rows.map(function (r) {
          return {
            label: String(r.label).trim(),
            n: Number(r.n),
            items: Number(r.items),
            meanStr: String(r.meanStr).trim(),
            sdStr: String(r.sdStr == null ? '' : r.sdStr).trim()
          };
        })
      }
    };
  }

  // Exact min & max sum of squares for n integers in [minVal, maxVal] with sum S
  function sumSquaresBounds(n, S, minVal, maxVal) {
    var q = Math.floor(S / n);
    var r = S - q * n; // 0 <= r < n
    var qMin = BigInt(r) * BigInt(q + 1) * BigInt(q + 1) + BigInt(n - r) * BigInt(q) * BigInt(q);

    var span = maxVal - minVal;
    var excess = S - n * minVal;
    var kMax = Math.floor(excess / span);
    var rem = excess - kMax * span;
    var qMax;
    if (rem === 0) {
      qMax = BigInt(kMax) * BigInt(maxVal) * BigInt(maxVal) + BigInt(n - kMax) * BigInt(minVal) * BigInt(minVal);
    } else {
      var mid = minVal + rem;
      qMax = BigInt(kMax) * BigInt(maxVal) * BigInt(maxVal) + BigInt(mid) * BigInt(mid) + BigInt(n - kMax - 1) * BigInt(minVal) * BigInt(minVal);
    }
    return { qMin: qMin, qMax: qMax };
  }

  function evaluateRow(row, globalCfg) {
    var n = row.n;
    var items = row.items;
    var D = n * items;
    var bigD = BigInt(D);
    var pm = parseDecimalStr(row.meanStr, true);
    var minVal = globalCfg.minVal;
    var maxVal = globalCfg.maxVal;
    var rounding = globalCfg.rounding;
    var sdType = globalCfg.sdType;

    // Check scale bounds first
    var outOfRange = pm.numVal < minVal - 1e-9 || pm.numVal > maxVal + 1e-9;

    // Granularity applicability: D < 10^dp
    var grimApplicable = D < pm.scale;

    // Enumerate candidate integer sums S near pm.numVal * D within [D*minVal, D*maxVal]
    var sMinAllowed = D * minVal;
    var sMaxAllowed = D * maxVal;
    var centerS = Math.round(pm.numVal * D);
    var scanMin = Math.max(sMinAllowed, centerS - 4);
    var scanMax = Math.min(sMaxAllowed, centerS + 4);

    var validSums = [];
    var neighborGrid = [];
    var nearestMeanStr = null;
    var nearestMeanDist = Infinity;
    var nearestSum = null;

    if (!outOfRange) {
      for (var s = scanMin; s <= scanMax; s++) {
        var bigS = BigInt(s);
        var exactMean = s / D;
        var matched = rationalMatchesTarget(bigS, bigD, pm, rounding);
        var dispRounded = formatBigScaled(roundRationalBig(bigS, bigD, pm.dp, rounding === 'half_even' ? 'half_even' : 'half_up'), pm.dp);
        if (matched) validSums.push(s);
        var dist = Math.abs(exactMean - pm.numVal);
        if (dist < nearestMeanDist - 1e-12) {
          nearestMeanDist = dist;
          nearestMeanStr = dispRounded;
          nearestSum = s;
        }
        if (Math.abs(s - centerS) <= 3) {
          neighborGrid.push({
            sum: s,
            exactMean: exactMean,
            roundedStr: dispRounded,
            matched: matched
          });
        }
      }
    }

    var grimStatus; // 'pass' | 'fail' | 'not_applicable' | 'out_of_range'
    var grimReason;
    if (outOfRange) {
      grimStatus = 'out_of_range';
      grimReason = '报告均数 ' + row.meanStr + ' 超出量表刻度 [' + minVal + ', ' + maxVal + ']';
    } else if (!grimApplicable) {
      grimStatus = validSums.length > 0 ? 'not_applicable' : 'fail';
      grimReason = '有效分母 D=' + D + ' ≥ 10^' + pm.dp + '，相邻网格步长 ' + (1 / D).toFixed(4) + ' 小于显示精度，GRIM 不具判别力';
    } else if (validSums.length > 0) {
      grimStatus = 'pass';
      grimReason = '命中合法整数和 S=' + validSums.join(' / ') + '（对应均数 ' + (validSums[0] / D).toFixed(4) + '）';
    } else {
      grimStatus = 'fail';
      grimReason = '在分母 D=' + D + ' 下无任何整数总和能舍入到 ' + row.meanStr + '（最近可行均数 ' + nearestMeanStr + '，S=' + nearestSum + '）';
    }

    // Find nearest alternative sample size N where meanStr IS GRIM-valid (useful diagnostic!)
    var suggestedN = null;
    if (grimStatus === 'fail') {
      for (var delta = 1; delta <= 10; delta++) {
        var cands = [n - delta, n + delta];
        for (var ci = 0; ci < cands.length; ci++) {
          var cn = cands[ci];
          if (cn < 2 || cn > 500) continue;
          var cD = cn * items;
          if (cD >= pm.scale) continue;
          var cCenter = Math.round(pm.numVal * cD);
          var hit = false;
          for (var cs = Math.max(cD * minVal, cCenter - 2); cs <= Math.min(cD * maxVal, cCenter + 2); cs++) {
            if (rationalMatchesTarget(BigInt(cs), BigInt(cD), pm, rounding)) { hit = true; break; }
          }
          if (hit) { suggestedN = cn; break; }
        }
        if (suggestedN !== null) break;
      }
    }

    // GRIMMER SD verification
    var ps = row.sdStr ? parseDecimalStr(row.sdStr, false) : null;
    var grimmerStatus = 'skipped'; // 'skipped' | 'pass' | 'fail' | 'not_applicable' | 'out_of_range'
    var grimmerReason = '未填写标准差，跳过 GRIMMER 检验';
    var nearestSdStr = null;
    var parityOnlyFail = false;
    var grimmerDetail = null;

    if (ps) {
      if (outOfRange || grimStatus === 'fail') {
        grimmerStatus = 'skipped';
        grimmerReason = '均数未通过 GRIM，暂不做标准差 GRIMMER 检验';
      } else if (items !== 1) {
        grimmerStatus = 'not_applicable';
        grimmerReason = '复合题项（items=' + items + '）的方差结构依赖逐题相关性，GRIMMER 仅适用单题整数刻度（items=1）';
      } else if (n > 100 || ps.dp > 3) {
        grimmerStatus = 'not_applicable';
        grimmerReason = '样本量 N=' + n + ' 或小数位 ' + ps.dp + ' 超出快速离散方差筛查区（N≤100 且 ≤3 位小数）';
      } else {
        // Run exact BigInt GRIMMER across all validSums
        var denom = sdType === 'sample' ? (n - 1) : n;
        var bigN = BigInt(n);
        var bigDen = bigN * BigInt(denom); // var = (n*Q - S^2) / (n * denom)
        var validQs = [];
        var oddParityHitWithoutParity = false;
        var sdMinOverall = Infinity;
        var sdMaxOverall = -Infinity;
        var bestSdDist = Infinity;
        var bestSdVal = null;
        var sdSamplePoints = [];

        validSums.forEach(function (s) {
          var bigS = BigInt(s);
          var bigSSq = bigS * bigS;
          var bounds = sumSquaresBounds(n, s, minVal, maxVal);
          var minVar = Number(bigN * bounds.qMin - bigSSq) / (n * denom);
          var maxVar = Number(bigN * bounds.qMax - bigSSq) / (n * denom);
          var sMinSd = Math.sqrt(Math.max(0, minVar));
          var sMaxSd = Math.sqrt(Math.max(0, maxVar));
          if (sMinSd < sdMinOverall) sdMinOverall = sMinSd;
          if (sMaxSd > sdMaxOverall) sdMaxOverall = sMaxSd;

          // Estimate Q interval around reported SD
          var sdLo = Math.max(0, ps.numVal - 0.6 / ps.scale);
          var sdHi = ps.numVal + 0.6 / ps.scale;
          var qLoNum = Math.floor((sdLo * sdLo * denom) + (s * s / n)) - 3;
          var qHiNum = Math.ceil((sdHi * sdHi * denom) + (s * s / n)) + 3;
          var qStart = BigInt(qLoNum) < bounds.qMin ? bounds.qMin : BigInt(qLoNum);
          var qEnd = BigInt(qHiNum) > bounds.qMax ? bounds.qMax : BigInt(qHiNum);

          // Check all integers in [qStart, qEnd] (plus boundary qMin/qMax for nearest SD)
          var parityTarget = ((bigS % 2n) + 2n) % 2n;
          var scanCap = qStart + 4000n;
          var qLimit = qEnd > scanCap ? scanCap : qEnd;
          for (var q = qStart; q <= qLimit; q = q + 1n) {
            var varNum = bigN * q - bigSSq;
            if (varNum < 0n) continue;
            var matchesSd = sqrtRationalMatchesTarget(varNum, bigDen, ps, rounding);
            var qParity = ((q % 2n) + 2n) % 2n;
            if (qParity === parityTarget) {
              var sdFloat = Math.sqrt(Number(varNum) / Number(bigDen));
              var dSd = Math.abs(sdFloat - ps.numVal);
              if (dSd < bestSdDist) {
                bestSdDist = dSd;
                bestSdVal = sdFloat;
              }
              if (sdSamplePoints.length < 16) {
                sdSamplePoints.push({ q: Number(q), sd: sdFloat, matched: matchesSd });
              }
              if (matchesSd) {
                validQs.push({ sum: s, q: Number(q), sd: sdFloat });
              }
            } else if (matchesSd) {
              oddParityHitWithoutParity = true;
            }
          }
          // Also check bounds.qMin and bounds.qMax for nearest SD if target SD is way outside range
          [bounds.qMin, bounds.qMax].forEach(function (bq) {
            var vNum = bigN * bq - bigSSq;
            if (vNum >= 0n) {
              var sf = Math.sqrt(Number(vNum) / Number(bigDen));
              var dd = Math.abs(sf - ps.numVal);
              if (dd < bestSdDist) {
                bestSdDist = dd;
                bestSdVal = sf;
              }
            }
          });
        });

        nearestSdStr = bestSdVal !== null ? bestSdVal.toFixed(ps.dp) : null;
        grimmerDetail = {
          sdMinAllowed: sdMinOverall,
          sdMaxAllowed: sdMaxOverall,
          validQCount: validQs.length,
          firstValidQ: validQs.length > 0 ? validQs[0] : null,
          samplePoints: sdSamplePoints
        };

        if (ps.numVal > sdMaxOverall + 0.5 / ps.scale + 1e-9 || ps.numVal < sdMinOverall - 0.5 / ps.scale - 1e-9) {
          grimmerStatus = 'out_of_range';
          grimmerReason = '标准差 ' + row.sdStr + ' 超出 [' + minVal + ', ' + maxVal + '] 刻度下理论极值区间 [' + sdMinOverall.toFixed(ps.dp) + ', ' + sdMaxOverall.toFixed(ps.dp) + ']';
        } else if (validQs.length > 0) {
          grimmerStatus = 'pass';
          grimmerReason = '存在满足奇偶性与边界的整数平方和 Q=' + validQs[0].q + '（精确 SD=' + validQs[0].sd.toFixed(4) + '）';
        } else {
          grimmerStatus = 'fail';
          parityOnlyFail = oddParityHitWithoutParity;
          grimmerReason = oddParityHitWithoutParity
            ? '撞上整数奇偶性约束（Σx² 与 Σx 奇偶必须相同）：忽略奇偶看似可行，但合法奇偶的最近 SD 为 ' + nearestSdStr
            : '在合法整数平方和网格上无解（最近可行 SD 为 ' + nearestSdStr + '）';
        }
      }
    }

    // Combined row verdict
    var rowStatus; // 'pass' | 'fail_grim' | 'fail_grimmer' | 'not_applicable'
    var tone;
    var badgeText;
    if (grimStatus === 'fail' || grimStatus === 'out_of_range') {
      rowStatus = 'fail_grim';
      tone = 'danger';
      badgeText = grimStatus === 'out_of_range' ? '均数越界' : 'GRIM 不通过';
    } else if (grimmerStatus === 'fail' || grimmerStatus === 'out_of_range') {
      rowStatus = 'fail_grimmer';
      tone = 'danger';
      badgeText = grimmerStatus === 'out_of_range' ? 'SD 越界' : 'GRIMMER 不通过';
    } else if (grimStatus === 'not_applicable') {
      rowStatus = 'not_applicable';
      tone = 'muted';
      badgeText = '颗粒度过密';
    } else {
      rowStatus = 'pass';
      tone = 'safe';
      badgeText = grimmerStatus === 'pass' ? '均差均通过' : 'GRIM 通过';
    }

    return {
      label: row.label,
      n: n,
      items: items,
      effectiveDenom: D,
      meanStr: row.meanStr,
      meanDp: pm.dp,
      sdStr: row.sdStr,
      grimApplicable: grimApplicable,
      grimStatus: grimStatus,
      grimReason: grimReason,
      validSums: validSums,
      nearestMeanStr: nearestMeanStr,
      suggestedN: suggestedN,
      neighborGrid: neighborGrid,
      grimmerStatus: grimmerStatus,
      grimmerReason: grimmerReason,
      nearestSdStr: nearestSdStr,
      parityOnlyFail: parityOnlyFail,
      grimmerDetail: grimmerDetail,
      rowStatus: rowStatus,
      tone: tone,
      badgeText: badgeText
    };
  }

  function buildSuggestions(inp, rowResults) {
    var list = [];
    for (var i = 0; i < rowResults.length; i++) {
      var r = rowResults[i];
      if (r.grimStatus === 'fail' && r.nearestMeanStr) {
        var patchRows1 = cloneInput(inp).rows;
        patchRows1[i].meanStr = r.nearestMeanStr;
        list.push({
          id: 'fix_mean_' + i,
          title: '修正「' + r.label + '」均数为最近可行值 ' + r.nearestMeanStr,
          summary: '原报告 ' + r.meanStr + ' 在 D=' + r.effectiveDenom + ' 下无整数总和对应；改为最近网格点 ' + r.nearestMeanStr + ' 后可通过 GRIM 核验。',
          patch: { rows: patchRows1 }
        });
        if (r.suggestedN !== null) {
          var patchRowsN = cloneInput(inp).rows;
          patchRowsN[i].n = r.suggestedN;
          list.push({
            id: 'fix_n_' + i,
            title: '假设「' + r.label + '」实际有效样本量 N=' + r.suggestedN + '（排查漏记缺失值）',
            summary: '若报告均数 ' + r.meanStr + ' 准确，则可能是剔除缺失值后忘记更新样本量；当 N=' + r.suggestedN + ' 时该均数算术成立。',
            patch: { rows: patchRowsN }
          });
        }
      } else if ((r.grimmerStatus === 'fail' || r.grimmerStatus === 'out_of_range') && r.nearestSdStr) {
        var patchRowsSd = cloneInput(inp).rows;
        patchRowsSd[i].sdStr = r.nearestSdStr;
        list.push({
          id: 'fix_sd_' + i,
          title: '修正「' + r.label + '」标准差为最近可行值 ' + r.nearestSdStr,
          summary: '在 N=' + r.n + '、均数 ' + r.meanStr + ' 下，' + r.sdStr + ' 无法由合法整数平方和产生；最近合法标准差为 ' + r.nearestSdStr + '。',
          patch: { rows: patchRowsSd }
        });
      }
      if (list.length >= 4) break;
    }
    return list;
  }

  function analyze(rawInput) {
    var val = validateInput(rawInput);
    if (!val.ok) {
      return { ok: false, errors: val.errors };
    }
    var inp = val.input;
    var rowResults = inp.rows.map(function (r) { return evaluateRow(r, inp); });

    var passCount = 0, failGrimCount = 0, failGrimmerCount = 0, naCount = 0;
    rowResults.forEach(function (r) {
      if (r.rowStatus === 'pass') passCount++;
      else if (r.rowStatus === 'fail_grim') failGrimCount++;
      else if (r.rowStatus === 'fail_grimmer') failGrimmerCount++;
      else naCount++;
    });

    var failTotal = failGrimCount + failGrimmerCount;
    var overallTone;
    var overallTitle;
    if (failTotal > 0) {
      overallTone = 'danger';
      overallTitle = '发现 ' + failTotal + ' 项算术不可达（GRIM ' + failGrimCount + ' 项 · GRIMMER ' + failGrimmerCount + ' 项），请核对原始数据或排版';
    } else if (passCount === 0 && naCount > 0) {
      overallTone = 'warn';
      overallTitle = '全部 ' + naCount + ' 项均因颗粒度过密不具 GRIM 判别力（样本量过大或小数位过少）';
    } else {
      overallTone = 'safe';
      overallTitle = '可检项全部通过整数离散核验（通过 ' + passCount + ' 项' + (naCount > 0 ? ('，过密不适用 ' + naCount + ' 项') : '') + '）';
    }

    var suggestions = buildSuggestions(inp, rowResults);

    return {
      ok: true,
      input: inp,
      rows: rowResults,
      summary: {
        total: rowResults.length,
        passCount: passCount,
        failGrimCount: failGrimCount,
        failGrimmerCount: failGrimmerCount,
        naCount: naCount,
        overallTone: overallTone,
        overallTitle: overallTitle
      },
      suggestions: suggestions
    };
  }

  return {
    DEFAULT_INPUT: DEFAULT_INPUT,
    PRESETS: PRESETS,
    cloneInput: cloneInput,
    parseDecimalStr: parseDecimalStr,
    roundRationalBig: roundRationalBig,
    sumSquaresBounds: sumSquaresBounds,
    validateInput: validateInput,
    evaluateRow: evaluateRow,
    analyze: analyze
  };
}));
