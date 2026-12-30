import { isDay, monday } from './dates';

export type Role = 'owner' | 'assistant' | 'client';
export type FieldType = 'text' | 'long' | 'int' | 'num' | 'bool' | 'date' | 'time' | 'json' | 'ref';
export interface Field {
  type: FieldType;
  label: string;
  ref?: EntityName;
  required?: boolean;
  /** Внутреннее поле: клиент его не получает, режим показа прячет. */
  internal?: boolean;
  enum?: string[];
  json?: 'array' | 'object';
  max?: number;
}
export interface EntityDef {
  label: string;
  project: 'self' | 'required' | 'optional' | 'none';
  write: Role[];
  /** Кто получает записи этого вида. */
  read?: Role[];
  title: string;
  fields: Record<string, Field>;
}

const OWNER: Role[] = ['owner'];
const TEAM: Role[] = ['owner', 'assistant'];
const t = (label: string, x: Partial<Field> = {}): Field => ({ type: 'text', label, ...x });
const project = (required: boolean): Field => ({ type: 'ref', ref: 'projects', label: 'Проект', required });

export const ENTITIES = {
  projects: {
    label: 'Проект', project: 'self', write: OWNER, title: 'name',
    fields: {
      name: t('Название', { required: true }), logo: t('Логотип'), color: t('Цвет'), country: t('Страна'), currency: t('Валюта'),
      timezone: t('Часовой пояс'), sheet_url: t('Google-таблица', { internal: true }),
      thresholds: { type: 'json', json: 'object', label: 'Пороги', internal: true },
      notes: { type: 'long', label: 'Внутренние заметки', internal: true },
      archived: { type: 'bool', label: 'В архиве' }, is_demo: { type: 'bool', label: 'Пример' }, sort: { type: 'num', label: 'Порядок' },
    },
  },
  platforms: {
    label: 'Площадка', project: 'none', write: OWNER, title: 'name',
    fields: { name: t('Название', { required: true }), color: t('Цвет'), archived: { type: 'bool', label: 'В архиве' }, sort: { type: 'num', label: 'Порядок' } },
  },
  metrics: {
    label: 'Показатель', project: 'none', write: OWNER, title: 'name',
    fields: {
      key: t('Ключ', { required: true }), name: t('Название', { required: true }),
      unit: t('Единица', { enum: ['num', 'pct', 'money'] }),
      agg: t('Как складывается', { enum: ['sum', 'avg', 'last', 'reach', 'calc'] }),
      builtin: { type: 'bool', label: 'Встроенный' }, archived: { type: 'bool', label: 'В архиве' }, sort: { type: 'num', label: 'Порядок' },
    },
  },
  options: {
    label: 'Значение списка', project: 'none', write: OWNER, title: 'name',
    fields: {
      list: t('Список', { required: true, enum: ['task_status', 'post_status', 'format', 'rubric', 'goal'] }),
      name: t('Название', { required: true }), color: t('Цвет'), role: t('Считается как'),
      archived: { type: 'bool', label: 'В архиве' }, sort: { type: 'num', label: 'Порядок' },
    },
  },
  project_platforms: {
    label: 'Площадка проекта', project: 'required', write: OWNER, title: 'platform_id',
    fields: {
      project_id: project(true), platform_id: { type: 'ref', ref: 'platforms', label: 'Площадка', required: true },
      account_url: t('Ссылка на аккаунт'), metric_keys: { type: 'json', json: 'array', label: 'Показатели' }, sort: { type: 'num', label: 'Порядок' },
    },
  },
  stages: {
    label: 'Этап', project: 'required', write: OWNER, title: 'name',
    fields: { project_id: project(true), name: t('Название', { required: true }), color: t('Цвет'), sort: { type: 'num', label: 'Порядок' } },
  },
  sprints: {
    label: 'Спринт', project: 'optional', write: TEAM, title: 'name',
    fields: {
      project_id: project(false), name: t('Название', { required: true }), goal: t('Цель'),
      start_date: { type: 'date', label: 'Начало', required: true }, end_date: { type: 'date', label: 'Конец', required: true },
    },
  },
  tasks: {
    label: 'Задача', project: 'required', write: TEAM, title: 'title',
    fields: {
      project_id: project(true), stage_id: { type: 'ref', ref: 'stages', label: 'Этап' }, sprint_id: { type: 'ref', ref: 'sprints', label: 'Спринт' },
      title: t('Задача', { required: true }), start_date: { type: 'date', label: 'Начало' }, due_date: { type: 'date', label: 'Срок' },
      status_id: { type: 'ref', ref: 'options', label: 'Статус' }, priority: t('Приоритет', { enum: ['low', 'normal', 'high', 'urgent'] }),
      assignee: t('Исполнитель'), description: { type: 'long', label: 'Описание' },
      checklist: { type: 'json', json: 'array', label: 'Чек-лист' }, links: { type: 'json', json: 'array', label: 'Ссылки' },
      post_id: { type: 'ref', ref: 'posts', label: 'Публикация' }, depends_on: { type: 'json', json: 'array', label: 'Зависит от' },
      comment: { type: 'long', label: 'Внутренняя заметка', internal: true },
      repeat: t('Повтор', { enum: ['none', 'day', 'week', 'month'] }), sort: { type: 'num', label: 'Порядок' },
    },
  },
  posts: {
    label: 'Публикация', project: 'required', write: TEAM, title: 'topic',
    fields: {
      project_id: project(true), platform_id: { type: 'ref', ref: 'platforms', label: 'Площадка', required: true },
      date: { type: 'date', label: 'Дата' }, time: { type: 'time', label: 'Время' },
      format_id: { type: 'ref', ref: 'options', label: 'Формат' }, rubric_id: { type: 'ref', ref: 'options', label: 'Рубрика' },
      topic: t('Тема', { required: true }), text: { type: 'long', label: 'Текст' }, media: { type: 'json', json: 'array', label: 'Изображения' },
      goal_id: { type: 'ref', ref: 'options', label: 'Цель' }, cta: t('Призыв к действию'), link_target: t('Ссылка с UTM'),
      status_id: { type: 'ref', ref: 'options', label: 'Статус' }, url: t('Ссылка на публикацию'), url_auto: { type: 'bool', label: 'Ссылку нашёл агент', internal: true },
      date_id: { type: 'ref', ref: 'important_dates', label: 'К важной дате' },
      note: { type: 'long', label: 'Внутренняя заметка', internal: true },
    },
  },
  post_comments: {
    label: 'Комментарий', project: 'required', write: TEAM, read: TEAM, title: 'text',
    fields: { project_id: project(true), post_id: { type: 'ref', ref: 'posts', label: 'Публикация', required: true }, author: t('Автор'), text: { type: 'long', label: 'Текст', required: true } },
  },
  post_stats: {
    label: 'Статистика публикации', project: 'required', write: OWNER, title: 'post_id',
    fields: {
      project_id: project(true), post_id: { type: 'ref', ref: 'posts', label: 'Публикация', required: true }, measured_at: { type: 'date', label: 'Дата замера' },
      reach: { type: 'num', label: 'Охват' }, views: { type: 'num', label: 'Просмотры' }, reactions: { type: 'num', label: 'Реакции' },
      comments: { type: 'num', label: 'Комментарии' }, reposts: { type: 'num', label: 'Репосты' }, saves: { type: 'num', label: 'Сохранения' },
      clicks: { type: 'num', label: 'Переходы' }, leads: { type: 'num', label: 'Заявки' },
    },
  },
  period_stats: {
    label: 'Аналитика', project: 'required', write: OWNER, title: 'start_date',
    fields: {
      project_id: project(true), platform_id: { type: 'ref', ref: 'platforms', label: 'Площадка', required: true },
      period_type: t('Тип периода', { enum: ['week', 'month'], required: true }), start_date: { type: 'date', label: 'Начало', required: true },
      values: { type: 'json', json: 'object', label: 'Цифры' }, comment: { type: 'long', label: 'Комментарий', internal: true },
    },
  },
  important_dates: {
    label: 'Важная дата', project: 'optional', write: TEAM, title: 'title',
    fields: {
      project_id: project(false), date: { type: 'date', label: 'Дата', required: true }, title: t('Событие', { required: true }),
      kind: t('Тип', { enum: ['holiday', 'launch', 'call', 'report', 'other'] }), remind_days: { type: 'int', label: 'За сколько дней напомнить' },
    },
  },
  goals: {
    label: 'Цель', project: 'required', write: OWNER, title: 'metric_key',
    fields: {
      project_id: project(true), platform_id: { type: 'ref', ref: 'platforms', label: 'Площадка' }, metric_key: t('Показатель', { required: true }),
      period_type: t('Период', { enum: ['week', 'month'], required: true }), start_date: { type: 'date', label: 'Начало периода' }, plan: { type: 'num', label: 'План', required: true },
    },
  },
  insights: {
    label: 'Вывод', project: 'required', write: OWNER, title: 'period_key',
    fields: { project_id: project(true), period_key: t('Период', { required: true }), text: { type: 'long', label: 'Текст' }, approved: { type: 'bool', label: 'Утверждён' } },
  },
} as const satisfies Record<string, EntityDef>;

