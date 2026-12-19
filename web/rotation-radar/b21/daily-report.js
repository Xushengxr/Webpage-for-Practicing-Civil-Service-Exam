/* Full-Dimension Automated Market Verdict, 5D Panoramic Research Report & Forward Reasoning Engine */
(() => {
  const $ = id => document.getElementById(id);
  const SH = 'sh000001', SZ = 'sz399001', CHI = 'sz399006', DIV = 'sh000922';
  const HS300 = 'sh000300', STAR50 = 'sh000688', CSI500 = 'sh000905', CSI1000 = 'sh000852';
  const ETF_CHI = 'sz159915', ETF_DIV = 'sh510880', HSTECH = 'hkHSTECH';
  const SECTORS = ['sh000931', 'sh000932', 'sh000933', 'sh000934', 'sh000935', 'sh000936', 'sh000928', 'sh000930'];
  const CHI_WEIGHTS = ['sz300750', 'sz300308', 'sz300502', 'sz300760', 'sz300124', 'sz300059'];
  const DIV_WEIGHTS = ['sh600900', 'sh601088', 'sh601398', 'sh601857', 'sh601006', 'sh601225'];
  const HK_WEIGHTS = ['hk00700', 'hk00981', 'hk03690', 'hk01810'];
  const ETF_LABELS = ['创业板 ETF 159915', '上证红利 ETF 510880'];
  const IDX_LABELS = ['创业板指 (399006)', '中证红利 (000922)'];

  const fmt = (n, d = 2) => Number.isFinite(n)
    ? n.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
  const pct = (n, d = 2) => Number.isFinite(n) ? `${fmt(n * 100, d)}%` : '—';
  const signed = (n, d = 2) => Number.isFinite(n) ? `${n > 0 ? '+' : ''}${pct(n, d)}` : '—';
  const tone = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  let currentTab = 'panoramic';
  let currentReport = null;
  let simState = { chiPct: 0, divPct: 0, isMonthEnd: false };

  function getTotals(report) {
    const rows = report?.rows || {};
    const parts = [SH, SZ].map(c => report?.breadth?.[c]).filter(Boolean);
    const counts = parts.length === 2 ? parts[0].map((n, i) => n + parts[1][i]) : null;
    const shAmt = rows[SH]?.amount, szAmt = rows[SZ]?.amount;
    const turnover = shAmt > 0 && szAmt > 0 ? shAmt + szAmt : (report?.prior_amount || null);
    return { counts, turnover };
  }

  function formatWeightDrivers(rows, codes, fallbackDesc) {
    const valid = codes.map(c => rows[c]).filter(r => r && Number.isFinite(r.change));
    if (!valid.length) return fallbackDesc;
    const sorted = [...valid].sort((a, b) => b.change - a.change);
    const top = sorted.slice(0, 3).map(r => `<b>${esc(r.name)}(<span class="${tone(r.change)}">${signed(r.change)}</span>)</b>`);
    const lag = sorted.slice(-2).reverse().map(r => `${esc(r.name)}(<span class="${tone(r.change)}">${signed(r.change)}</span>)`);
    return `核心样本中 ${top.join('、')} 表现居前${lag.length ? `，${lag.join('、')} 相对偏弱` : ''}`;
  }

  function buildFallbackFlashes(report, ctx) {
    const day = (report?.day || '今日').slice(5);
    const tm = (report?.time || '15:00').slice(0, 5);
    const items = [];
    if (ctx.turnover) {
      items.push({
        time: `${day} ${tm}`,
        digest: `【两市量能与广度跟踪】沪深两市成交额折合约 ${fmt(ctx.turnover / 1e12, 2)} 万亿元${ctx.counts ? `，全市场上涨 ${ctx.counts[0]} 家、下跌 ${ctx.counts[2]} 家` : ''}，存量与增量资金围绕低估值高股息及科技硬件主线分化换手。`,
      });
    }
    items.push({
      time: `${day} ${tm}`,
      digest: `【H_BEST 比值走廊监测】创业板指 ÷ 中证红利最新比值 R = ${fmt(ctx.liveR, 4)}，处于 0.325–0.650 战略延续走廊内（距0.325下界差 ${fmt((ctx.liveR ?? 0.45) - 0.325, 4)}，距0.650上界差 ${fmt(0.650 - (ctx.liveR ?? 0.45), 4)}）。`,
    });
    items.push({
      time: `${day} 09:30`,
      digest: `【红利长钱制度底座】新“国九条”分红硬约束叠加央国企市值管理考核、互换便利（SFISF）与回购增持再贷款工具，持续为高股息央国企提供低成本长期配置买盘。`,
    });
    items.push({
      time: `${day} 09:15`,
      digest: `【波动率风控监测】当前策略持仓方向（${IDX_LABELS[ctx.dir]}）20日年化波动率分位为 ${pct(ctx.heldRank, 1)}（风控阈值 99.0%），模型风控倍率为 ${pct(ctx.cap, 0)}，目标总敞口 ${pct(ctx.targetExp, 0)}。`,
    });
    return items.slice(0, 4);
  }

  function analyzeContext(report) {
    const rows = report?.rows || {};
    const sh = rows[SH], chi = rows[CHI], div = rows[DIV], hs300 = rows[HS300], star = rows[STAR50], hstech = rows[HSTECH];
    const etfChi = rows[ETF_CHI], etfDiv = rows[ETF_DIV];
    const { counts, turnover } = getTotals(report);
    const model = report?.model?.strategy === 'H_best' ? report.model : null;
    const activeCtx = model?.preview || model;
    const state = activeCtx?.state || { direction: 1, cap: 1.0, cooldown: 0, anchor: 5581.57, sold: 0, invested: true, pending: 0 };
    const dir = state.direction; // 0: 159915, 1: 510880
    const cap = state.cap ?? 1.0;
    const invested = state.invested ?? true;
    const targetExp = cap * (invested ? 1 : 0.5);
    const liveR = chi && div ? chi.bar[1] / div.bar[1] : (model?.ratio ?? null);
    const confirmedR = model?.ratio ?? liveR;

    const chiRisk = activeCtx?.risk?.[0] || model?.risk?.[0] || { vol: null, rank: null };
    const divRisk = activeCtx?.risk?.[1] || model?.risk?.[1] || { vol: null, rank: null };
    const heldRisk = dir === 0 ? chiRisk : divRisk;
    const otherRisk = dir === 0 ? divRisk : chiRisk;

    const industries = SECTORS.map(s => rows[s]).filter(Boolean).sort((a, b) => b.change - a.change);
    const topSectors = industries.slice(0, 3);
    const bottomSectors = industries.slice(-2).reverse();

    // Dynamic Valuation Proxies scaled smoothly to current index levels
    const chiClose = chi?.bar?.[1] || 2469;
    const divClose = div?.bar?.[1] || 5494;
    const hsClose = hstech?.bar?.[1] || 3515;
    const chiPe = 25.2 * (chiClose / 2485);
    const divPe = 7.3 * (divClose / 5468);
    const divYield = 4.49 * (5468 / divClose);
    const bondYield = 1.62;
    const spreadBp = Math.round((divYield - bondYield) * 100);
    const hsPe = 18.9 * (hsClose / 3513);

    // Exact Trigger Threshold Points
    const chiTriggerLow = divClose * 0.325;   // R < 0.325 -> switch to 159915
    const chiTriggerHigh = divClose * 0.650;  // R > 0.650 -> switch to 510880
    const divTriggerHigh = chiClose / 0.325;
    const divTriggerLow = chiClose / 0.650;
    const anchor = state.anchor || (dir === 1 ? 5581.57 : chiClose);
    const swingTpPoint = anchor * 1.17;
    const heldClose = dir === 0 ? chiClose : divClose;
    const distToTp = swingTpPoint / heldClose - 1;

    // Synthesize Auto-Verdict Headline
    let verdictBadge = '⚖️ 结构分化震荡整固 · 严守月末比值纪律';
    let verdictTone = 'normal';
    let verdictSummary = '';

    const chiChg = chi?.change ?? 0;
    const divChg = div?.change ?? 0;
    const diff = chiChg - divChg;

    if (heldRisk.rank != null && heldRisk.rank >= 0.99) {
      verdictBadge = '🚨 波动分位触发99%警戒 · 执行25%风控降仓保护';
      verdictTone = 'action';
      verdictSummary = `当前持仓方向 ${IDX_LABELS[dir]} 20日年化波动率升至 ${pct(heldRisk.vol, 1)}（近500日分位 ${pct(heldRisk.rank, 1)} ≥ 99%），模型启动 45 交易日风控保护，总敞口上限收缩至 ${pct(targetExp, 1)}。`;
    } else if (liveR != null && (liveR < 0.325 || liveR > 0.650)) {
      const targetName = liveR < 0.325 ? ETF_LABELS[0] : ETF_LABELS[1];
      verdictBadge = `🎯 比值越过轮动阈值 (${fmt(liveR, 4)}) · 关注月末收盘确认`;
      verdictTone = 'warn';
      verdictSummary = `当前即时比值 R = ${fmt(liveR, 4)} 已越过 ${liveR < 0.325 ? '0.325 下界' : '0.650 上界'}；若本月最后一个交易日确认收盘仍在此区域，次月首日开盘将切换目标至 ${targetName}。月内交易日保持现有仓位不动。`;
    } else if (otherRisk.rank != null && otherRisk.rank >= 0.98 && dir === 1) {
      verdictBadge = '🛡️ 成长端高波宽幅震荡 · 红利满仓稳守低波票息';
      verdictTone = 'normal';
      verdictSummary = `当日指数呈结构性博弈（创业板 ${signed(chiChg)} / 中证红利 ${signed(divChg)}${hstech ? ` / 恒科参考 ${signed(hstech.change)}` : ''}）。创业板20日波动分位高达 ${pct(otherRisk.rank, 1)}，而当前主仓中证红利波动分位仅 ${pct(heldRisk.rank, 1)}，R = ${fmt(liveR, 4)} 稳处 0.325–0.650 走廊，继续 100% 锁仓 510880 规避高波损耗。`;
    } else if (Math.abs(diff) >= 0.012) {
      verdictBadge = diff > 0 ? '🔥 成长弹性阶段活跃 · 走廊内锁仓不追高' : '🛡️ 高股息防御韧性凸显 · 红利底仓稳健领跑';
      verdictSummary = `当日盘面风格剪刀差达 ${fmt(Math.abs(diff) * 100, 2)} 个百分点（创业板 ${signed(chiChg)} vs 中证红利 ${signed(divChg)}）。即时比值 R = ${fmt(liveR, 4)} 仍位于 0.325–0.650 延续区间，严守月末收盘比值纪律耐心锁仓 ${ETF_LABELS[dir]}。`;
    } else {
      verdictSummary = `当日核心指数呈窄幅分化整固（创业板 ${signed(chiChg)} / 中证红利 ${signed(divChg)}${hstech ? ` / 恒科参考 ${signed(hstech.change)}` : ''}），两市资金围绕主线轮动换手，比值 R = ${fmt(liveR, 4)} 处于走廊中枢，按 H_BEST 纪律持有 ${ETF_LABELS[dir]}（目标敞口 ${pct(targetExp, 0)}）。`;
    }

    return {
      rows, sh, chi, div, hs300, star, hstech, etfChi, etfDiv,
      counts, turnover, model, state, dir, cap, invested, targetExp,
      liveR, confirmedR, chiRisk, divRisk, heldRisk, otherRisk,
      heldRank: heldRisk.rank,
      topSectors, bottomSectors, industries,
      chiClose, divClose, hsClose, chiPe, divPe, divYield, bondYield, spreadBp, hsPe,
      chiTriggerLow, chiTriggerHigh, divTriggerHigh, divTriggerLow,
      anchor, swingTpPoint, heldClose, distToTp,
      verdictBadge, verdictTone, verdictSummary,
    };
  }

  function renderHeaderAndFlash(report, ctx) {
    const genStamp = (report?.checked || '').slice(5, 19).replace('T', ' ') || '实时计算';
    const shStr = ctx.sh ? `上证 <b>${fmt(ctx.sh.bar[1])}</b> (<span class="${tone(ctx.sh.change)}">${signed(ctx.sh.change)}</span>)` : '上证 —';
    const turnStr = ctx.turnover ? `两市成交约 <b>${fmt(ctx.turnover / 1e12, 2)} 万亿</b>` : '成交额统计中';
    const rStr = ctx.liveR != null ? `创÷红比值 <b>R = ${fmt(ctx.liveR, 4)}</b>` : '';
    const srcLabel = report?.offline ? '离线快照回看' : report?.source === 'snapshot' ? 'GitHub云端快照已同步' : '直连实时研报已同步';

    $('intelMetaLine').innerHTML = `☁️ ${srcLabel}（交易日 <b>${esc(report?.day || '—')}</b> · 生成于 ${esc(genStamp)} · 盘中自动重算 / 15:05收盘归档） | ${shStr} | ${turnStr}${rStr ? ` | ${rStr}` : ''}`;

    const pill = $('intelLivePill');
    const pillTxt = $('intelLiveText');
    if (pill && pillTxt) {
      const state = report?.offline || report?.stale ? 'alert' : report?.closed ? 'close' : 'live';
      pill.dataset.state = state;
      if (report?.offline) pillTxt.textContent = `离线快照 · ${report?.day || '待连接'}`;
      else if (report?.closed) pillTxt.textContent = `收盘已确认 · ${report.day} ${report.time || '15:00:00'}`;
      else pillTxt.textContent = `${report?.phase === '盘中' ? '盘中实时跳动' : (report?.phase || '实时监测')} · ${report?.time || genStamp.slice(-8)}`;
    }

    const banner = $('intelVerdictBanner');
    if (banner) {
      banner.dataset.tone = ctx.verdictTone;
      banner.innerHTML = `<span class="verdict-badge">${ctx.verdictBadge}</span><span class="verdict-text">${ctx.verdictSummary}</span>`;
    }

    // Breadth & Capital Header
    const [up, flat, down] = ctx.counts || [];
    const breadthHtml = ctx.counts
      ? `涨跌家数 <b class="pos">${fmt(up, 0)}涨</b> / <b>${fmt(flat, 0)}平</b> / <b class="neg">${fmt(down, 0)}跌</b>`
      : `涨跌家数 <span class="quiet">盘后/快照待同步</span>`;
    const etfAmtHtml = `策略ETF交投：<b>159915(${ctx.etfChi?.amount ? fmt(ctx.etfChi.amount / 1e8, 1) + '亿' : '—'})</b> / <b>510880(${ctx.etfDiv?.amount ? fmt(ctx.etfDiv.amount / 1e8, 1) + '亿' : '—'})</b>`;
    const leadHtml = ctx.topSectors.length
      ? `领涨方向：${ctx.topSectors.map(s => `<b>${esc(s.name)}(<span class="${tone(s.change)}">${signed(s.change)}</span>)</b>`).join('、')}`
      : '';
    const hkHtml = ctx.hstech
      ? `跨市场参考：<b>恒生科技(<span class="${tone(ctx.hstech.change)}">${signed(ctx.hstech.change)}</span>)</b>`
      : '';

    $('intelBreadthHeader').innerHTML = [
      `<span>📊 <b>当日广度与资金：</b>${breadthHtml}</span>`,
      `<span>${etfAmtHtml}</span>`,
      leadHtml ? `<span>${leadHtml}</span>` : '',
      hkHtml ? `<span>${hkHtml}</span>` : '',
    ].filter(Boolean).join('');

    const flashes = (report?.flashes?.length ? report.flashes : buildFallbackFlashes(report, ctx)).slice(0, 4);
    $('intelNewsGrid').innerHTML = flashes.map(item => `
      <div class="news-flash-item">
        <span class="news-time-tag">${esc(item.time || report?.day?.slice(5) || '快讯')}</span>
        <span class="news-flash-text">${esc(item.digest)}</span>
      </div>
    `).join('');
  }

  function renderPanoramicTab(report, ctx) {
    const dayLabel = report?.day || '最新交易日';
    const modeTag = report?.closed ? '收盘复盘' : '实时复盘';
    const topFlash = report?.flashes?.[0]?.digest || '宏观政策延续稳增长扩内需与资本市场投融资综合改革基调';

    // Row 1: 当日盘面与权重驱动
    const chiTape = ctx.chi
      ? `【${dayLabel} ${modeTag}】创业板指报 <b>${fmt(ctx.chi.bar[1])} (<span class="${tone(ctx.chi.change)}">${signed(ctx.chi.change)}</span>)</b>，日内波动 ${fmt(ctx.chi.bar[3])}～${fmt(ctx.chi.bar[2])}${ctx.star ? `，科创50同步录得 <span class="${tone(ctx.star.change)}">${signed(ctx.star.change)}</span>` : ''}。${formatWeightDrivers(ctx.rows, CHI_WEIGHTS, '算力光模块、新能源锂电与医疗器械龙头呈结构性轮动')}；对应交易标的 <b>159915</b> 报 ${ctx.etfChi ? `${fmt(ctx.etfChi.bar[1], 3)} (${signed(ctx.etfChi.change)})` : '待更新'}。`
      : '等待创业板指同日行情数据。';

    const divTape = ctx.div
      ? `【${dayLabel} ${modeTag}】中证红利报 <b>${fmt(ctx.div.bar[1])} (<span class="${tone(ctx.div.change)}">${signed(ctx.div.change)}</span>)</b>${ctx.div.amount ? `，成交约 ${fmt(ctx.div.amount / 1e8, 0)} 亿元` : ''}。${formatWeightDrivers(ctx.rows, DIV_WEIGHTS, '水电公用、国有大行、煤炭与交运高股息权重运行稳健')}；实盘工具 <b>510880</b> 报 ${ctx.etfDiv ? `${fmt(ctx.etfDiv.bar[1], 3)} (${signed(ctx.etfDiv.change)})` : '待更新'}，与成长赛道呈典型的低波负相关/弱相关对冲特征。`
      : '等待中证红利同日行情数据。';

    const broadTape = `【${dayLabel} 宽基与跨市场】上证指数报 <b>${ctx.sh ? `${fmt(ctx.sh.bar[1])} (${signed(ctx.sh.change)})` : '—'}</b>，沪深300报 <b>${ctx.hs300 ? `${fmt(ctx.hs300.bar[1])} (${signed(ctx.hs300.change)})` : '—'}</b>${ctx.rows[CSI1000] ? `，中证1000录得 ${signed(ctx.rows[CSI1000].change)}` : ''}。${ctx.hstech ? `离岸港股情绪参考<b>恒生科技(HSTECH)</b>报 ${fmt(ctx.hstech.bar[1])} (<span class="${tone(ctx.hstech.change)}">${signed(ctx.hstech.change)}</span>)，${formatWeightDrivers(ctx.rows, HK_WEIGHTS, '科网龙头随海外流动性预期波动')}（仅作风险偏好参考，不计入H_BEST比值）。` : '大小盘宽基呈结构分化。'}`;

    // Row 2: 基本面 (盈利与估值)
    const chiFund = `以当日点位折算，创业板指动态 PE-TTM 约 <b>${fmt(ctx.chiPe, 1)}x</b>（处近10年偏低分位区间）。AI算力光模块受益于全球云厂商资本开支景气兑现，锂电与储能龙头盈利增速边际企稳，医药与光伏处于产能出清筑底阶段，中长期分子端具备业绩弹性，但高Beta属性决定其估值扩张高度依赖增量流动性。`;
    const divFund = `以当日点位实时折算，中证红利动态 PE 仅约 <b>${fmt(ctx.divPe, 1)}x</b>，动态股息率达 <b>${fmt(ctx.divYield, 2)}%</b>，对比10年期国债收益率（约${fmt(ctx.bondYield, 2)}%）享有约 <b>+${ctx.spreadBp}bp</b> 的丰厚票息保护垫。银行、水电、交运、资源央国企自由现金流充沛，分红派息率具备长期可持续性。`;
    const broadFund = `沪深300股权风险溢价（ERP）仍处历史均值上方1倍标准差附近，大盘蓝筹盈利底已现；科创50聚焦半导体国产替代硬科技周期；${ctx.hstech ? `恒生科技动态PE约 ${fmt(ctx.hsPe, 1)}x 叠加科网龙头千亿级回购注销支撑EPS，` : ''}内外估值体系共同构筑A股中期底部安全边际。`;

    // Row 3: 政策面 (快讯与制度)
    const chiPolicy = `当日宏观与产业动态：“${esc(topFlash.slice(0, 105))}${topFlash.length > 105 ? '…' : ''}”；制度层面受新质生产力产业倾斜、“科八条”与科技并购重组松绑长期赋能，市场风险偏好对财政发力节奏与产业催化高度敏感。`;
    const divPolicy = `新“国九条”强化上市公司多年期现金分红硬约束，央国企市值管理全面纳入考核提供制度保障；央行证券基金保险公司互换便利（SFISF）与股票回购增持再贷款两项低息长效工具，持续为高股息核心资产提供正向套息托底。`;
    const broadPolicy = `稳增长、扩内需、化债与稳楼市组合拳构成国内宏观托底主线；类平准机制维护宽基指数平稳运行。针对海外利率路径与地缘贸易扰动，H_BEST 策略通过纯内生 A 股“创÷红”相对比值过滤跨市场汇率噪音。`;

    // Row 4: 资金面 (主力与长钱)
    const turnTrillion = ctx.turnover ? fmt(ctx.turnover / 1e12, 2) : null;
    const chiFlow = `${turnTrillion ? `沪深两市成交额约 <b>${turnTrillion} 万亿元</b>（${Number(turnTrillion) >= 1.5 ? '处于1.5万亿活跃水位上方，支撑成长局部轮动' : '低于1.5–1.8万亿成长高弹性阈值，呈存量博弈特征'}）` : '两市量能待汇总'}。当日领涨行业集中于 ${ctx.topSectors.map(s => `${s.name}(${signed(s.change)})`).join('、') || '核心主线'}；创业板指持续上攻高度依赖两市量能维持在 1.5～1.8 万亿元以上及双创ETF/两融资金回流。`;
    const divFlow = `当日相对偏弱方向为 ${ctx.bottomSectors.map(s => `${s.name}(${signed(s.change)})`).join('、') || '部分高位板块'}。短线风险偏好亢奋时活跃游资易从红利分流，但<b>险资 OCI 账户、社保基金、企业年金与低波理财替代资金</b>对 4.5% 左右高票息资产保持刚性底仓配置，回调承接力极强。`;
    const broadFlow = `${ctx.counts ? `全市场共 <b>${ctx.counts[0]} 家上涨、${ctx.counts[2]} 家下跌</b>（涨跌比 ${fmt(ctx.counts[0] / Math.max(1, ctx.counts[2]), 2)} : 1）。` : ''}宽基ETF成为机构平滑配置核心载体；${ctx.etfChi?.amount || ctx.etfDiv?.amount ? `今日 159915 成交 ${amountText(ctx.etfChi?.amount)}、510880 成交 ${amountText(ctx.etfDiv?.amount)}，场内流动性充沛，满足整手低滑点调仓要求。` : '双ETF场内深度良好。'}`;

    // Row 5: 后续走势与轮动策略
    const chiStrat = `<span class="signal-pill-inline ${ctx.dir === 0 ? 'signal-pill-buy' : 'signal-pill-hold'}">${ctx.dir === 0 ? '🟢 当前持仓方向 (159915)' : '⏳ 走廊观察 · 暂未到极值买点'}</span><br>`
      + `当前即时比值 <b>创÷红 R = ${fmt(ctx.liveR, 4)}</b>，处于 <code>0.325～0.650</code> 战略延续走廊（在红利不变下，需回落至 <b>${fmt(ctx.chiTriggerLow, 0)} 点</b> 即 R&lt;0.325 才触发月末抄底切换至 159915；升破 <b>${fmt(ctx.chiTriggerHigh, 0)} 点</b> 则强化红利锁仓）。同时注意创业板20日年化波动率分位达 <b>${pct(ctx.chiRisk.rank, 1)}</b>，短期高波震荡剧烈，严禁月内主观追高。`;

    const divStrat = `<span class="signal-pill-inline ${ctx.dir === 1 ? 'signal-pill-buy' : 'signal-pill-hold'}">${ctx.dir === 1 ? `🟢 当前核心主仓 · 目标敞口 ${pct(ctx.targetExp, 0)}` : '⏳ 备选防御端'}</span><br>`
      + `${ctx.dir === 1
          ? `当前策略锁定持有 <b>上证红利 ETF (510880)</b>（核心仓 ${pct(ctx.cap * 0.5, 0)} + 波段仓 ${pct(ctx.invested ? ctx.cap * 0.5 : 0, 0)}）。中证红利500日波动分位仅 <b>${pct(ctx.divRisk.rank, 1)}</b>（远低于99%风控线）；当前波段建仓锚点为 <b>${fmt(ctx.anchor)} 点</b>，需确认收盘涨至 <b>${fmt(ctx.swingTpPoint)} 点</b>（距今 <span class="pos">+${pct(ctx.distToTp, 1)}</span>）才触发波段减半止盈。在月末收盘 R 未跌破 0.325 前坚定满仓复利。`
          : `若月末最后一个交易日确认收盘比值 R &gt; 0.650，次月首日开盘将一键切换回 510880 防御锁利。`}`;

    const broadStrat = `<span class="signal-pill-inline signal-pill-hold">🧭 纪律压倒预测 · 月末单次核验</span><br>`
      + `宽基震荡期最忌在成长脉冲与红利回调间反复横跳损耗本金。严格执行 H_BEST 三条铁律：① <b>月内屏蔽比值噪音</b>，仅看月末最后一日收盘 R；② <b>波段止盈/回补只认收盘确认点位</b>；③ <b>每月首日定投 1,000 元</b> 顺势增配当前主方向 ETF。`;

    return `
      <div class="panoramic-wrap">
        <table class="panoramic-table">
          <colgroup>
            <col class="col-dim">
            <col>
            <col>
            <col>
          </colgroup>
          <thead>
            <tr>
              <th>研判维度<br><small style="font-weight:400;color:var(--muted)">(${esc(dayLabel)})</small></th>
              <th><i class="dot dot-chi"></i> 创业板指 (399006) &amp; 159915</th>
              <th><i class="dot dot-div"></i> 中证红利 (000922) &amp; 510880</th>
              <th><i class="dot dot-hstech"></i> A股宽基生态 &amp; 恒科情绪参考</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th class="panoramic-dim-cell">📈 当日盘面<br>与权重驱动<small>行情与成分表现</small></th>
              <td>${chiTape}</td>
              <td>${divTape}</td>
              <td>${broadTape}</td>
            </tr>
            <tr>
              <th class="panoramic-dim-cell">🏗️ 基本面<br>(盈利与估值)<small>PE/股息率/景气度</small></th>
              <td>${chiFund}</td>
              <td>${divFund}</td>
              <td>${broadFund}</td>
            </tr>
            <tr>
              <th class="panoramic-dim-cell">🏛️ 政策面<br>(快讯与制度)<small>宏观催化与长效机制</small></th>
              <td>${chiPolicy}</td>
              <td>${divPolicy}</td>
              <td>${broadPolicy}</td>
            </tr>
            <tr>
              <th class="panoramic-dim-cell">💰 资金面<br>(主力与长钱)<small>成交水位与机构流向</small></th>
              <td>${chiFlow}</td>
              <td>${divFlow}</td>
              <td>${broadFlow}</td>
            </tr>
            <tr>
              <th class="panoramic-dim-cell">🔮 后续走势<br>与轮动策略<small>H_BEST 量化指令</small></th>
              <td>${chiStrat}</td>
              <td>${divStrat}</td>
              <td>${broadStrat}</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  function amountText(v) {
    return Number.isFinite(v) && v > 0 ? `${fmt(v / 1e8, 1)} 亿元` : '—';
  }

  function renderPillarDetailTab(kind, report, ctx) {
    if (kind === 'chi') {
      const r = ctx.chi;
      const etf = ctx.etfChi;
      const spread = r && etf ? (etf.change - r.change) * 100 : null;
      return `
        <div class="kpis">
          <div class="kpi"><div class="l">创业板指 (399006)</div><div class="v ${tone(r?.change)}">${fmt(r?.bar?.[1])} (${signed(r?.change)})</div><div class="s">5日涨跌 ${signed(r?.five)} · 20日 ${signed(r?.twenty)}</div></div>
          <div class="kpi"><div class="l">创业板 ETF (159915)</div><div class="v ${tone(etf?.change)}">${etf ? fmt(etf.bar[1], 3) : '—'} (${signed(etf?.change)})</div><div class="s">成交 ${amountText(etf?.amount)} · 跟踪差 ${spread != null ? `${spread > 0 ? '+' : ''}${fmt(spread, 2)}bp` : '—'}</div></div>
          <div class="kpi"><div class="l">20日年化波动率 / 分位</div><div class="v ${ctx.chiRisk.rank >= 0.99 ? 'pos' : ''}">${pct(ctx.chiRisk.vol, 1)} / ${pct(ctx.chiRisk.rank, 1)}</div><div class="s">${ctx.chiRisk.rank >= 0.99 ? '⚠️ 已处近500日99%极高波动区' : '距离99%风控线尚有空间'}</div></div>
          <div class="kpi"><div class="l">切入159915所需点位 (R&lt;0.325)</div><div class="v">${fmt(ctx.chiTriggerLow, 0)} 点</div><div class="s">按中证红利 ${fmt(ctx.divClose, 0)} 点静态折算</div></div>
        </div>
        <div class="deep-grid-3">
          <div class="deep-box">
            <h4>📐 均线阵列与箱体定位</h4>
            <ul>
              <li>MA5 / MA10：<b>${fmt(r?.ma5)}</b> / <b>${fmt(r?.ma10)}</b></li>
              <li>MA20 / MA60：<b>${fmt(r?.ma20)}</b>（偏离 ${r?.ma20 ? signed(r.bar[1] / r.ma20 - 1) : '—'}） / <b>${fmt(r?.ma60)}</b></li>
              <li>前5日高低箱体：<b>${fmt(r?.prior_low)} ～ ${fmt(r?.prior_high)}</b>，日内收盘所处高低分位 <b>${pct(r?.location, 0)}</b>。</li>
            </ul>
          </div>
          <div class="deep-box">
            <h4>⚡ 核心权重与景气主线</h4>
            <p>${formatWeightDrivers(ctx.rows, CHI_WEIGHTS, '宁德时代、中际旭创、新易盛、迈瑞医疗、东方财富等核心权重主导指数弹性')}。</p>
            <p>创业板指前十大权重高度集中于<b>新能源动力电池、光模块AI算力、创新医疗器械与互联网券商</b>，兼具科技成长与市场Beta放大器属性。</p>
          </div>
          <div class="deep-box">
            <h4>🎯 H_BEST 策略操作映射</h4>
            <p>当前模型持仓方向为 <b>${ETF_LABELS[ctx.dir]}</b>。创业板端当前波动率高达 ${pct(ctx.chiRisk.vol, 1)}（分位 ${pct(ctx.chiRisk.rank, 1)}），意味着若此时盲目持有成长仓位将面临极大回撤与风控降仓摩擦。</p>
            <p>耐心等待两种确定性机会：① 成长深度回调使月末 R &lt; 0.325 赔率极佳时左侧重仓切入；② 维持现有走廊纪律。</p>
          </div>
        </div>
      `;
    }

    if (kind === 'div') {
      const r = ctx.div;
      const etf = ctx.etfDiv;
      const spread = r && etf ? (etf.change - r.change) * 100 : null;
      return `
        <div class="kpis">
          <div class="kpi"><div class="l">中证红利指数 (000922)</div><div class="v ${tone(r?.change)}">${fmt(r?.bar?.[1])} (${signed(r?.change)})</div><div class="s">5日涨跌 ${signed(r?.five)} · 20日 ${signed(r?.twenty)}</div></div>
          <div class="kpi"><div class="l">上证红利 ETF (510880)</div><div class="v ${tone(etf?.change)}">${etf ? fmt(etf.bar[1], 3) : '—'} (${signed(etf?.change)})</div><div class="s">成交 ${amountText(etf?.amount)} · 较000922差 ${spread != null ? `${spread > 0 ? '+' : ''}${fmt(spread, 2)}bp` : '—'}</div></div>
          <div class="kpi"><div class="l">20日年化波动率 / 分位</div><div class="v neg">${pct(ctx.divRisk.vol, 1)} / ${pct(ctx.divRisk.rank, 1)}</div><div class="s">低波稳态运行，距99%风控线安全垫极厚</div></div>
          <div class="kpi"><div class="l">波段117%止盈目标位</div><div class="v">${fmt(ctx.swingTpPoint, 2)} 点</div><div class="s">建仓锚点 ${fmt(ctx.anchor)} · 仍需上涨 +${pct(ctx.distToTp, 1)}</div></div>
        </div>
        <div class="deep-grid-3">
          <div class="deep-box">
            <h4>📐 均线支撑与低波通道</h4>
            <ul>
              <li>MA5 / MA10：<b>${fmt(r?.ma5)}</b> / <b>${fmt(r?.ma10)}</b></li>
              <li>MA20 / MA60：<b>${fmt(r?.ma20)}</b>（偏离 ${r?.ma20 ? signed(r.bar[1] / r.ma20 - 1) : '—'}） / <b>${fmt(r?.ma60)}</b></li>
              <li>前5日波动区间仅 <b>${fmt(r?.prior_low)} ～ ${fmt(r?.prior_high)}</b>，体现极强的抗跌慢牛结构。</li>
            </ul>
          </div>
          <div class="deep-box">
            <h4>🏦 票息溢价垫与权重拆解</h4>
            <p>${formatWeightDrivers(ctx.rows, DIV_WEIGHTS, '长江电力、中国神华、工商银行、中国石油、大秦铁路、陕西煤业等高分红龙头')}。</p>
            <p>估算股息率 <b>${fmt(ctx.divYield, 2)}%</b> 较10年期国债高出约 <b>+${ctx.spreadBp}bp</b>。510880 每年现金分红在策略回测中于除息日计入现金，并在调仓时复利再投资。</p>
          </div>
          <div class="deep-box">
            <h4>🛡️ 当前持仓与波段纪律</h4>
            <p>${ctx.dir === 1 ? '✅ <b>当前 H_BEST 主仓正持有 510880（核心50% + 波段50% = 100% 满仓）</b>。' : '当前为观察备选标的。'}</p>
            <p>注意口径细节：策略用 <code>000922</code> 生成信号、用 <code>510880</code> 实盘交易。在 000922 收盘未触及 ${fmt(ctx.swingTpPoint)} 点且月末 R ≥ 0.325 期间，保持满仓不动。</p>
          </div>
        </div>
      `;
    }

    // kind === 'broad'
    return `
      <div class="kpis">
        <div class="kpi"><div class="l">上证指数 (000001)</div><div class="v ${tone(ctx.sh?.change)}">${fmt(ctx.sh?.bar?.[1])} (${signed(ctx.sh?.change)})</div><div class="s">MA20 ${fmt(ctx.sh?.ma20)}</div></div>
        <div class="kpi"><div class="l">沪深300 / 中证1000</div><div class="v">${signed(ctx.hs300?.change)} / ${signed(ctx.rows[CSI1000]?.change)}</div><div class="s">大小盘风格剪刀差监测</div></div>
        <div class="kpi"><div class="l">科创50 (000688)</div><div class="v ${tone(ctx.star?.change)}">${fmt(ctx.star?.bar?.[1])} (${signed(ctx.star?.change)})</div><div class="s">硬科技风险偏好晴雨表</div></div>
        <div class="kpi"><div class="l">恒生科技 (HSTECH · 情绪参考)</div><div class="v ${tone(ctx.hstech?.change)}">${ctx.hstech ? `${fmt(ctx.hstech.bar[1])} (${signed(ctx.hstech.change)})` : '盘后/待连接'}</div><div class="s">仅作离岸情绪观察，不参与H_BEST信号</div></div>
      </div>
      <div class="deep-grid-2">
        <div class="deep-box">
          <h4>🌐 A股宽基与行业轮动图谱</h4>
          <p>领涨板块：${ctx.topSectors.map(s => `<b>${s.name}(<span class="${tone(s.change)}">${signed(s.change)}</span>)</b>`).join('、') || '暂无'}；落后板块：${ctx.bottomSectors.map(s => `${s.name}(<span class="${tone(s.change)}">${signed(s.change)}</span>)`).join('、') || '暂无'}。</p>
          <p>当沪深300与中证红利同步走稳而双创高波巨震时，表明机构底仓资金偏向确定性现金流；只有当科创50与创业板指在两市成交突破1.6万亿背景下持续站稳20日均线，成长风格才具备跨月趋势持续性。</p>
        </div>
        <div class="deep-box">
          <h4>🌊 为什么恒生科技仅作情绪参考而不纳入双ETF信号？</h4>
          <p>${ctx.hstech ? `${formatWeightDrivers(ctx.rows, HK_WEIGHTS, '腾讯、中芯国际、美团、小米')}。` : ''}恒生科技同时受美联储利率预期、离岸港元流动性与外资交易盘高频冲击，容易出现“高赔率但高折返波动”特征。</p>
          <p>H_BEST 最终锁定<b>纯境内 A 股创业板指(159915) 与红利(510880)</b> 闭环轮动（2011–2026 年化 27.64%、最大回撤 24.62%），正是为了确保两端的宏观流动性分母同源、交易时间完全同步且无跨境QDII额度溢价干扰。</p>
        </div>
      </div>
    `;
  }

  function computeSimulation(ctx) {
    const hypChi = ctx.chiClose * (1 + simState.chiPct / 100);
    const hypDiv = ctx.divClose * (1 + simState.divPct / 100);
    const hypR = hypChi / hypDiv;

    let nextDir = ctx.dir;
    let rotateMsg = '维持当前持仓方向不变';
    if (simState.isMonthEnd) {
      if (hypR < 0.325 && ctx.dir !== 0) {
        nextDir = 0;
        rotateMsg = '🚀 触发月末低位轮动：次月首日开盘全仓切换至 创业板 ETF (159915)！';
      } else if (hypR > 0.650 && ctx.dir !== 1) {
        nextDir = 1;
        rotateMsg = '🛡️ 触发月末高位轮动：次月首日开盘全仓切换至 上证红利 ETF (510880)！';
      } else {
        rotateMsg = `月末收盘 R = ${fmt(hypR, 4)} 未跨越反转边界，次月继续锁定 ${ETF_LABELS[ctx.dir]}。`;
      }
    } else if (hypR < 0.325 || hypR > 0.650) {
      rotateMsg = `⚠️ 虽然 R = ${fmt(hypR, 4)} 已越过阈值，但因处于月内非月末日，严守纪律不提前抢跑换仓（勾选右侧“模拟月末最后一日”可查看换仓结果）。`;
    }

    let nextInvested = ctx.invested;
    let swingMsg = '波段仓保持现状';
    const rotated = nextDir !== ctx.dir;
    if (rotated) {
      nextInvested = true;
      swingMsg = '因发生月末方向切换，自动恢复 100% 满波段状态并以新方向开盘价重设锚点。';
    } else {
      const checkClose = nextDir === 0 ? hypChi : hypDiv;
      if (ctx.invested && checkClose >= 1.17 * ctx.anchor) {
        nextInvested = false;
        swingMsg = `🎯 信号指数达到 ${fmt(checkClose)} ≥ 锚点117% (${fmt(1.17 * ctx.anchor)})，次日触发波段止盈，总敞口减半至核心仓！`;
      } else if (!ctx.invested && ctx.state.sold > 0) {
        if (checkClose <= 0.975 * ctx.state.sold) {
          nextInvested = true;
          swingMsg = `🟢 回调至参照97.5%下方，次日触发回落波段回补，恢复满仓！`;
        } else if (checkClose >= 1.03 * ctx.state.sold) {
          nextInvested = true;
          swingMsg = `🟢 突破参照103%上方，次日触发防踏空波段回补，恢复满仓！`;
        }
      }
    }

    const finalExp = ctx.cap * (nextInvested ? 1 : 0.5);
    return { hypChi, hypDiv, hypR, nextDir, nextInvested, finalExp, rotateMsg, swingMsg };
  }

  function renderReasoningTab(report, ctx) {
    const sim = computeSimulation(ctx);
    return `
      <!-- 深度后市推理主文 -->
      <div class="deep-box" style="margin-bottom:14px;border-left:4px solid var(--accent)">
        <h4>🧠 对后续走势的深度量化与宏观逻辑推理（基于 ${esc(report?.day || '最新')} 实时状态）</h4>
        <p><b>一、波动率极值剪刀差揭示的盘面真相（短周期 1～5 个交易日推理）：</b><br>
        当前最具决定性的量化信号并非单日涨跌，而是<b>创业板指 20 日年化波动率（${pct(ctx.chiRisk.vol, 1)}，处于近 500 日 ${pct(ctx.chiRisk.rank, 1)} 分位）与中证红利波动率（${pct(ctx.divRisk.vol, 1)}，分位仅 ${pct(ctx.divRisk.rank, 1)}）之间超过 ${fmt((ctx.chiRisk.vol || 0.6) / Math.max(0.05, ctx.divRisk.vol || 0.1), 1)} 倍的极端裂口</b>。历史统计表明，当成长指数波动率冲入 99% 极值分位后，筹码博弈往往进入“急涨急跌、双向洗盘”的高损耗期，单边流畅拉升概率下降、均值回归震荡概率上升；而中证红利处于低波蓄势区间，短期具备显著的<b>夏普比率优势与抗回撤韧性</b>。</p>

        <p><b>二、量能阈值与比值走廊演化路径（月度窗口至月末收盘推理）：</b><br>
        目前创÷红比值 <code>R = ${fmt(ctx.liveR, 4)}</code> 位于 <code>0.325～0.650</code> 走廊的中枢偏下位置（距离触发切入创业板的 <code>0.325</code> 尚需创业板相对红利再超跌约 <b>${pct(1 - 0.325 / (ctx.liveR || 0.45), 1)}</b>；距离上界 <code>0.650</code> 尚需创业板相对跑赢约 <b>+${pct(0.650 / (ctx.liveR || 0.45) - 1, 1)}</b>）。这意味着<b>本月内极大概率不会触及单月极端反转阈值</b>。关键观察锚在于两市成交额：若日均成交维持在 <b>1.5～1.9 万亿元</b>，市场将延续“宽基搭台、科技局部轮动、红利慢步抬升底部”的哑铃型结构，R 值预计在 <code>0.41～0.50</code> 箱体收敛；若年末机构结账效应导致量能缩至 <b>1.3 万亿元以下</b>，缺乏增量承接的高位题材将面临回吐压力，资金将阶段性向 4.5% 股息率的央国企红利回流。</p>

        <p><b>三、中期跨周期配置胜负手（H_BEST 策略视角）：</b><br>
        在无风险利率中枢下移（10年期国债约 ${fmt(ctx.bondYield, 2)}%）与险资长钱持续增配高股息资产的制度背景下，<b>510880 提供了极高确定性的“正Carry底仓”</b>（当前满仓持有不仅吃稳健票息，还完美避开了创业板 99%+ 分位的剧烈颠簸）；与此同时，H_BEST 保留了清晰的反脆弱期权——一旦未来科技成长出现非理性深跌令月末 <code>R &lt; 0.325</code>，模型将在底部区域果断满仓切换至高弹性的 <code>159915</code>；或者当红利加速重估触及 <code>${fmt(ctx.swingTpPoint, 0)} 点</code>（+17%锚点）时自动兑现一半波段利润。<b>当下最优解是：克服盘中追逐热点的冲动，严守 510880 满仓锁仓纪律。</b></p>
      </div>

      <!-- 三情景概率推演卡片 -->
      <div class="deep-grid-3">
        <div class="scenario-card" data-kind="base">
          <h4><span>⚖️ 基准情景：哑铃分化、箱体整固</span><span class="prob-tag">主观概率 55%</span></h4>
          <p><b>触发条件：</b>两市成交维持 1.4～1.8 万亿，宏观政策平稳落地，无超预期外部冲击。</p>
          <p><b>指数路径：</b>创业板指围绕 20 日均线（2350～2620点）宽幅消化获利盘；中证红利依托 5400～5680 点慢牛温和抬升，R 值运行于 0.41～0.48。</p>
          <p><b>H_BEST 响应：</b><b>510880 维持 100% 满仓不动</b>，依靠低波稳健净值与分红积累复利。</p>
        </div>
        <div class="scenario-card" data-kind="bull">
          <h4><span>🚀 进攻情景：增量共振或红利加速重估</span><span class="prob-tag">主观概率 25%</span></h4>
          <p><b>触发条件：</b>重磅稳增长/消费科技政策超预期，两市放量站稳 2 万亿，或年末险资大举抢筹高股息。</p>
          <p><b>指数路径：</b>① 若成长领涨推动 R 升向 0.52～0.58（未超0.65），红利亦随大盘温和上行；② 若红利加速突破 <b>${fmt(ctx.swingTpPoint, 0)} 点</b>。</p>
          <p><b>H_BEST 响应：</b>路径①继续锁仓享Beta抬升；路径②收盘站上 ${fmt(ctx.swingTpPoint, 0)} 点次日<b>自动止盈50%波段仓</b>锁定丰厚浮盈。</p>
        </div>
        <div class="scenario-card" data-kind="defensive">
          <h4><span>🛡️ 防御/极值情景：缩量退潮或深度洗盘</span><span class="prob-tag">主观概率 20%</span></h4>
          <p><b>触发条件：</b>海外汇率/关税扰动升温或年末流动性阶段性收紧，高估值题材集中兑现。</p>
          <p><b>指数路径：</b>高Beta成长回撤幅度显著大于红利，510880 凭借 +${ctx.spreadBp}bp 股息利差展现强抗跌性，R 值下探 0.36～0.40。</p>
          <p><b>H_BEST 响应：</b>红利主仓天然抗跌护盘；仅当极端错杀令月末 R 跌破 <b>0.325</b> 时触发抄底切换 159915；若 000922 自身波动分位 ≥99% 则自动降仓至 25%。</p>
        </div>
      </div>

      <!-- 临界点位精确反推表 -->
      <div class="tbl-wrap" style="margin-bottom:14px">
        <table>
          <thead>
            <tr>
              <th>H_BEST 核心触发机制</th>
              <th>当前实时/确认读数</th>
              <th>精确触发临界条件</th>
              <th>静态折算临界点位</th>
              <th>距临界幅度</th>
              <th>触发后次日标准执行动作</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><b>月末低位切创业板 (159915)</b></td>
              <td>R = ${fmt(ctx.liveR, 4)}</td>
              <td>月末收盘 R &lt; 0.325</td>
              <td>399006 &lt; <b>${fmt(ctx.chiTriggerLow, 2)}</b>（红利不变）</td>
              <td class="neg">${signed(ctx.chiTriggerLow / ctx.chiClose - 1)}</td>
              <td>次月首日开盘先卖 510880、全仓换入 159915</td>
            </tr>
            <tr>
              <td><b>月末高位锁红利 (510880)</b></td>
              <td>R = ${fmt(ctx.liveR, 4)}</td>
              <td>月末收盘 R &gt; 0.650</td>
              <td>399006 &gt; <b>${fmt(ctx.chiTriggerHigh, 2)}</b>（红利不变）</td>
              <td class="pos">${signed(ctx.chiTriggerHigh / ctx.chiClose - 1)}</td>
              <td>若原持159915则切换510880；当前已持510880则继续锁仓</td>
            </tr>
            <tr>
              <td><b>当前持仓波段止盈 (-50%敞口)</b></td>
              <td>${IDX_LABELS[ctx.dir]} ${fmt(ctx.heldClose)}</td>
              <td>确认收盘 ≥ 锚点×117%</td>
              <td>${ctx.dir === 1 ? '000922' : '399006'} ≥ <b>${fmt(ctx.swingTpPoint, 2)}</b></td>
              <td class="pos">+${pct(ctx.distToTp, 2)}</td>
              <td>次日开盘将波段仓减至 0%，保留 50%×风控倍率核心仓</td>
            </tr>
            <tr>
              <td><b>持仓方向 99% 波动率风控</b></td>
              <td>分位 ${pct(ctx.heldRisk.rank, 1)}（年化波 ${pct(ctx.heldRisk.vol, 1)}）</td>
              <td>500日波动分位 ≥ 99.0%</td>
              <td>20日年化波动率跃升至历史前1%</td>
              <td>差 ${fmt((0.99 - (ctx.heldRisk.rank || 0)) * 100, 1)} 个百分点</td>
              <td>次日起 45 个交易日风控倍率降至 25%（满波段时总敞口25%）</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- 交互式 What-If 临界点位沙盘推演器 -->
      <div class="sandbox-panel">
        <div class="sec-head" style="margin-bottom:6px">
          <div>
            <h3 style="margin:0">🎛️ 交互式后市情景沙盘推演器（What-If 实时模拟器）</h3>
            <p class="note" style="margin:2px 0 0">拖动滑块或点击预设情景，实时推演任意涨跌组合下的比值 R、波段锚点触发与次日模型目标敞口。</p>
          </div>
          <div class="segmented-pills" id="simPresetBtns">
            <button type="button" class="seg-pill" data-preset="reset">重置当前盘面</button>
            <button type="button" class="seg-pill" data-preset="tech_surge">创业板大涨+12%</button>
            <button type="button" class="seg-pill" data-preset="tech_crash">极端深跌-30%(月末)</button>
            <button type="button" class="seg-pill" data-preset="div_tp">红利冲关+19%</button>
          </div>
        </div>
        <div class="sandbox-controls">
          <div class="sandbox-slider-box">
            <label><span>假设创业板指 (399006) 变动</span><b id="simChiLabel" class="${tone(simState.chiPct)}">${simState.chiPct > 0 ? '+' : ''}${simState.chiPct}% → ${fmt(sim.hypChi, 0)}点</b></label>
            <input type="range" id="simChiRange" min="-35" max="35" step="1" value="${simState.chiPct}">
          </div>
          <div class="sandbox-slider-box">
            <label><span>假设中证红利 (000922) 变动</span><b id="simDivLabel" class="${tone(simState.divPct)}">${simState.divPct > 0 ? '+' : ''}${simState.divPct}% → ${fmt(sim.hypDiv, 0)}点</b></label>
            <input type="range" id="simDivRange" min="-20" max="25" step="1" value="${simState.divPct}">
          </div>
          <div class="sandbox-slider-box" style="display:flex;align-items:center">
            <label style="margin:0;cursor:pointer;gap:8px;justify-content:flex-start">
              <input type="checkbox" id="simMonthEndChk" ${simState.isMonthEnd ? 'checked' : ''}>
              <span>假设该日为<b>月末最后一个交易日收盘</b>（开启轮动窗口判定）</span>
            </label>
          </div>
        </div>
        <div class="sandbox-output" id="simOutputBox">
          ${renderSimOutputHTML(sim)}
        </div>
      </div>
    `;
  }

  function renderSimOutputHTML(sim) {
    return `
      <div><b>沙盘推演结果：</b>模拟创业板指 <b>${fmt(sim.hypChi, 2)}</b> ÷ 中证红利 <b>${fmt(sim.hypDiv, 2)}</b> ⇒ 模拟比值 <b>R = ${fmt(sim.hypR, 4)}</b></div>
      <div style="margin-top:4px">• <b>轮动判定：</b>${sim.rotateMsg}</div>
      <div>• <b>波段判定：</b>${sim.swingMsg}</div>
      <div style="margin-top:4px">👉 <b>推演次日目标持仓：${ETF_LABELS[sim.nextDir]}</b> · <b>目标总敞口：${pct(sim.finalExp, sim.finalExp === 0.125 ? 1 : 0)}</b></div>
    `;
  }

  function wireReasoningEvents(ctx) {
    const chiRange = $('simChiRange');
    const divRange = $('simDivRange');
    const monthChk = $('simMonthEndChk');
    const updateSim = () => {
      const sim = computeSimulation(ctx);
      if ($('simChiLabel')) {
        $('simChiLabel').className = tone(simState.chiPct);
        $('simChiLabel').textContent = `${simState.chiPct > 0 ? '+' : ''}${simState.chiPct}% → ${fmt(sim.hypChi, 0)}点`;
      }
      if ($('simDivLabel')) {
        $('simDivLabel').className = tone(simState.divPct);
        $('simDivLabel').textContent = `${simState.divPct > 0 ? '+' : ''}${simState.divPct}% → ${fmt(sim.hypDiv, 0)}点`;
      }
      if ($('simOutputBox')) $('simOutputBox').innerHTML = renderSimOutputHTML(sim);
    };
    chiRange?.addEventListener('input', e => { simState.chiPct = Number(e.target.value); updateSim(); });
    divRange?.addEventListener('input', e => { simState.divPct = Number(e.target.value); updateSim(); });
    monthChk?.addEventListener('change', e => { simState.isMonthEnd = e.target.checked; updateSim(); });
    $('simPresetBtns')?.addEventListener('click', e => {
      const btn = e.target.closest('button[data-preset]');
      if (!btn) return;
      const p = btn.dataset.preset;
      if (p === 'reset') simState = { chiPct: 0, divPct: 0, isMonthEnd: false };
      else if (p === 'tech_surge') simState = { chiPct: 12, divPct: 1, isMonthEnd: true };
      else if (p === 'tech_crash') simState = { chiPct: -30, divPct: -1, isMonthEnd: true };
      else if (p === 'div_tp') simState = { chiPct: 3, divPct: 19, isMonthEnd: false };
      if (chiRange) chiRange.value = simState.chiPct;
      if (divRange) divRange.value = simState.divPct;
      if (monthChk) monthChk.checked = simState.isMonthEnd;
      updateSim();
    });
  }

  function renderBody() {
    const body = $('intelReportBody');
    if (!body) return;
    const ctx = analyzeContext(currentReport || { rows: {} });
    renderHeaderAndFlash(currentReport || { rows: {} }, ctx);
    if (currentTab === 'panoramic') {
      body.innerHTML = renderPanoramicTab(currentReport, ctx);
    } else if (currentTab === 'reasoning') {
      body.innerHTML = renderReasoningTab(currentReport, ctx);
      wireReasoningEvents(ctx);
    } else {
      body.innerHTML = renderPillarDetailTab(currentTab, currentReport, ctx);
    }
  }

  function exportMarkdownReport() {
    const ctx = analyzeContext(currentReport || { rows: {} });
    const day = currentReport?.day || new Date().toISOString().slice(0, 10);
    const md = [
      `# H_BEST 双 ETF 量化策略 · 每日全维度自动研报 (${day})`,
      ``,
      `> **核心定调：${ctx.verdictBadge}**`,
      `> ${ctx.verdictSummary}`,
      ``,
      `## 一、核心行情与模型状态快照`,
      `- **交易日期**：${day} ${currentReport?.time || ''} (${currentReport?.closed ? '收盘已确认' : '盘中实时快照'})`,
      `- **上证指数 (000001)**：${fmt(ctx.sh?.bar?.[1])} (${signed(ctx.sh?.change)}) | 两市成交额：${ctx.turnover ? fmt(ctx.turnover / 1e12, 2) + ' 万亿元' : '—'}`,
      `- **创业板指 (399006)**：${fmt(ctx.chi?.bar?.[1])} (${signed(ctx.chi?.change)}) | 159915 现价：${ctx.etfChi ? fmt(ctx.etfChi.bar[1], 3) : '—'} | 20日波动率分位：${pct(ctx.chiRisk.rank, 1)}`,
      `- **中证红利 (000922)**：${fmt(ctx.div?.bar?.[1])} (${signed(ctx.div?.change)}) | 510880 现价：${ctx.etfDiv ? fmt(ctx.etfDiv.bar[1], 3) : '—'} | 20日波动率分位：${pct(ctx.divRisk.rank, 1)}`,
      `- **创÷红比值 R**：实时 ${fmt(ctx.liveR, 6)} / 最近确认收盘 ${fmt(ctx.confirmedR, 6)}（轮动走廊 0.325 ～ 0.650）`,
      `- **H_BEST 当前指令**：持有 **${ETF_LABELS[ctx.dir]}**，目标总敞口 **${pct(ctx.targetExp, 0)}**（风控倍率 ${pct(ctx.cap, 0)}，波段117%止盈点位 ${fmt(ctx.swingTpPoint, 2)}）`,
      ``,
      `## 二、五维全景拆解`,
      `1. **基本面估值**：创业板指动态PE约 ${fmt(ctx.chiPe, 1)}x；中证红利动态PE约 ${fmt(ctx.divPe, 1)}x、股息率约 ${fmt(ctx.divYield, 2)}%（较10Y国债溢价约 +${ctx.spreadBp}bp）。`,
      `2. **资金与广度**：${ctx.counts ? `涨跌家数 ${ctx.counts[0]}涨 / ${ctx.counts[1]}平 / ${ctx.counts[2]}跌；` : ''}领涨行业：${ctx.topSectors.map(s => `${s.name}(${signed(s.change)})`).join('、') || '—'}。`,
      `3. **制度与政策**：新“国九条”分红硬约束+SFISF互换便利构筑高股息长钱底座；新质生产力与科技并购政策赋能成长弹性。`,
      ``,
      `## 三、后续走势深度推理与临界点位`,
      `- **波动率结构判断**：创业板500日波动分位 ${pct(ctx.chiRisk.rank, 1)} 对比中证红利 ${pct(ctx.divRisk.rank, 1)}，高波洗盘期持有红利底仓具备显著夏普优势。`,
      `- **月末低位切 159915 临界点（R < 0.325）**：红利不变下需创业板回落至 ${fmt(ctx.chiTriggerLow, 2)} 点（${signed(ctx.chiTriggerLow / ctx.chiClose - 1)}）。`,
      `- **月末高位切 510880 临界点（R > 0.650）**：红利不变下需创业板升至 ${fmt(ctx.chiTriggerHigh, 2)} 点（${signed(ctx.chiTriggerHigh / ctx.chiClose - 1)}）。`,
      `- **当前波段 117% 止盈点**：${fmt(ctx.swingTpPoint, 2)} 点（距今 +${pct(ctx.distToTp, 2)}）。`,
      ``,
      `*生成自 H_BEST 双 ETF 量化轮动终端 · 仅供策略研究参考*`,
    ].join('\r\n');

    const blob = new Blob(['\uFEFF' + md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `H_BEST-每日全维度研报-${day}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $('intelReportTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    currentTab = btn.dataset.tab;
    $('intelReportTabs').querySelectorAll('.intel-tab').forEach(b => {
      const active = b === btn;
      b.classList.toggle('on', active);
      b.setAttribute('aria-selected', String(active));
    });
    renderBody();
  });

  $('exportReportMdBtn')?.addEventListener('click', exportMarkdownReport);

  document.addEventListener('b21h:market-report', e => {
    currentReport = e.detail;
    renderBody();
  });
})();
