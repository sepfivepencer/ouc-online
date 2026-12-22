// 今天学校在干什么：节假日、周末、寒暑假、第几大节、什么时候下课，以及由此推出的人流多少。纯函数。
import holidays from '../../data/calendar/holidays-cn.json';
import timetables from '../../data/calendar/timetables.json';

const hour = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h + m / 60;
};
const parse = (t) => ({
  note: t.note,
  short: t.short,
  classes: t.classes.map((r) => r.map(hour)),
  meals: t.meals.map((r) => r.map(hour)),
});
/** 学校的作息表；没有专门整理的用通用的（note 说明来源） */
export const timetableFor = (id) => parse(timetables[id] ?? timetables.default);

/** 正月初一的日期。各浏览器自带的农历算法在朔日接近半夜的年份会差一天（例如 2027 年），所以直接列出来 */
const NEW_YEAR = {
  2025: '01-29',
  2026: '02-17',
  2027: '02-06',
  2028: '01-26',
  2029: '02-13',
  2030: '02-03',
  2031: '01-23',
  2032: '02-11',
  2033: '01-31',
  2034: '02-19',
  2035: '02-08',
};
export const lunarNewYear = (year) => `${year}-${NEW_YEAR[year] ?? '02-05'}`;
const days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400e3);

/**
 * @param {string} date 当地日期 YYYY-MM-DD
 * @param {{china?:boolean}} [opts] 国内学校才有法定节假日和寒暑假
 * @returns {{kind:'workday'|'weekend'|'holiday'|'vacation', name:string, classes:boolean}} classes：这天上不上课
 */
export function dayInfo(date, { china = true } = {}) {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay(),
    weekend = wd === 0 || wd === 6;
  if (!china)
    return weekend
      ? { kind: 'weekend', name: '周末', classes: false }
      : { kind: 'workday', name: '工作日', classes: true };
  const [y, m, d] = date.split('-').map(Number),
    special = holidays.days[date];
  // 寒暑假各校不同：按正月初一前 24 天到后 16 天、7 月 10 日到 8 月 28 日估计
  const toNewYear = days(date, lunarNewYear(y)),
    summer = (m === 7 && d >= 10) || (m === 8 && d <= 28);
  if (special?.[1]) return { kind: 'holiday', name: special[0], classes: false };
  if (toNewYear >= -24 && toNewYear <= 16) return { kind: 'vacation', name: '寒假', classes: false };
  if (summer) return { kind: 'vacation', name: '暑假', classes: false };
  if (special) return { kind: 'workday', name: '调休上课', classes: true };
  return weekend
    ? { kind: 'weekend', name: '周末', classes: false }
    : { kind: 'workday', name: ['', '周一', '周二', '周三', '周四', '周五'][wd], classes: true };
}

const NUM = ['一', '二', '三', '四', '五', '六', '七', '八'];
const smooth = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 在 [a, b] 里是 1，两边各用 e 小时过渡 */
const window_ = (h, a, b, e = 0.1) => smooth(h, a - e, a) * (1 - smooth(h, b, b + e));

/**
 * 这个钟点学校的状态
 * @param {ReturnType<typeof timetableFor>} table @param {ReturnType<typeof dayInfo>} day @param {number} h 当地钟点
 * @returns {{inClass:number|null, next:{type:'上课'|'下课', section:number, hour:number}|null, meal:boolean, crowd:number, text:string}}
 *   crowd：路上的人流 0-1
 */
export function rhythm(table, day, h) {
  const { classes, meals } = table;
  const at = classes.findIndex(([a, b]) => h >= a && h < b),
    inClass = day.classes && at >= 0 ? at : null;
  const upcoming = classes.findIndex(([a]) => h < a);
  const next = !day.classes
    ? null
    : inClass != null
      ? { type: '下课', section: at, hour: classes[at][1] }
      : upcoming >= 0
        ? { type: '上课', section: upcoming, hour: classes[upcoming][0] }
        : null;
  const meal = meals.some(([a, b]) => h >= a && h < b);

  // 平时：早六点半起逐渐有人，晚上十点半后回宿舍
  let crowd = 0.03 + 0.3 * smooth(h, 6.3, 7.4) * (1 - smooth(h, 22, 23.2));
  for (const [a, b] of meals) crowd = Math.max(crowd, 0.62 * window_(h, a + 0.2, b - 0.2, 0.3));
  if (day.classes) {
    if (inClass != null) crowd = Math.min(crowd, 0.2);
    for (const [a, b] of classes)
      crowd = Math.max(crowd, window_(h, a - 0.28, a - 0.03, 0.08), window_(h, b, b + 0.2, 0.06)); // 课间赶路
  }
  crowd *= { workday: 1, weekend: 0.6, holiday: 0.3, vacation: 0.12 }[day.kind];

  const clock = (v) =>
    `${String(Math.floor(v + 1e-6)).padStart(2, '0')}:${String(Math.round((v % 1) * 60) % 60).padStart(2, '0')}`;
  const parts = [day.kind === 'holiday' ? `${day.name}放假` : day.name];
  if (inClass != null) parts.push(`第${NUM[at]}大节上课中，${clock(classes[at][1])} 下课`);
  else if (next) parts.push(`${clock(next.hour)} 上第${NUM[next.section]}大节`);
  else if (day.classes) parts.push('今天的课上完了');
  if (meal && inClass == null) parts.push('食堂开饭');
  return { inClass, next, meal, crowd: Math.min(1, crowd), text: parts.join(' · ') };
}

/** 从 h0 走到 h1 之间有没有打铃 @returns {{type:'上课'|'下课', section:number}|null} */
export function bellBetween(table, day, h0, h1) {
  if (!day.classes || h1 <= h0) return null;
  for (let i = 0; i < table.classes.length; i++)
    for (const [k, type] of [
      [0, '上课'],
      [1, '下课'],
    ]) {
      const t = table.classes[i][k];
      if (h0 < t && t <= h1) return { type, section: i };
    }
  return null;
}
export const sectionName = (i) => `第${NUM[i]}大节`;