export type EntityName =
  | 'projects' | 'platforms' | 'metrics' | 'options' | 'project_platforms' | 'stages' | 'sprints' | 'tasks' | 'posts' | 'post_comments'
  | 'post_stats' | 'period_stats' | 'important_dates' | 'goals' | 'insights';
export const ENTITY_NAMES = Object.keys(ENTITIES) as EntityName[];
export const def = (e: EntityName): EntityDef => ENTITIES[e] as EntityDef;
export const isEntity = (x: unknown): x is EntityName => typeof x === 'string' && Object.hasOwn(ENTITIES, x);

export type Rec = { id: string; created_at: string; updated_at: string; deleted_at?: string | null; [k: string]: any };
export type Dataset = Record<EntityName, Rec[]>;
export const emptyDataset = () => Object.fromEntries(ENTITY_NAMES.map((e) => [e, []])) as unknown as Dataset;

/** Кто ссылается на запись: нужно, чтобы не удалить используемое. */
export const USED_BY: Partial<Record<EntityName, [EntityName, string][]>> = {
  options: [['tasks', 'status_id'], ['posts', 'status_id'], ['posts', 'format_id'], ['posts', 'rubric_id'], ['posts', 'goal_id']],
  platforms: [['posts', 'platform_id'], ['period_stats', 'platform_id'], ['project_platforms', 'platform_id'], ['goals', 'platform_id']],
  stages: [['tasks', 'stage_id']],
};

