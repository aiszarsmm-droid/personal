import type { Writer } from './data';
import { DEFAULT_METRIC_KEYS, type Dataset } from '@/shared/entities';
import { addDays, monday, todayIn } from '@/shared/dates';

/** Три примерных проекта с разными площадками и валютами, 8+ недель цифр. Помечены как «Пример». */
export async function fillDemo(w: Writer, ds: Dataset) {
  const today = todayIn('Europe/Moscow'), week = monday(today);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const opt = (list: string, name: string) => ds.options.find((o) => o.list === list && o.name === name)?.id ?? ds.options.find((o) => o.list === list)?.id;
  const st = (list: string, role: string) => ds.options.find((o) => o.list === list && o.role === role)?.id;
  const plat = async (name: string) => ds.platforms.find((p) => p.name === name)?.id ?? (await w.create('platforms', { name, color: '#34729F' })).id;
  const P = [
    { name: 'Пример: кофейня «Утро»', color: '#34729F', country: 'Россия', currency: 'RUB', timezone: 'Europe/Moscow', pl: [['Instagram', 9000], ['ВКонтакте', 5200], ['Telegram', 1800]], check: 640 },
    { name: 'Пример: студия Lumi', color: '#C2608F', country: 'Казахстан', currency: 'KZT', timezone: 'Asia/Almaty', pl: [['Instagram', 14000], ['TikTok', 31000]], check: 18500 },
    { name: 'Пример: школа Nord', color: '#3E9C8F', country: 'Германия', currency: 'EUR', timezone: 'Europe/Berlin', pl: [['YouTube', 22000], ['Telegram', 4100], ['Instagram', 6400]], check: 120 },
  ] as const;
  const topics = [['Как выбрать первый раз', 'Экспертное', 'Карусель'], ['Один день команды', 'Закулисье', 'Рилс'], ['Отзыв недели', 'Отзывы', 'Пост'], ['Предложение до воскресенья', 'Продажи', 'Сторис'], ['Пять частых ошибок', 'Экспертное', 'Рилс'], ['Угадай по фото', 'Развлечение', 'Пост'], ['Что изменилось за месяц', 'Закулисье', 'Пост']];
  const goals = ['Охват', 'Вовлечение', 'Прогрев', 'Заявки', 'Продажи'];
  await w.create('sprints', { name: `Спринт ${week.slice(8)}.${week.slice(5, 7)}`, goal: 'Закрыть аналитику и согласовать план на неделю', start_date: week, end_date: addDays(week, 6) });
  for (const [pi, p] of P.entries()) {
    const pr = await w.create('projects', { name: p.name, color: p.color, country: p.country, currency: p.currency, timezone: p.timezone, is_demo: true, sort: pi, notes: 'Примерные данные. Проект можно удалить.' });
    const stages: string[] = [];
    for (const [i, n] of ['Стратегия', 'Контент', 'Аналитика'].entries()) stages.push((await w.create('stages', { project_id: pr.id, name: n, color: ['#7A6FC4', '#34729F', '#3E9C8F'][i], sort: i })).id);
    for (const [k, [name, scale]] of p.pl.entries()) {
      const pl = await plat(name);
      await w.create('project_platforms', { project_id: pr.id, platform_id: pl, metric_keys: DEFAULT_METRIC_KEYS, sort: k });
      for (let i = 12; i >= 1; i--) {
        const wave = 1 + 0.03 * (12 - i) + (rnd() - 0.5) * 0.28 - (i === 1 && pi === 1 && k === 0 ? 0.42 : 0), reach = Math.round(scale * wave), clicks = Math.round(reach * (0.012 + rnd() * 0.008)), leads = Math.round(clicks * (0.12 + rnd() * 0.08)), sales = Math.round(leads * (0.3 + rnd() * 0.2));
        if (i === 1 && pi === 2 && k === 2) continue; // незаполненная неделя: видно, как работает предупреждение
        await w.create('period_stats', { project_id: pr.id, platform_id: pl, period_type: 'week', start_date: addDays(week, -7 * i), values: { reach, views: Math.round(reach * (1.6 + rnd())), followers: Math.round(scale * 0.7 + (12 - i) * scale * 0.012), interactions: Math.round(reach * (0.035 + rnd() * 0.03)), clicks, leads, sales, revenue: Math.round(sales * p.check * (0.85 + rnd() * 0.3)) } });
      }
      for (let d = -63; d <= 11; d += 3 + ((k + pi) % 2)) {
        const date = addDays(today, d), [topic, rub, form] = topics[Math.floor(rnd() * topics.length)], past = d < 0, miss = d > -4 && past && k === 1;
        const role = past ? (miss ? 'planned' : 'published') : d < 3 ? (k === 0 ? 'work' : 'planned') : ['idea', 'work', 'review', 'ready'][Math.floor(rnd() * 4)];
        const post = await w.create('posts', { project_id: pr.id, platform_id: pl, date, time: ['10:00', '12:30', '18:00', '19:30'][Math.floor(rnd() * 4)], format_id: opt('format', form), rubric_id: opt('rubric', rub), topic, text: `${topic}. Это примерный текст публикации: в нём первая фраза цепляет внимание, дальше идут три коротких довода и вопрос читателям.\n\nЗамените его своим.`, goal_id: opt('goal', goals[Math.floor(rnd() * 5)]), cta: 'Написать в сообщения', status_id: st('post_status', role), url: past && !miss && rnd() > 0.12 ? `https://example.com/post/${pi}${k}${d + 100}` : null });
        if (past && !miss) { const r = Math.round((scale as number) * (0.25 + rnd() * 0.5)); await w.create('post_stats', { project_id: pr.id, post_id: post.id, measured_at: addDays(date, Math.min(3, -d)), reach: r, views: Math.round(r * 1.5), reactions: Math.round(r * 0.04), comments: Math.round(r * 0.006), reposts: Math.round(r * 0.005), saves: Math.round(r * 0.011), clicks: Math.round(r * 0.012), leads: Math.round(r * 0.0015) }); }
      }
      await w.create('goals', { project_id: pr.id, platform_id: pl, metric_key: 'reach', period_type: 'week', plan: Math.round((scale as number) * 1.2) });
    }
    for (const [m, plan] of [['leads', 140 + pi * 40], ['sales', 55 + pi * 20]] as const) await w.create('goals', { project_id: pr.id, metric_key: m, period_type: 'month', plan });
    const T: [string, number, number, number, string, string, string?][] = [['Собрать контент-план на две недели', 1, -6, 0, 'work', 'high'], ['Согласовать тексты с клиентом', 1, 0, 2, 'review', 'normal'], ['Заполнить аналитику за неделю', 2, 0, pi === 0 ? -1 : 0, 'new', 'urgent', 'week'], ['Обновить карту аудитории', 0, -12, -4, 'done', 'normal'], ['Снять материалы для рилс', 1, 3, 8, 'new', 'normal'], ['Подготовить месячный отчёт', 2, 6, 12, 'new', 'high']];
    let prev: string | null = null;
    for (const [title, s, a, b, role, priority, repeat] of T) {
      const t = await w.create('tasks', { project_id: pr.id, stage_id: stages[s], title, start_date: addDays(today, Math.min(a, b)), due_date: addDays(today, b), status_id: st('task_status', role), priority, repeat: repeat || 'none', depends_on: title.startsWith('Согласовать') && prev ? [prev] : [], checklist: title.startsWith('Собрать') ? [{ text: 'Темы', done: true }, { text: 'Тексты', done: false }] : [] });
      prev = t.id;
    }
    await w.create('important_dates', { project_id: pr.id, title: ['Новое меню', 'Запуск курса макияжа', 'День открытых дверей'][pi], date: addDays(today, 9 + pi * 5), kind: 'launch', remind_days: 14 });
  }
  await w.create('important_dates', { title: 'Сдача отчётов клиентам', date: addDays(today, 6), kind: 'report', remind_days: 7 });
}
