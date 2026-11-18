import { useEffect, useState } from 'react';

import PublishedAnalysisList from './PublishedAnalysisList';
import { INDICATOR_MAP } from '../lib/analysis-indicators';
import { withBase } from '../lib/paths';

const pesos = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const examples = [
  {
    indicator: 'E07', format: pesos,
    question: 'Si baja la inflación, ¿por qué sube la cuenta?',
    premise: 'Una compra de $10.000 subió un 10 % el primer año. ¿Cuánto pagarías si la inflación bajara al 2 % el segundo?',
    title: 'Precio de la misma compra', labels: ['Al inicio', 'Año 1', 'Año 2'],
    control: 'Inflación del segundo año', initial: 4, max: 10, ceiling: 12100,
    values: (rate: number) => [10000, 11000, 11000 * (1 + rate / 100)],
  },
  {
    indicator: 'E01', format: new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 }),
    question: '¿Una subida del 20 % borra una caída del 20 %?',
    premise: 'El PIB real cae de 100 a 80 puntos. ¿Cuánto tendría que crecer la economía para volver al nivel inicial?',
    title: 'PIB real · índice base 100', labels: ['Al inicio', 'Tras la baja', 'Tras el alza'],
    control: 'Alza después de la caída', initial: 20, max: 40, ceiling: 112,
    values: (rate: number) => [100, 80, 80 * (1 + rate / 100)],
  },
  {
    indicator: 'E05', format: pesos,
    question: '¿Puede subir tu sueldo y alcanzarte para menos?',
    premise: 'Ganas $500.000 y los precios suben un 8 %. Ajusta tu aumento de sueldo y descubre cuánto podrías comprar a precios del año pasado.',
    title: 'Tu sueldo en pesos', labels: ['Año pasado', 'Nuevo sueldo', 'Poder de compra'],
    control: 'Aumento de sueldo', initial: 4, max: 16, ceiling: 580000,
    values: (rate: number) => [500000, 500000 * (1 + rate / 100), 500000 * (1 + rate / 100) / 1.08],
  },
];

export default function HomeExploration() {
  const [order, setOrder] = useState([0, 1, 2]);
  const [position, setPosition] = useState(0);
  const [rotating, setRotating] = useState(false);
  const example = examples[order[position]];

  useEffect(() => {
    const shuffled = examples.map((_, index) => index);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setOrder(shuffled);
    setRotating(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setPosition(current => (current + 1) % examples.length);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [rotating]);

  return <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 py-8 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:py-14">
    <div>
      <h1 id="portada" className="max-w-[19ch] text-balance text-4xl leading-[1.04] font-bold tracking-tight sm:text-5xl lg:text-6xl">{example.question}</h1>
      <p className="mt-4 max-w-[45ch] text-lg leading-snug">{example.premise}</p>
      <div className="mt-6 border-t border-primary-content/40 pt-4" onFocus={() => setRotating(false)} onPointerDown={() => setRotating(false)}>
        <h2 className="mb-2 text-lg font-bold">Análisis con {INDICATOR_MAP.get(example.indicator)}</h2>
        <PublishedAnalysisList key={example.indicator} indicator={example.indicator} />
        <nav aria-label="Seguir explorando este indicador" className="mt-4 flex flex-wrap gap-x-5 gap-y-3">
          <a className="link font-semibold underline-offset-4" href={withBase(`/indicators/${example.indicator}/data`)}>Ver la serie</a>
          <a className="link font-semibold underline-offset-4" href={withBase(`/analisis/nuevo?indicador=${example.indicator}`)}>Crear un análisis con este indicador</a>
        </nav>
      </div>
    </div>
    <div className="min-w-0">
      <Experiment key={order[position]} example={example} pause={() => setRotating(false)} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
        <button className="btn btn-ghost text-inherit" onClick={() => {
          setRotating(false);
          setPosition((position + 1) % examples.length);
        }}>Otra pregunta <span aria-hidden="true">→</span></button>
        <button className="btn btn-ghost text-inherit" onClick={() => setRotating(!rotating)}>
          {rotating ? 'Pausar rotación' : 'Activar rotación'}
        </button>
      </div>
    </div>
  </div>;
}

function Experiment({ example, pause }: { example: typeof examples[number], pause: () => void }) {
  const [rate, setRate] = useState(example.initial);
  return <figure onFocus={pause} onPointerDown={pause} className="bg-base-100 p-5 text-base-content sm:p-7">
    <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-base-300 pb-3">
      <strong className="text-xl">{example.title}</strong><span className="text-sm">Simulación</span>
    </figcaption>
    <dl className="space-y-3 py-5">
      {example.values(rate).map((value, index) => <div key={example.labels[index]}>
        <div className="flex justify-between gap-2 text-sm">
          <dt>{example.labels[index]}</dt><dd className="font-semibold tabular-nums">{example.format.format(value)}</dd>
        </div>
        <div className="mt-1 h-4 bg-base-200" aria-hidden="true">
          <div className={index === 2 ? 'h-full bg-primary' : 'h-full bg-secondary/60'} style={{ width: `${100 * value / example.ceiling}%` }} />
        </div>
      </div>)}
    </dl>
    <label htmlFor="exploration-rate" className="flex justify-between gap-2 border-t border-base-300 pt-4 font-semibold">
      {example.control}<span className="shrink-0 tabular-nums">{rate} %</span>
    </label>
    <input id="exploration-rate" type="range" min="0" max={example.max} value={rate} aria-valuetext={`${rate} por ciento`}
      onChange={e => setRate(Number(e.target.value))} className="range range-primary range-sm mt-3 w-full" />
    <output className="sr-only" htmlFor="exploration-rate">{example.labels[2]}: {example.format.format(example.values(rate)[2])}</output>
  </figure>;
}
