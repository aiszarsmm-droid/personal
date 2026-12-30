import { describe, expect, it } from 'vitest';
import { addMonthsDay, monthOfWeek, parseDay, parseTime, weeksOfMonth, zoned } from '@/shared/dates';
import { change, fmtPct, median, Stats } from '@/shared/calc';
import { emptyDataset, type Rec } from '@/shared/entities';
import { attention } from '@/shared/attention';
import { matchPost } from '@/shared/match';
import { parseCsv, parseNum } from '@/server/import';
import { checkTotp, totp } from '@/server/crypto';

const rec = (o: any): Rec => ({ created_at: '', updated_at: '', ...o });
function ds() {
  const d = emptyDataset();
  d.metrics = [['reach', 'reach'], ['followers', 'last'], ['leads', 'sum'], ['clicks', 'sum'], ['cr', 'calc'], ['er', 'calc'], ['interactions', 'sum'], ['revenue', 'sum'], ['sales', 'sum'], ['avg_check', 'calc']].map(([key, agg]) => rec({ id: key, key, agg, name: key, unit: 'num' }));
  d.platforms = [rec({ id: 'ig', name: 'Instagram' }), rec({ id: 'vk', name: 'ВКонтакте' })];
  d.projects = [rec({ id: 'p', name: 'П', timezone: 'Europe/Moscow' })];
  d.project_platforms = ['ig', 'vk'].map((platform_id, sort) => rec({ id: platform_id, project_id: 'p', platform_id, sort, metric_keys: ['reach', 'leads'] }));
  const s = (platform_id: string, start_date: string, values: any, period_type = 'week') => d.period_stats.push(rec({ id: platform_id + start_date + period_type, project_id: 'p', platform_id, period_type, start_date, values }));
  s('ig', '2027-01-04', { reach: 1000, leads: 10, clicks: 100, reactions: 40, saves: 10, followers: 500, revenue: 900, sales: 3 });
  s('ig', '2027-01-11', { reach: 2000, leads: 0, clicks: 100, interactions: 40, followers: 520, revenue: 100, sales: 1 });
  s('vk', '2027-01-04', { reach: 300, leads: 5, clicks: 50 });
  return { d, s };
}
describe('даты', () => {
  it('неделя относится к месяцу своего четверга', () => {
    expect(monthOfWeek('2026-12-28')).toBe('2026-12');
    expect(weeksOfMonth('2027-01')).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
    expect(weeksOfMonth('2026-12')).toHaveLength(5);
    expect(addMonthsDay('2027-01-31', 1)).toBe('2027-02-28');
  });
  it('читает даты и время из таблиц', () => {
    expect(parseDay('04.01.2027')).toBe('2027-01-04');
    expect(parseDay(46391)).toBe('2027-01-04');
    expect(parseDay('31.02.2027')).toBeNull();
    expect(parseTime(0.5)).toBe('12:00');
    expect(parseTime('9:05')).toBe('09:05');
    expect(new Date(zoned('2027-01-04', '12:00', 'Asia/Almaty')).toISOString()).toBe('2027-01-04T07:00:00.000Z');
  });
});
describe('показатели', () => {
  const w = ['2027-01-04', '2027-01-11'];
  it('складывает по правилам ТЗ', () => {
    const { d } = ds(), st = new Stats(d);
    expect(st.total('p', ['ig'], 'reach', w)).toMatchObject({ value: 1500, note: 'в среднем за неделю' });
    expect(st.total('p', ['ig', 'vk'], 'reach', [w[0]])).toMatchObject({ value: 1300, note: 'без учёта пересечений' });
    expect(st.total('p', ['ig'], 'leads', w).value).toBe(10);
    expect(st.total('p', ['ig'], 'followers', w).value).toBe(520);
    expect(st.total('p', ['ig'], 'cr', w).value).toBe(5); // 10 / 200
    expect(st.total('p', ['ig'], 'avg_check', w).value).toBe(250);
    expect(st.total('p', ['ig'], 'er', w).value).toBeCloseTo(3.5); // среднее 5 % и 2 %
  });
  it('пусто и ноль различаются, деления на ноль нет', () => {
    const { d } = ds(), st = new Stats(d);
    expect(st.week('p', ['ig'], 'leads', '2027-01-11')).toBe(0);
    expect(st.week('p', ['vk'], 'leads', '2027-01-11')).toBeNull();
    expect(change(10, 0)).toEqual({ base: 0, diff: 10, pct: null });
    expect(change(10, null).pct).toBeNull();
    expect(fmtPct(-20)).toBe('−20 %');
  });
  it('точный месячный охват заменяет среднее и не сравнивается с неточным', () => {
    const { d, s } = ds();
    s('ig', '2027-01-01', { reach: 2700 }, 'month');
    const st = new Stats(d), p = { kind: 'month', month: '2027-01' } as const;
    expect(st.total('p', ['ig'], 'reach', weeksOfMonth('2027-01'), '2027-01').value).toBe(2700);
    expect(st.baseline('p', ['ig'], 'reach', p, 'prev')).toBeNull();
  });
  it('медиана', () => { expect(median([3, 1, 2])).toBe(2); expect(median([1, 2, 3, 4])).toBe(2.5); expect(median([])).toBeNull(); });
});
it('«Требует внимания» находит все события', () => {
  const { d } = ds(), now = new Date('2027-01-19T09:00:00Z');
  d.options = [rec({ id: 'new', role: 'new' }), rec({ id: 'work', role: 'work' }), rec({ id: 'pub', role: 'published' })];
  d.tasks = [rec({ id: 't', project_id: 'p', title: 'Т', due_date: '2027-01-18', status_id: 'new' })];
  const post = (id: string, date: string, status_id: string) => rec({ id, project_id: 'p', platform_id: 'ig', topic: id, date, time: '12:00', status_id });
  d.posts = [post('угроза', '2027-01-20', 'work'), post('вышло время', '2027-01-18', 'work'), post('без ссылки', '2027-01-17', 'pub')];
  d.posts[0].time = '10:00';
  d.important_dates = [rec({ id: 'd', project_id: null, date: '2027-01-29', title: 'Д' })];
  expect(attention(d, d.projects, now).map((a) => [a.level, a.kind])).toEqual([
    ['red', 'Просрочена задача'], ['red', 'Публикация под угрозой'], ['red', 'Публикация не подтверждена'], ['yellow', 'Важная дата близко'], ['yellow', 'Падение метрики'], ['yellow', 'Нет данных'], ['gray', 'Нет ссылки'],
  ]);
  expect(attention(d, d.projects, new Date('2027-01-12T09:00:00Z')).some((a) => a.kind === 'Нет данных')).toBe(false);
});
it('падение на 20 % и больше загорается', () => {
  const { d } = ds();
  const a = attention(d, d.projects, new Date('2027-01-19T09:00:00Z')).filter((x) => x.kind === 'Падение метрики');
  expect(a).toHaveLength(1);
  expect(a[0].text).toContain('leads −100 %');
});
it('агент ссылок уверен только при совпадении текста', () => {
  const at = Date.UTC(2027, 0, 10, 9), c = { id: 'a', topic: 'Как выбрать зерно', text: 'Как выбрать зерно для дома: три признака', at };
  expect(matchPost({ url: '', text: 'Как выбрать зерно для дома: три признака ☕️ и ещё', at: at + 6e5 }, [c])).toEqual({ id: 'a', sure: true });
  expect(matchPost({ url: '', text: 'Совсем другое', at: at + 6e5 }, [c])).toEqual({ id: 'a', sure: false });
  expect(matchPost({ url: '', text: 'Совсем другое', at: at + 5 * 36e5 }, [c])).toBeNull();
  expect(matchPost({ url: '', text: c.text, at: at + 6e5 }, [c, { ...c, id: 'b' }])!.sure).toBe(false);
});
it('числа и CSV', () => {
  expect(parseNum('1 234,5')).toBe(1234.5);
  expect(parseNum('12 500 ₽')).toBe(12500);
  expect(parseNum('1.234,50')).toBe(1234.5);
  expect(parseNum('—')).toBeNull();
  expect(() => parseNum('много')).toThrow();
  expect(parseCsv('а;б\n"x;""y""";2\n')).toEqual([['а', 'б'], ['x;"y"', '2']]);
});
it('код из приложения по RFC 6238', () => {
  const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  expect(totp(s, 1)).toBe('287082');
  const now = Math.floor(Date.now() / 30000);
  expect(checkTotp(s, totp(s, now))).toBe(now);
  expect(checkTotp(s, totp(s, now), now)).toBeNull();
});
