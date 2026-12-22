"""更新法定节假日和调休：data/calendar/holidays-cn.json

用法：python3 scripts/holidays.py 2026 2027
国务院通常在 11 月公布下一年的安排，每年跑一次即可。数据来自 https://github.com/NateScarlet/holiday-cn （MIT）。
"""
import json, os, sys, urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'calendar', 'holidays-cn.json')

days = {}
for year in sys.argv[1:]:
    with urllib.request.urlopen(f'https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/{int(year)}.json', timeout=30) as r:
        for d in json.load(r)['days']:
            days[d['date']] = [d['name'], int(d['isOffDay'])]  # 1 放假，0 调休上班
if not days:
    sys.exit(__doc__)
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump({'source': 'NateScarlet/holiday-cn (MIT)，国务院办公厅放假通知', 'days': dict(sorted(days.items()))}, f, ensure_ascii=False, indent=0)
print(f'{len(days)} 天')
