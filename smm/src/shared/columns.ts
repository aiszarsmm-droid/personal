import type { EntityName, Rec } from './entities';

export type ColKind = 'id' | 'text' | 'date' | 'time' | 'num' | 'bool' | 'project' | 'platform' | 'stage' | 'sprint' | 'post' | 'media' | 'tasks' | 'metric' | 'metrics' | 'task_status' | 'post_status' | 'format' | 'rubric' | 'goal' | 'priority' | 'period_type' | 'date_kind';
export interface Col { key: string; title: string; kind: ColKind; alias?: string[]; required?: boolean }
export interface SheetDef { entity: EntityName; title: string; alias: string[]; cols: Col[] }

const c = (key: string, title: string, kind: ColKind = 'text', alias: string[] = [], required = false): Col => ({ key, title, kind, alias, required });
const P = c('project_id', 'Проект', 'project', ['клиент', 'бренд', 'project']);

/** Листы из ТЗ. По ним собирается шаблон, выгрузка, импорт файла и сопоставление Google-таблицы. */
export const SHEETS: SheetDef[] = [
  { entity: 'projects', title: 'Проекты', alias: ['проект', 'projects', 'клиенты'], cols: [
    c('id', 'ID', 'id'), c('name', 'Название', 'text', ['проект', 'клиент', 'имя', 'name'], true), c('country', 'Страна', 'text', ['country']), c('currency', 'Валюта', 'text', ['currency']),
    c('timezone', 'Часовой пояс', 'text', ['timezone', 'пояс']), c('color', 'Цвет', 'text', ['color']), c('active', 'Активен', 'bool', ['активный', 'active'])] },
  { entity: 'project_platforms', title: 'Площадки', alias: ['площадка', 'platforms', 'соцсети', 'аккаунты'], cols: [
    { ...P, required: true }, c('platform_id', 'Площадка', 'platform', ['соцсеть', 'платформа', 'канал'], true), c('account_url', 'Ссылка на аккаунт', 'text', ['ссылка', 'аккаунт', 'url']), c('metric_keys', 'Показатели', 'metrics', ['метрики']), c('sort', 'Порядок', 'num')] },
  { entity: 'tasks', title: 'Задачи', alias: ['задача', 'tasks', 'задачник', 'todo'], cols: [
    c('id', 'ID', 'id'), P, c('stage_id', 'Этап', 'stage', ['stage']), c('title', 'Задача', 'text', ['название', 'что сделать', 'task', 'дело'], true), c('start_date', 'Начало', 'date', ['старт', 'дата начала']),
    c('due_date', 'Срок', 'date', ['дедлайн', 'дата', 'до', 'deadline', 'конец']), c('status_id', 'Статус', 'task_status', ['status', 'состояние']), c('priority', 'Приоритет', 'priority', ['важность']),
    c('assignee', 'Исполнитель', 'text', ['ответственный', 'кто']), c('sprint_id', 'Спринт', 'sprint'), c('depends_on', 'Зависит от', 'tasks', ['зависимость']), c('post_id', 'ID публикации', 'post'), c('comment', 'Комментарий', 'text', ['заметка', 'примечание']), c('description', 'Описание')] },
  { entity: 'posts', title: 'Контент-план', alias: ['контент', 'контентплан', 'публикации', 'посты', 'content', 'кп'], cols: [
    c('id', 'ID', 'id'), P, c('date', 'Дата', 'date', ['дата публикации', 'дата выхода', 'день', 'date']), c('time', 'Время', 'time', ['time', 'время публикации']), c('platform_id', 'Площадка', 'platform', ['соцсеть', 'платформа', 'канал'], true),
    c('format_id', 'Формат', 'format', ['тип', 'вид']), c('rubric_id', 'Рубрика', 'rubric', ['категория']), c('topic', 'Тема', 'text', ['заголовок', 'название', 'идея'], true), c('text', 'Текст', 'text', ['описание', 'текст поста', 'контент']),
    c('media', 'Изображение', 'media', ['картинка', 'фото', 'визуал', 'медиа', 'обложка']), c('goal_id', 'Цель', 'goal'), c('status_id', 'Статус', 'post_status', ['status']), c('url', 'Ссылка', 'text', ['ссылка на публикацию', 'ссылка на пост', 'url', 'линк']), c('cta', 'Призыв к действию', 'text', ['cta', 'призыв'])] },
  { entity: 'period_stats', title: 'Аналитика', alias: ['статистика', 'analytics', 'метрики', 'показатели', 'цифры'], cols: [
    P, c('platform_id', 'Площадка', 'platform', ['соцсеть', 'платформа', 'канал'], true), c('period_type', 'Тип периода', 'period_type', ['тип']), c('start_date', 'Начало', 'date', ['неделя', 'начало недели', 'период', 'дата', 'месяц'], true), c('comment', 'Комментарий', 'text', ['заметка'])] },
  { entity: 'post_stats', title: 'Статистика публикаций', alias: ['статистика постов', 'post stats'], cols: [
    c('post_id', 'ID публикации', 'post', ['id', 'id поста', 'публикация'], true), c('measured_at', 'Дата замера', 'date', ['дата']), c('reach', 'Охват', 'num', ['reach']), c('views', 'Просмотры', 'num', ['views']), c('reactions', 'Реакции', 'num', ['лайки', 'likes']),
    c('comments', 'Комментарии', 'num'), c('reposts', 'Репосты', 'num', ['shares']), c('saves', 'Сохранения', 'num', ['saves']), c('clicks', 'Переходы', 'num', ['клики']), c('leads', 'Заявки', 'num', ['лиды'])] },
  { entity: 'important_dates', title: 'Важные даты', alias: ['даты', 'события', 'праздники', 'инфоповоды'], cols: [
    c('id', 'ID', 'id'), c('date', 'Дата', 'date', ['день'], true), P, c('title', 'Событие', 'text', ['название', 'праздник', 'инфоповод'], true), c('kind', 'Тип', 'date_kind'), c('remind_days', 'За сколько дней напомнить', 'num', ['напомнить', 'дней'])] },
  { entity: 'goals', title: 'Цели', alias: ['план', 'планы', 'kpi', 'goals'], cols: [
    { ...P }, c('platform_id', 'Площадка', 'platform', ['соцсеть']), c('metric_key', 'Показатель', 'metric', ['метрика'], true), c('period_type', 'Период', 'period_type', ['тип периода']), c('start_date', 'Начало периода', 'date', ['начало']), c('plan', 'План', 'num', ['цель', 'значение'], true)] },
];
const METRIC_ALIAS: Record<string, string[]> = {
  reach: ['reach', 'охваты'], views: ['views', 'показы'], followers: ['followers', 'подписчиков'], interactions: ['вовлечения', 'активности'], reactions: ['лайки', 'likes'], comments: ['комменты'], reposts: ['shares'], saves: ['сохранили'],
  clicks: ['переходы', 'клики', 'переходы в сайт'], leads: ['лиды', 'leads', 'обращения'], sales: ['продажи', 'продаж', 'количество продаж', 'заказы'], revenue: ['выручка', 'оборот', 'сумма', 'доход', 'продажи руб'],
};
export const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
export const sheetDef = (e: string) => SHEETS.find((s) => s.entity === e);

