"""B2.1-H: update completed sessions only; fail closed, no account or orders."""
from pathlib import Path
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import json,math,os
import akshare as ak
import pandas as pd
F=Path(__file__).resolve().parent/'market-data.json'
z=json.loads(F.read_text(encoding='utf8'))
now=datetime.now(ZoneInfo('Asia/Shanghai'))
end=(now.date() if now.hour>=16 else now.date()-timedelta(days=1)).isoformat()
start='2026-11-30'
compact=lambda s:s.replace('-','')
try:
 cal=ak.tool_trade_date_hist_sina()
 dates=sorted(set(pd.to_datetime(cal['trade_date']).dt.strftime('%Y-%m-%d')))
 if not any(d>end for d in dates):raise ValueError('incomplete calendar')
except Exception:
 import exchange_calendars as xc
 dates=[str(d.date()) for d in xc.get_calendar('XSHG').sessions]
expected=[d for d in dates if start<=d<=end]
if not expected or not any(d>expected[-1] for d in dates):raise RuntimeError('交易日历不覆盖更新区间')
if (now.date()-datetime.fromisoformat(expected[-1]).date()).days>15:raise RuntimeError('交易日历过旧')
def fetch(code,etf=False,from_date=start):
 fn=ak.fund_etf_hist_em if etf else ak.index_zh_hist_em
 kw=dict(symbol=code,period='daily',start_date=compact(from_date),end_date=compact(end))
 if etf:kw['adjust']=''
 df=fn(**kw)
 if df.empty:raise RuntimeError('empty '+code)
 res={}
 for _,r in df.iterrows():
  d=pd.Timestamp(r['日期']).strftime('%Y-%m-%d')
  x=[float(r[k]) for k in ['开盘','最高','最低','收盘']]
  if not all(math.isfinite(v) and v>0 for v in x) or x[1]<max(x[0],x[3]) or x[2]>min(x[0],x[3]) or x[1]<x[2]:raise RuntimeError('invalid OHLC '+code+' '+d)
  amt=r.get('成交额',None)
  try:amt=float(amt);amt=amt if math.isfinite(amt) else None
  except (TypeError,ValueError):amt=None
  if d in res:raise RuntimeError('duplicate '+code+' '+d)
  res[d]=(*x,amt)
 return res
c,d,e,f=[fetch(code,etf) for code,etf in [('399006',False),('000922',False),('159915',True),('515080',True)]]
new=[]
for day in expected:
 if any(day not in x for x in [c,d,e,f]):raise RuntimeError('行情不齐，拒绝覆盖：'+day)
 new.append([day,*c[day][:4],*d[day][:4],e[day][3],f[day][3],c[day][4],d[day][4]])
old={r[0]:r for r in z['rows'] if r[0]>=start}
for r in new:
 if r[0] in old:
  for i in [4,8,9,10]:
   if abs(r[i]-old[r[0]][i])>(.0005 if i>=9 else .015):raise RuntimeError('既有收盘价冲突，请人工审计：'+r[0])
if new[-1][0]<z['rows'][-1][0]:raise RuntimeError('拒绝回退行情')
last=new[-1][0];nxt=next(x for x in dates if x>last)
items=[]
lookback=(datetime.fromisoformat(last).date()-timedelta(days=15)).isoformat()
for name,code in [('上证综指','000001'),('深证成指','399001'),('科创50','000688'),('沪深300','000300'),('中证500','000905')]:
 try:
  q=fetch(code,from_date=lookback);ds=sorted(k for k in q if k<=last)
  if len(ds)>1 and ds[-1]==last:items.append([name,q[last][3],(q[last][3]/q[ds[-2]][3]-1)*100])
 except Exception as exc:print('optional market data:',name,str(exc))
market=z.get('market')
if not market or market.get('date')!=last:
 market={'date':last,'items':items,'news':'当日新闻未自动核验；技术分析和市场风格对比由网页计算，不推断新闻原因。','links':[['东方财富行情','https://quote.eastmoney.com/'],['中证指数','https://www.csindex.com.cn/']]}
z.update(rows=[r for r in z['rows'] if r[0]<=z['base_date']]+new,next_date=nxt,calendar_verified=True,source='原始交付包至11月27日；之后 AKShare / 东方财富未复权日线；更新 '+now.isoformat(timespec='seconds'),market=market)
tmp=F.with_suffix('.tmp');tmp.write_text(json.dumps(z,ensure_ascii=False,separators=(',',':')),encoding='utf8');os.replace(tmp,F)
print('success',last,'next',nxt)