export class InputError extends Error {}

/** Приводит значение поля к типу и проверяет его. */
export function clean(entity: EntityName, name: string, v: any): any {
  const f = def(entity).fields[name];
  if (!f) throw new InputError(`Неизвестное поле «${name}»`);
  const bad = (why: string) => new InputError(`${f.label}: ${why}`);
  if (v === undefined || v === null || v === '') {
    if (f.required) throw bad('заполните поле');
    return f.type === 'bool' ? false : null;
  }
  switch (f.type) {
    case 'text': case 'long': case 'ref': {
      const s = String(v);
      if (s.length > (f.type === 'long' ? 20000 : 1000)) throw bad('слишком длинный текст');
      if (f.enum && !f.enum.includes(s)) throw bad('недопустимое значение');
      if (f.required && !s.trim()) throw bad('заполните поле');
      return s;
    }
    case 'num': case 'int': {
      const n = Number(v);
      if (!Number.isFinite(n)) throw bad('нужно число');
      return f.type === 'int' ? Math.round(n) : n;
    }
    case 'bool': return v === true || v === 'true';
    case 'date':
      if (!isDay(v)) throw bad('нужна дата');
      return v;
    case 'time':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw bad('нужно время ЧЧ:ММ');
      return v;
    case 'json': {
      if (typeof v !== 'object' || Array.isArray(v) !== (f.json === 'array')) throw bad('неверный формат');
      if (JSON.stringify(v).length > 100000) throw bad('слишком много данных');
      if (entity === 'period_stats' && name === 'values') {
        const out: Record<string, number> = {};
        for (const [k, x] of Object.entries(v)) {
          if (x === null || x === '') continue;
          if (typeof x !== 'number' || !Number.isFinite(x)) throw bad('нужны числа');
          out[k] = x;
        }
        return out;
      }
      return v;
    }
  }
}
/** Начало периода: неделя — понедельник, месяц — первое число. */
export const periodStart = (type: string, d: string) => (type === 'month' ? d.slice(0, 7) + '-01' : monday(d));

export const DEFAULT_THRESHOLDS = { hours: 24, days: 14, drop: 20 };
export const thresholds = (p?: Rec) => ({ ...DEFAULT_THRESHOLDS, ...(p?.thresholds || {}) }) as typeof DEFAULT_THRESHOLDS;

