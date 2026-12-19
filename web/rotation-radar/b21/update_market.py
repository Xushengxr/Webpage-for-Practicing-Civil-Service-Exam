"""B2.1-H: update completed sessions only; fail closed, no account or orders."""
from pathlib import Path
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import json,math,os,sys,time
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
# Use separate upstream providers; no adjusted prices or NAV substitution.
# Reject incomplete date coverage and price discrepancies against published closes.
SOURCES={}
FAILED={}
EM_BLOCKED=False
old_rows={r[0]:r for r in z['rows']}
def normalize(df,code,from_date,required,provider,close_col=None):
 if df.empty:raise ValueError('empty response')
 cols={str(k).strip().lower():k for k in df.columns}
 def col(*names):
  for n in names:
   if n in cols:return cols[n]
  raise ValueError('missing '+str(names))
 dc=col('date','日期','trade_date','交易日期')
 keys=[col('open','开盘','开盘价'),col('high','最高','最高价'),col('low','最低','最低价'),col('close','收盘','收盘价')]
 res={}
 for _,r in df.iterrows():
  raw=r[dc]
  if isinstance(raw,(int,float)) and not isinstance(raw,bool):raw=str(int(raw))
  day=pd.Timestamp(raw).strftime('%Y-%m-%d')
  if not from_date<=day<=end:continue
  x=[float(r[k]) for k in keys]
  if not all(math.isfinite(v) and v>0 for v in x) or x[1]+1e-8<max(x[0],x[3]) or x[2]-1e-8>min(x[0],x[3]) or x[1]<x[2]:raise ValueError('invalid OHLC '+day)
  if day in res:raise ValueError('duplicate '+day)
  # Tencent index 'amount' can mean volume in lots. Leave optional amount missing.
  amt=r.get('成交额',None)
  try:amt=float(amt);amt=amt if math.isfinite(amt) and amt>=0 else None
  except (TypeError,ValueError):amt=None
  if close_col is not None and day in old_rows and old_rows[day][close_col] is not None:
   prev=old_rows[day][close_col]
   tol=.00051 if close_col>=9 else .015
   if abs(x[3]-prev)>tol:raise ValueError(f'historical close conflict {day}: {x[3]} vs {prev}')
  res[day]=(*x,amt)
 missing=sorted(set(required)-set(res))
 if missing:raise ValueError('missing sessions '+','.join(missing[:8]))
 return res
def fetch(code,etf=False,from_date=start,required=None):
 global EM_BLOCKED
 required=list(required if required is not None else [d for d in dates if from_date<=d<=end])
 if not required:raise ValueError('no required sessions')
 sym=('sz' if code.startswith(('399','15','16')) else 'sh')+code
 kw=dict(start_date=compact(from_date),end_date=compact(end))
 if etf:
  candidates=[
   ('新浪财经 ETF 未复权',lambda:ak.fund_etf_hist_sina(symbol=sym)),
   ('腾讯证券 ETF 未复权',lambda:ak.stock_zh_a_hist_tx(symbol=sym,adjust='',**kw)),
   ('东方财富 ETF 未复权',lambda:ak.fund_etf_hist_em(symbol=code,period='daily',adjust='',**kw))]
 else:
  candidates=[]
  if code in ('000922','000300','000905'):
   candidates.append(('中证指数官方',lambda:ak.index_hist_csindex(symbol=code,**kw)))
  candidates += [
   ('新浪财经指数',lambda:ak.index_zh_daily_sina(symbol=sym)),
   ('腾讯证券指数',lambda:ak.index_zh_daily_tx(symbol=sym,**kw)),
   ('东方财富指数',lambda:ak.index_zh_hist_em(symbol=code,period='daily',**kw))]
 errs=[]
 for name,fn in candidates:
  if name.startswith('东方财富') and EM_BLOCKED:continue
  try:
   q=normalize(fn(),code,from_date,required,name,{'399006':4,'000922':8,'159915':9,'515080':10}.get(code))
   SOURCES[code]=name
   print(f'{code}: {name} / {len(q)} sessions / latest {max(q)}',flush=True)
   if errs:FAILED[code]=errs
   return q
  except Exception as exc:
   msg=f'{name}: {type(exc).__name__}: {str(exc)[:300]}'
   errs.append(msg);print(code,msg,flush=True)
   if name.startswith('东方财富') and ('ratelimit' in type(exc).__name__.lower() or '限流' in str(exc)):
    EM_BLOCKED=True
   time.sleep(.4)
 FAILED[code]=errs
 raise RuntimeError(code+' 全部可用数据源失败: '+' | '.join(errs))
c,d,e,f=[fetch(code,etf,required=expected) for code,etf in [('399006',False),('000922',False),('159915',True),('515080',True)]]
new=[]
for day in expected:
 if any(day not in x for x in [c,d,e,f]):raise RuntimeError('行情不齐，拒绝覆盖：'+day)
 new.append([day,*c[day][:4],*d[day][:4],e[day][3],f[day][3],c[day][4],d[day][4]])
old={r[0]:r for r in z['rows'] if r[0]>=start}
for r in new:
 if r[0] in old:
  for i in [4,8,9,10]:
   if abs(r[i]-old[r[0]][i])>(.0005 if i>=9 else .015):raise RuntimeError('既有收盘价冲突，请人工审计：'+r[0])
for r in new:
 if not .15<=r[4]/r[8]<=1.5:raise RuntimeError('指数比值异常：'+r[0])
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
z.update(rows=[r for r in z['rows'] if r[0]<=z['base_date']]+new,next_date=nxt,calendar_verified=True,source='原始交付包至11月27日；'+ '；'.join(k+' '+SOURCES[k] for k in ('399006','000922','159915','515080'))+'；更新 '+now.isoformat(timespec='seconds'),market=market,providers=SOURCES,provider_failures=FAILED)
tmp=F.with_suffix('.tmp');tmp.write_text(json.dumps(z,ensure_ascii=False,separators=(',',':')),encoding='utf8');os.replace(tmp,F)
print('success',last,'next',nxt)
