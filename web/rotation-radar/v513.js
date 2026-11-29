(()=>{'use strict';
const root=document.createElement('section');root.className='rounded-2xl border border-sky-700 bg-slate-900 p-4 space-y-3';root.id='v513';
root.innerHTML='<h2 class="text-xl font-bold text-sky-300">辰星双轮 V5.13 · 每日决策</h2><p class="text-xs text-slate-400">独立辅助模块，仅创业板/红利。原60/40策略不变。账户数据仅存本机。收盘确认，次日人工执行。</p><div id="v513market" class="whitespace-pre-line text-sm"></div><div class="grid grid-cols-2 gap-3" id="v513fields"></div><button id="v513save" class="rounded-lg bg-sky-700 px-4 py-2">保存账户快照并计算</button><button id="v513refresh" class="ml-2 rounded-lg bg-slate-700 px-4 py-2">刷新行情</button><pre id="v513report" class="whitespace-pre-wrap text-sm bg-slate-950 p-3 rounded-xl"></pre><p class="text-xs text-amber-300">分批轮动、利润结转及除息基准调整需人工核对；未核验原始回测规则，不自动下单。风控与波段冲突时优先风控。</p>';
(document.querySelector('main')||document.body).prepend(root);
const plan=document.createElement('section');plan.className='border border-slate-600 rounded-xl p-3 space-y-2';plan.innerHTML='<h3 class="font-bold">次日条件单计划</h3><p class="text-xs">仅执行已确认收盘信号，不使用盘中ATR触价代替收盘确认。订单当日有效，人工核对可用资金、份额和开盘价。</p><label class="block"><input type="checkbox" id="v513verify"> 已核对最新完整交易日行情、账户及单一ETF持仓，无待执行月度轮动</label><pre id="v513orders" class="whitespace-pre-wrap text-sm"></pre><button id="v513copy" class="rounded bg-sky-700 px-3 py-2" disabled>复制条件单计划</button><button id="v513log" class="ml-2 rounded bg-slate-700 px-3 py-2" disabled>保存计划记录</button><div id="v513logs" class="text-xs whitespace-pre-wrap"></div>';root.append(plan);
let orderText='',logs=[];try{logs=JSON.parse(localStorage.getItem('v513-order-log')||'[]');if(!Array.isArray(logs))logs=[]}catch(e){}
function showLogs(){document.getElementById('v513logs').textContent=logs.slice(-5).reverse().map(x=>x.date+' '+x.text).join('\n——\n')}
showLogs();
function clearPlan(){orderText='';document.getElementById('v513orders').textContent='等待有效行情及账户核验';document.getElementById('v513copy').disabled=true;document.getElementById('v513log').disabled=true}

const el=id=>document.getElementById(id),key='rotation-v513-private-v1';let data=null, saved={};
try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch(e){}
const fields=[['side','当前主导指数','select'],['core','核心账本总资产（元）'],['swing','波段账本总资产（元）'],['cq','核心ETF实际份额'],['sq','波段ETF实际份额'],['anchor','波段最近实际成交价'],['held','波段状态','select']];
for(const [id,label,type] of fields){const l=document.createElement('label');l.className='text-xs text-slate-300';l.textContent=label;const x=document.createElement(type==='select'?'select':'input');x.id='v513_'+id;x.className='block w-full rounded bg-slate-950 border border-slate-700 p-2 mt-1 text-white';if(type==='select'){x.innerHTML=id==='side'?'<option value="">请选择</option><option value="growth">创业板 159915</option><option value="dividend">红利 515080</option>':'<option value="">请选择</option><option value="1">持股</option><option value="0">持币</option>'}else{x.type='number';x.min='0';x.step='any'}x.value=saved[id]??'';l.append(x);el('v513fields').append(l)}
function shield(rows,side){let risk=null,ma=0;for(let i=29;i<rows.length;i++){let a=rows.slice(i-29,i+1).map(r=>Number(r[side]));if(a.some(v=>!Number.isFinite(v)||v<=100)){risk=null;continue}ma=a.reduce((s,v)=>s+v,0)/30;let c=a[29];if(c<ma*.97)risk=.25;else if(c>=ma)risk=1}return {risk,ma}}
const fmt=(x,n=3)=>Number(x).toFixed(n);
function render(){clearPlan();if(!data)return;const d=data.latest, rows=data.history||[],a=shield(rows,'growth'),b=shield(rows,'dividend');const now=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});let age=(Date.parse(now)-Date.parse(d.date))/86400000;const ratio=d.growth/d.dividend;el('v513market').textContent='行情日 '+d.date+' | 比值 '+fmt(ratio,4)+'\n创业板 MA30 '+fmt(a.ma,2)+' / 红利 MA30 '+fmt(b.ma,2)+'\n月内观察：'+(ratio<.375?'创业板区':ratio>.625?'红利区':'延续区')+'；月末及分批执行以独立核对为准。';
let s=saved, q=data.etf_closes?.[s.side],r=s.side==='growth'?a:b;
if(!s.side||!['0','1'].includes(s.held)||fields.filter(f=>!f[2]).some(([k])=>s[k]===undefined||s[k]===''||!Number.isFinite(+s[k])||+s[k]<0)||+s.anchor<=0){el('v513report').textContent='请填写并保存真实账户快照，未填写不生成交易金额。';return}
if(data.demo||age<0||age>3||rows.at(-1)?.date!==d.date||!q||q.date!==d.date||!(q.close>0)||!(q.atr14>0)||r.risk===null){el('v513report').textContent='暂停交易建议：行情日期、ATR14或趋势状态未核验。等待自动更新。';return}
let p=+s.anchor,at=q.atr14,c=q.close,held=+s.held,sp=p+3*at,bp=p-3*at,rp=p+at;let target=held;if(held&&c>=sp)target=0;else if(!held&&r.risk===1&&(c<=bp||c>=rp))target=1;
let core=+s.core,swing=+s.swing,cq=+s.cq,sq=+s.sq;if(cq*c>core+.01||sq*c>swing+.01){el('v513report').textContent='账户快照不一致：持仓市值超过账本总资产，请更新现金及估值。';return}
let ct=core*r.risk,st=swing*r.risk*target;function order(v,qty){let delta=v/c-qty;let lots=Math.floor(Math.abs(delta)/100)*100;return (lots?(delta>0?'参考买入 ':'参考卖出 ')+lots+'份（约 ¥'+fmt(lots*c,2)+'）':'不足100份，暂不调整')}
el('v513report').textContent='ETF '+q.symbol+' 收盘 '+fmt(c)+' / ATR14 '+fmt(at,5)+'\n指数MA30 '+fmt(r.ma,2)+' / 减仓线 '+fmt(r.ma*.97,2)+'\n风险上限 '+r.risk*100+'%\n'+(held?'止盈 '+fmt(sp,4):'低吸 '+fmt(bp,4)+' / 追回 '+fmt(rp,4))+'\n波段：'+(target!==held?(target?'触发买回':'触发止盈'):'状态不变')+'\n核心目标 ¥'+fmt(ct,2)+'；'+order(ct,cq)+'\n波段目标 ¥'+fmt(st,2)+'；'+order(st,sq)+'\n按收盘估算，未扣手续费；次日价格变化需重算。仅适用于单一主导ETF，混合轮动期间不使用金额建议。';
if(!el('v513verify').checked)return;
const orders=[];function add(label,v,qty){const delta=v/c-qty;const lots=Math.floor(Math.abs(delta)/100)*100;if(lots)orders.push(label+' '+(delta>0?'买入':'卖出')+' '+lots+'份，参考金额 ¥'+fmt(lots*c,2))}
add('核心',ct,cq);add('波段',st,sq);
orderText='行情日 '+d.date+' | '+q.symbol+'\n'+(orders.length?orders.join('\n'):'无整手调整需求，不设单')+'\n执行：下一交易日，人工确认开盘价后委托，当日有效。\n参考收盘价 '+fmt(c)+'；非保证成交价。未成交不更新基准。';
el('v513orders').textContent=orderText;el('v513copy').disabled=false;el('v513log').disabled=false;
}
el('v513save').onclick=()=>{el('v513verify').checked=false;saved=Object.fromEntries(fields.map(([k])=>[k,el('v513_'+k).value]));try{localStorage.setItem(key,JSON.stringify(saved))}catch(e){alert('本地保存失败')}render()};
async function load(){try{let res=await fetch('./data/market.json?t='+Date.now(),{cache:'no-store'});if(!res.ok)throw Error('HTTP '+res.status);const next=await res.json();if(data?.latest?.date!==next.latest?.date)el('v513verify').checked=false;data=next;render()}catch(e){data=null;clearPlan();el('v513report').textContent='行情读取失败，暂停建议。'}}
el('v513verify').onchange=render;
el('v513copy').onclick=async()=>{if(orderText)try{await navigator.clipboard.writeText(orderText)}catch(e){alert('复制失败，请手动复制计划')}};
el('v513log').onclick=()=>{if(!orderText)return;if(logs.some(x=>x.text===orderText))return;logs.push({date:new Date().toISOString(),text:orderText});try{localStorage.setItem('v513-order-log',JSON.stringify(logs.slice(-100)));showLogs()}catch(e){alert('保存失败')}};
el('v513refresh').onclick=()=>{el('v513verify').checked=false;load()};load();setInterval(load,300000);
})();