export const PRIORITY: Record<string, string> = { urgent: 'Срочно', high: 'Высокий', normal: 'Обычный', low: 'Низкий' };
export const REPEAT: Record<string, string> = { none: 'Не повторять', day: 'Каждый день', week: 'Каждую неделю', month: 'Каждый месяц' };
export const DATE_KIND: Record<string, string> = { holiday: 'Праздник', launch: 'Запуск', call: 'Созвон', report: 'Сдача отчёта', other: 'Другое' };
export const LISTS: Record<string, string> = { task_status: 'Статусы задач', post_status: 'Статусы публикаций', format: 'Форматы', rubric: 'Рубрики', goal: 'Цели публикаций' };
export const STATUS_ROLES: Record<string, Record<string, string>> = {
  task_status: { new: 'Новая', work: 'В работе', review: 'На согласовании', done: 'Готово', hold: 'Отложена' },
  post_status: { idea: 'Идея', work: 'В работе', review: 'На согласовании', ready: 'Готово', planned: 'Запланировано', published: 'Опубликовано', cancelled: 'Отменено' },
};
export const AGG: Record<string, string> = { sum: 'Сумма', avg: 'Среднее', last: 'Последнее значение', reach: 'Среднее за неделю (не суммируется)', calc: 'Считается по формуле' };
export const UNIT: Record<string, string> = { num: 'Число', pct: 'Процент', money: 'Деньги' };

export const BUILTIN_METRICS: [string, string, string, string][] = [
  ['reach', 'Охват', 'num', 'reach'], ['views', 'Просмотры', 'num', 'sum'], ['followers', 'Подписчики', 'num', 'last'],
  ['interactions', 'Взаимодействия', 'num', 'sum'], ['reactions', 'Реакции', 'num', 'sum'], ['comments', 'Комментарии', 'num', 'sum'],
  ['reposts', 'Репосты', 'num', 'sum'], ['saves', 'Сохранения', 'num', 'sum'], ['er', 'Вовлечённость', 'pct', 'calc'],
  ['clicks', 'Переходы на сайт', 'num', 'sum'], ['leads', 'Заявки', 'num', 'sum'], ['cr', 'Конверсия в заявку', 'pct', 'calc'],
  ['sales', 'Продажи, шт.', 'num', 'sum'], ['revenue', 'Сумма продаж', 'money', 'sum'], ['avg_check', 'Средний чек', 'money', 'calc'],
];
export const DEFAULT_METRIC_KEYS = ['reach', 'views', 'followers', 'interactions', 'er', 'clicks', 'leads', 'cr', 'sales', 'revenue', 'avg_check'];
export const DEFAULT_PLATFORMS: [string, string][] = [
  ['Instagram', '#C2608F'], ['ВКонтакте', '#3E75C9'], ['Telegram', '#3AA0CF'], ['TikTok', '#4A5568'], ['YouTube', '#C4524A'],
];
export const DEFAULT_OPTIONS: [string, string, string, string | null][] = [
  ['task_status', 'Новая', '#8CA3B8', 'new'], ['task_status', 'В работе', '#34729F', 'work'], ['task_status', 'На согласовании', '#B98A2E', 'review'],
  ['task_status', 'Готово', '#1F7A50', 'done'], ['task_status', 'Отложена', '#9A8FA8', 'hold'],
  ['post_status', 'Идея', '#9A8FA8', 'idea'], ['post_status', 'В работе', '#34729F', 'work'], ['post_status', 'На согласовании', '#B98A2E', 'review'],
  ['post_status', 'Готово', '#3E9C8F', 'ready'], ['post_status', 'Запланировано', '#5B7FD1', 'planned'], ['post_status', 'Опубликовано', '#1F7A50', 'published'], ['post_status', 'Отменено', '#8CA3B8', 'cancelled'],
  ['format', 'Пост', '#34729F', null], ['format', 'Карусель', '#7A6FC4', null], ['format', 'Рилс', '#C2608F', null], ['format', 'Сторис', '#B98A2E', 'story'], ['format', 'Видео', '#C4524A', null], ['format', 'Статья', '#3E9C8F', null],
  ['rubric', 'Экспертное', '#34729F', null], ['rubric', 'Закулисье', '#C2608F', null], ['rubric', 'Отзывы', '#1F7A50', null], ['rubric', 'Продажи', '#B98A2E', null], ['rubric', 'Развлечение', '#7A6FC4', null],
  ['goal', 'Охват', '#34729F', null], ['goal', 'Вовлечение', '#C2608F', null], ['goal', 'Прогрев', '#B98A2E', null], ['goal', 'Заявки', '#3E9C8F', null], ['goal', 'Продажи', '#1F7A50', null],
];
export const CURRENCIES = ['RUB', 'USD', 'EUR', 'KZT', 'BYN', 'UZS', 'GEL', 'AMD', 'AED', 'TRY', 'GBP', 'KGS'];
