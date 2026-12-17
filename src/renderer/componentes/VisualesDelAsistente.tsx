// Los gráficos y tableros que dibuja el asistente con IA en el chat. SVG propio, sin librerías: lo que
// llega ya fue validado por el proceso principal (`validarGrafico`), pero igual se dibuja a la defensiva.
//
// Son interactivos: se pasa el mouse para ver el valor, y se prenden o apagan las series tocando la
// leyenda. No tienen botón de descarga ni exportan nada: eso es sólo de la IA avanzada.
import { useMemo, useState } from 'react'
import type { GraficoDelAsistente, VisualDelAsistente } from '../../shared/asistente'
import { cx } from './ui'

const COLORES = ['#1d4e89', '#e07a1f', '#2a9d8f', '#b5446e', '#6a5acd', '#8a8f98']

function numero(valor: number, unidad: string): string {
  const texto = Math.abs(valor) >= 1000 ? valor.toLocaleString('es-AR', { maximumFractionDigits: 0 }) : valor.toLocaleString('es-AR', { maximumFractionDigits: 2 })
  return unidad === '%' ? `${texto}%` : `${unidad}${texto}`
}

export function GraficoInteractivo({ grafico }: { grafico: GraficoDelAsistente }) {
  const [apagadas, setApagadas] = useState<Set<number>>(new Set())
  const [punto, setPunto] = useState<number | null>(null)
  const ancho = 360
  const alto = 190
  const margen = { izq: 38, der: 8, arr: 10, aba: 34 }

  const activas = useMemo(() => grafico.series.map((serie, i) => ({ serie, i })).filter(({ i }) => !apagadas.has(i)), [grafico.series, apagadas])
  const maximo = Math.max(1, ...activas.flatMap(({ serie }) => serie.valores))
  const minimo = Math.min(0, ...activas.flatMap(({ serie }) => serie.valores))
  const n = grafico.etiquetas.length
  const util = { w: ancho - margen.izq - margen.der, h: alto - margen.arr - margen.aba }
  const y = (v: number) => margen.arr + util.h - ((v - minimo) / (maximo - minimo || 1)) * util.h
  const x = (k: number) => margen.izq + (n === 1 ? util.w / 2 : (k / (n - 1)) * util.w)
  const banda = util.w / n

  const alternar = (i: number) =>
    setApagadas((previas) => {
      const nuevas = new Set(previas)
      if (nuevas.has(i)) nuevas.delete(i)
      else if (nuevas.size < grafico.series.length - 1) nuevas.add(i)
      return nuevas
    })

  const leyenda = (
    <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 pt-1">
      {grafico.series.map((serie, i) => (
        <button
          key={serie.nombre + i}
          type="button"
          onClick={() => alternar(i)}
          className={cx('flex items-center gap-1 text-[11px] text-slate-600', apagadas.has(i) && 'opacity-40 line-through')}
          title="Tocá para mostrar u ocultar"
        >
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORES[i % COLORES.length] }} />
          {serie.nombre}
        </button>
      ))}
    </div>
  )

  if (grafico.tipo === 'torta') {
    const serie = grafico.series[0]
    const total = serie.valores.reduce((a, v) => a + Math.max(0, v), 0) || 1
    let acumulado = 0
    const radio = 70
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-2">
        {grafico.titulo && <div className="px-1 pb-1 text-xs font-semibold text-slate-800">{grafico.titulo}</div>}
        <div className="flex items-center gap-3">
          <svg viewBox="-80 -80 160 160" className="h-36 w-36 shrink-0" role="img" aria-label={grafico.titulo}>
            {serie.valores.map((v, k) => {
              const parte = Math.max(0, v) / total
              const a0 = acumulado * 2 * Math.PI - Math.PI / 2
              acumulado += parte
              const a1 = acumulado * 2 * Math.PI - Math.PI / 2
              const grande = parte > 0.5 ? 1 : 0
              const d =
                parte >= 0.9999
                  ? `M 0 ${-radio} A ${radio} ${radio} 0 1 1 -0.01 ${-radio} Z`
                  : `M 0 0 L ${radio * Math.cos(a0)} ${radio * Math.sin(a0)} A ${radio} ${radio} 0 ${grande} 1 ${radio * Math.cos(a1)} ${radio * Math.sin(a1)} Z`
              return (
                <path
                  key={k}
                  d={d}
                  fill={COLORES[k % COLORES.length]}
                  opacity={punto === null || punto === k ? 1 : 0.45}
                  onMouseEnter={() => setPunto(k)}
                  onMouseLeave={() => setPunto(null)}
                />
              )
            })}
          </svg>
          <ul className="min-w-0 flex-1 space-y-0.5 text-[11px] text-slate-700">
            {grafico.etiquetas.map((etiqueta, k) => (
              <li key={k} className={cx('flex items-center gap-1', punto === k && 'font-semibold')} onMouseEnter={() => setPunto(k)} onMouseLeave={() => setPunto(null)}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLORES[k % COLORES.length] }} />
                <span className="truncate">{etiqueta}</span>
                <span className="ml-auto tabular-nums">
                  {numero(serie.valores[k] ?? 0, grafico.unidad)} · {Math.round(((Math.max(0, serie.valores[k] ?? 0)) / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  const marcas = [0, 0.5, 1].map((f) => minimo + (maximo - minimo) * f)
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-2">
      {grafico.titulo && <div className="px-1 pb-1 text-xs font-semibold text-slate-800">{grafico.titulo}</div>}
      <svg viewBox={`0 0 ${ancho} ${alto}`} className="w-full" role="img" aria-label={grafico.titulo} onMouseLeave={() => setPunto(null)}>
        {marcas.map((m, k) => (
          <g key={k}>
            <line x1={margen.izq} x2={ancho - margen.der} y1={y(m)} y2={y(m)} stroke="#e2e8f0" />
            <text x={margen.izq - 4} y={y(m) + 3} textAnchor="end" fontSize="8" fill="#64748b">
              {numero(m, '')}
            </text>
          </g>
        ))}
        {grafico.etiquetas.map((etiqueta, k) => (
          <text
            key={k}
            x={grafico.tipo === 'barras' ? margen.izq + banda * (k + 0.5) : x(k)}
            y={alto - margen.aba + 12}
            textAnchor="middle"
            fontSize="8"
            fill="#64748b"
          >
            {n > 12 && k % Math.ceil(n / 12) !== 0 ? '' : etiqueta.length > 9 ? `${etiqueta.slice(0, 8)}…` : etiqueta}
          </text>
        ))}
        {grafico.tipo === 'barras' &&
          activas.map(({ serie, i }, pos) => {
            const ancha = (banda * 0.8) / activas.length
            return serie.valores.map((v, k) => (
              <rect
                key={`${i}-${k}`}
                x={margen.izq + banda * k + banda * 0.1 + ancha * pos}
                y={Math.min(y(v), y(0))}
                width={Math.max(1, ancha - 1)}
                height={Math.abs(y(v) - y(0))}
                rx={1.5}
                fill={COLORES[i % COLORES.length]}
                opacity={punto === null || punto === k ? 1 : 0.5}
              />
            ))
          })}
        {grafico.tipo === 'lineas' &&
          activas.map(({ serie, i }) => (
            <g key={i}>
              <polyline fill="none" stroke={COLORES[i % COLORES.length]} strokeWidth="2" points={serie.valores.map((v, k) => `${x(k)},${y(v)}`).join(' ')} />
              {serie.valores.map((v, k) => (
                <circle key={k} cx={x(k)} cy={y(v)} r={punto === k ? 4 : 2.5} fill={COLORES[i % COLORES.length]} />
              ))}
            </g>
          ))}
        {grafico.etiquetas.map((_, k) => (
          <rect
            key={k}
            x={margen.izq + banda * k}
            y={margen.arr}
            width={banda}
            height={util.h}
            fill="transparent"
            onMouseEnter={() => setPunto(k)}
          />
        ))}
      </svg>
      {punto !== null && (
        <div className="mx-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] text-white">
          <div className="font-semibold">{grafico.etiquetas[punto]}</div>
          {activas.map(({ serie, i }) => (
            <div key={i} className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm" style={{ background: COLORES[i % COLORES.length] }} />
              {serie.nombre}: {numero(serie.valores[punto] ?? 0, grafico.unidad)}
            </div>
          ))}
        </div>
      )}
      {grafico.series.length > 1 && leyenda}
    </div>
  )
}

export function VisualDelChat({ visual }: { visual: VisualDelAsistente }) {
  if (visual.clase === 'grafico') return <GraficoInteractivo grafico={visual} />
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
      {visual.titulo && <div className="px-1 text-xs font-bold text-slate-900">{visual.titulo}</div>}
      {visual.tarjetas.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {visual.tarjetas.map((t, i) => (
            <div key={i} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
              <div className="text-[11px] text-slate-500">{t.titulo}</div>
              <div className="text-base font-semibold text-slate-900">{t.valor}</div>
              {t.detalle && <div className="text-[10px] text-slate-500">{t.detalle}</div>}
            </div>
          ))}
        </div>
      )}
      {visual.graficos.map((g, i) => (
        <GraficoInteractivo key={i} grafico={g} />
      ))}
    </div>
  )
}