/** Колонки вида данных; для аналитики к ним добавляются все вводимые показатели платформы. */
export function columnsFor(e: string, metrics: Rec[]): Col[] {
  const d = sheetDef(e);
  if (!d) return [];
  if (e !== 'period_stats') return d.cols;
  const m = metrics.filter((x) => x.agg !== 'calc').map((x) => c('metric:' + x.key, x.name, 'num', METRIC_ALIAS[x.key]));
  return [...d.cols.slice(0, 4), ...m, d.cols[4]];
}
export function guessMapping(e: string, header: string[], metrics: Rec[]): { mapping: Record<string, string>; score: number } {
  const cols = columnsFor(e, metrics), mapping: Record<string, string> = {}, used = new Set<number>();
  let score = 0;
  for (const pass of [0, 1]) for (const col of cols) {
    if (mapping[col.key]) continue;
    const names = pass ? (col.alias || []).map(norm) : [norm(col.title)];
    const i = header.findIndex((h, n) => !used.has(n) && !!h && names.includes(norm(h)));
    if (i >= 0) { mapping[col.key] = header[i]; used.add(i); score += pass ? 1 : 1.5; }
  }
  if (cols.some((x) => x.required && !mapping[x.key])) score -= 3;
  return { mapping, score };
}
export function guessSheet(name: string, rows: unknown[][], metrics: Rec[]) {
  const n = norm(name);
  let best = { entity: '', headerRow: 1, mapping: {} as Record<string, string>, score: 0 };
  rows.slice(0, 10).forEach((r, i) => {
    const header = r.map((x) => String(x ?? '').trim());
    for (const s of SHEETS) {
      const g = guessMapping(s.entity, header, metrics);
      const bonus = norm(s.title) === n ? 6 : s.alias.some((a) => n === norm(a)) ? 5 : s.alias.some((a) => n.includes(norm(a))) || n.includes(norm(s.title)) ? 2 : 0;
      const score = g.score + (g.score > 0 ? bonus : 0);
      if (score > best.score) best = { entity: s.entity, headerRow: i + 1, mapping: g.mapping, score };
    }
  });
  return best.score >= 2 ? best : { ...best, entity: '', mapping: {} };
}
