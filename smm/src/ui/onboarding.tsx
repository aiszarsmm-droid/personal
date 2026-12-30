'use client';
import { useState } from 'react';
import { Download, FolderPlus, Sparkles } from 'lucide-react';
import { api, attempt, useStore, useView } from './store';
import { Card } from './kit';
import { DropZone } from './import';
import { ProjectForm } from './settings-projects';

/** Первый экран новой платформы: приложить файл, создать проект руками или посмотреть пример. */
export function Onboarding() {
  const s = useStore(), v = useView(), [add, setAdd] = useState(false), [busy, setBusy] = useState(false);
  return <div className="mx-auto grid max-w-3xl gap-5 py-4 sm:py-10"><div><h1 className="text-3xl">Здравствуйте, {v.boot?.me.name}</h1><p className="mt-2 text-lg text-mute">Приложите таблицу с проектами, задачами, контент-планом или цифрами. Платформа разложит всё по разделам.</p></div>
    <DropZone big onFile={(f) => s.set({ file: f })} />
    <div className="grid gap-4 sm:grid-cols-3"><Card><a className="block" href="/api/template.xlsx"><Download className="mb-2 text-accent" /><b className="block font-semibold">Скачать шаблон</b><span className="text-mute">Готовые листы с примером заполнения</span></a></Card><Card><button className="block w-full text-left" onClick={() => setAdd(true)}><FolderPlus className="mb-2 text-accent" /><b className="block font-semibold">Создать проект</b><span className="text-mute">Начать с чистого листа, без файла</span></button></Card><Card><button className="block w-full text-left" disabled={busy} onClick={async () => { setBusy(true); if (await attempt(() => api('demo', 'POST', {}), 'Добавлены три примерных проекта')) await s.load(); setBusy(false); }}><Sparkles className="mb-2 text-accent" /><b className="block font-semibold">{busy ? 'Создаём…' : 'Посмотреть пример'}</b><span className="text-mute">Три выдуманных проекта, их легко удалить</span></button></Card></div>
    {add && <ProjectForm onClose={() => setAdd(false)} />}</div>;
}
