import { useEffect, useState } from 'react';
import { withBase } from '../lib/paths';
import { supabase, type Analysis } from '../lib/supabase';

type Summary = Pick<Analysis, 'id' | 'title' | 'description'>;

export default function PublishedAnalysisList({ indicator }: { indicator?: string }) {
  const [items, setItems] = useState<Summary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const query = indicator
          ? supabase.from('analysis').select('id,title,description,analysis_indicators!inner(indicator_id)')
              .eq('analysis_indicators.indicator_id', indicator)
          : supabase.from('analysis').select('id,title,description');
        const { data, error } = await query.eq('status', 'public')
          .order('created_at', { ascending: false }).order('id').limit(indicator ? 2 : 6)
          .abortSignal(controller.signal);
        if (error) throw error;
        if (!controller.signal.aborted) setItems(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, indicator]);

  if (failed) return <div className="flex flex-wrap items-center gap-3">
    <p role="status">No se pudieron cargar los análisis.</p>
    <button className="btn btn-outline btn-sm" onClick={() => {
      setFailed(false);
      setAttempt(value => value + 1);
    }}>Reintentar</button>
  </div>;
  if (!items) return <p role="status">Cargando análisis…</p>;
  if (!items.length && indicator) return <p role="status">Todavía no hay análisis publicados con este indicador.</p>;
  if (!items.length) return <p role="status">Aún no hay análisis publicados. Puedes <a className="link" href="#indicadores">explorar los indicadores</a>.</p>;

  return <ul className="divide-y divide-base-300">
    {items.map(item => <li key={item.id} className="py-3 wrap-anywhere">
      <a className="link text-lg font-semibold underline-offset-4" href={withBase(`/analisis?id=${encodeURIComponent(item.id)}`)}>{item.title}</a>
      {!indicator && item.description && <p className="mt-1 line-clamp-2 max-w-prose">{item.description}</p>}
    </li>)}
  </ul>;
}
