"use client";

import { useEffect, useRef, useState } from "react";

// Un único reloj `t` mueve los dos modelos. Un «pase» = el texto sube por todas las capas del modelo.
const LAYERS = 4;
const LAYER_MS = 420;
const PICK_MS = 800; // al final del pase: se reparten las probabilidades
const PASS_MS = LAYERS * LAYER_MS + PICK_MS;

const INPUT = ["¡Has", "ganado", "un", "iPhone!", "¿Es", "spam?"];
/** Lo que escribe el LLM: un token por pase, dudando entre candidatos. */
const LLM_OUT: { pick: string; cands: [string, number][] }[] = [
  { pick: "{", cands: [["{", 0.93], ["Sí", 0.05], ["El", 0.02]] },
  { pick: "spam", cands: [["spam", 0.88], ["tipo", 0.08], ["es", 0.04]] },
  { pick: ":", cands: [[":", 0.97], ["=", 0.02], [",", 0.01]] },
  { pick: "sí", cands: [["sí", 0.81], ["no", 0.13], ["quizá", 0.06]] },
  { pick: "}", cands: [["}", 0.96], [",", 0.03], ["y", 0.01]] },
];
const LLM_END = LLM_OUT.length * PASS_MS;

const JEV_Q = ["¿spam?", "¿dónde?", "¿riesgo?"];
const JEV_HEADS: { q: string; opts: [string, number][] }[] = [
  { q: "¿Es spam?", opts: [["sí", 0.98], ["no", 0.02]] },
  { q: "¿Carpeta?", opts: [["spam", 0.95], ["promos", 0.04], ["entrada", 0.01]] },
  { q: "¿Riesgo?", opts: [["alto", 0.9], ["medio", 0.08], ["bajo", 0.02]] },
];
const END = LLM_END + 700;

// Geometría del SVG
const W = 780;
const COL = 48;
const CELL = 42;
const X0 = 96;
const TOP = 48;
const BAND = 38;
const TOK_Y = TOP + LAYERS * BAND + 14;
const H = TOK_Y + 44;
const SIDE_X = 610;

type Col = { label: string; kind: "in" | "out" | "q"; pass: number | null; bornAt: number };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const colX = (i: number) => X0 + i * COL;
const layerY = (l: number) => TOP + (LAYERS - 1 - l) * BAND; // capa 0 abajo

function usePlayer(end: number) {
  const [t, setT] = useState(end); // estado final por defecto (capturas, sin JS)
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [played, setPlayed] = useState(false);
  const last = useRef(0);
  const speedRef = useRef(speed);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = (now: number) => {
      const dt = last.current ? now - last.current : 0;
      last.current = now;
      setT((prev) => {
        const next = Math.min(prev + dt * speedRef.current, end);
        if (next >= end) setPlaying(false);
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, end]);

  const play = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setT(end);
      return;
    }
    last.current = 0;
    setPlayed(true);
    setT(0);
    setPlaying(true);
  };
  const pause = () => setPlaying(false);
  const resume = () => {
    last.current = 0;
    setPlaying(true);
  };
  return { t, playing, play, pause, resume, speed, setSpeed, played };
}

/** Estado de una celda (columna i, capa l): 0 = vacía, (0,1) = procesándose, 1 = guardada en memoria. */
function cellState(col: Col, l: number, t: number) {
  if (col.pass === null) return 0;
  const start = col.pass * PASS_MS + l * LAYER_MS;
  return clamp01((t - start) / LAYER_MS);
}

function Stack({
  cols,
  t,
  color,
  attends,
}: {
  cols: Col[];
  t: number;
  color: string;
  attends: (from: number, to: number) => boolean;
}) {
  return (
    <g>
      {Array.from({ length: LAYERS }, (_, l) => (
        <g key={`band-${l}`}>
          <rect x={X0 - CELL / 2 - 8} y={layerY(l) - 4} width={SIDE_X - X0 + CELL / 2 - 2} height={BAND - 4} rx={8} fill="var(--bg)" />
          <text x={X0 - CELL / 2 - 12} y={layerY(l) + BAND / 2} textAnchor="end" fontSize={10} fill="var(--fg-dim)">
            capa {l + 1}
          </text>
        </g>
      ))}

      {/* Atención: la celda que se está calculando mira a la memoria de las demás en su capa */}
      {cols.map((c, i) =>
        Array.from({ length: LAYERS }, (_, l) => {
          const s = cellState(c, l, t);
          if (s <= 0 || s >= 1) return null;
          return cols.map((o, j) => {
            if (j === i || !attends(i, j)) return null;
            const os = cellState(o, l, t);
            if (os <= 0) return null;
            const y = layerY(l) + BAND / 2 - 2;
            const mid = (colX(i) + colX(j)) / 2;
            return (
              <path
                key={`att-${i}-${j}-${l}`}
                d={`M${colX(i)},${y - 10} Q${mid},${y - 34} ${colX(j)},${y - 10}`}
                fill="none"
                stroke={color}
                strokeWidth={1.2}
                opacity={0.25 + 0.35 * Math.sin(s * Math.PI)}
                className="flow"
              />
            );
          });
        }),
      )}

      {cols.map((c, i) => {
        const born = clamp01((t - c.bornAt) / 350);
        if (born <= 0) return null;
        return (
          <g key={`col-${i}`} opacity={born}>
            {Array.from({ length: LAYERS }, (_, l) => {
              const s = cellState(c, l, t);
              const active = s > 0 && s < 1;
              const y = layerY(l) + 2;
              return (
                <g key={l}>
                  {active && (
                    <rect
                      x={colX(i) - CELL / 2 - 4}
                      y={y - 4}
                      width={CELL + 8}
                      height={BAND - 4}
                      rx={9}
                      fill={color}
                      opacity={0.18 + 0.12 * Math.sin(s * Math.PI * 2)}
                    />
                  )}
                  <rect
                    x={colX(i) - CELL / 2}
                    y={y}
                    width={CELL}
                    height={BAND - 12}
                    rx={6}
                    fill={s >= 1 ? color : active ? color : "var(--bg-elev)"}
                    fillOpacity={s >= 1 ? 0.22 : active ? 0.25 + 0.6 * s : 1}
                    stroke={s > 0 ? color : "var(--border)"}
                    strokeWidth={active ? 1.8 : 1}
                  />
                  {/* partícula que sube por la columna */}
                  {active && (
                    <circle cx={colX(i)} cy={y + (BAND - 12) * (1 - s) + 2} r={3.5} fill={color}>
                      <animate attributeName="r" values="3;5;3" dur="0.6s" repeatCount="indefinite" />
                    </circle>
                  )}
                </g>
              );
            })}
            {/* token */}
            <g transform={`translate(0 ${(1 - ease(born)) * -26})`}>
              <rect
                x={colX(i) - CELL / 2 - 2}
                y={TOK_Y}
                width={CELL + 4}
                height={26}
                rx={6}
                fill={c.kind === "in" ? "var(--bg-elev)" : color}
                fillOpacity={c.kind === "in" ? 1 : 0.14}
                stroke={c.kind === "in" ? "var(--border-strong)" : color}
              />
              <text
                x={colX(i)}
                y={TOK_Y + 17}
                textAnchor="middle"
                fontSize={c.label.length > 7 ? 8.5 : c.label.length > 6 ? 9.5 : 12}
                fontFamily="var(--font-mono)"
                fill={c.kind === "in" ? "var(--fg)" : color}
                fontWeight={c.kind === "in" ? 400 : 700}
              >
                {c.label}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}

function Bars({
  x,
  y,
  title,
  opts,
  grow,
  color,
  pickFirst,
}: {
  x: number;
  y: number;
  title: string;
  opts: [string, number][];
  grow: number;
  color: string;
  pickFirst: boolean;
}) {
  const bw = 88;
  return (
    <g>
      <text x={x} y={y} fontSize={10.5} fill="var(--fg-muted)" fontWeight={600}>
        {title}
      </text>
      {opts.map(([name, p], k) => {
        const yy = y + 8 + k * 15;
        const chosen = pickFirst && k === 0 && grow >= 1;
        return (
          <g key={name}>
            <text x={x} y={yy + 9} fontSize={10} fontFamily="var(--font-mono)" fill={chosen ? color : "var(--fg-muted)"} fontWeight={chosen ? 700 : 400}>
              {name}
            </text>
            <rect x={x + 50} y={yy + 1} width={bw} height={10} rx={3} fill="var(--bg-hover)" />
            <rect x={x + 50} y={yy + 1} width={bw * p * ease(grow)} height={10} rx={3} fill={color} opacity={k === 0 ? 0.9 : 0.4} />
            <text x={x + 50 + bw + 4} y={yy + 10} fontSize={9.5} fill="var(--fg-dim)">
              {Math.round(p * 100 * ease(grow))}%
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Panel({
  title,
  subtitle,
  color,
  passes,
  total,
  done,
  children,
}: {
  title: string;
  subtitle: string;
  color: string;
  passes: number;
  total: number;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-bg-elev" style={{ borderColor: done ? color : "var(--border)" }}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div>
          <span className="font-semibold" style={{ color }}>
            {title}
          </span>
          <span className="ml-2 text-[13px] text-fg-dim">{subtitle}</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[12px]">
          <span className="rounded-full px-2.5 py-0.5" style={{ background: "var(--bg-hover)" }}>
            pases del modelo: <strong style={{ color }}>{passes}</strong> / {total}
          </span>
          {done && (
            <span className="fade-up rounded-full px-2.5 py-0.5 font-semibold text-white" style={{ background: color }}>
              ✓ terminado
            </span>
          )}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${title}: ${subtitle}`}>
        {children}
      </svg>
    </div>
  );
}

export function PassAnimation() {
  const { t, playing, play, pause, resume, speed, setSpeed, played } = usePlayer(END);
  const paused = played && !playing && t < END;
  const fresh = !played;

  // ---------- LLM ----------
  const llmCols: Col[] = [
    ...INPUT.map((label) => ({ label, kind: "in" as const, pass: 0, bornAt: -1000 })),
    ...LLM_OUT.map((o, k) => ({
      label: o.pick,
      kind: "out" as const,
      pass: k + 1 < LLM_OUT.length ? k + 1 : null, // el último ya no se vuelve a leer
      bornAt: (k + 1) * PASS_MS - 120,
    })),
  ];
  const llmPass = Math.min(Math.floor(t / PASS_MS), LLM_OUT.length - 1);
  const llmPassT = t - llmPass * PASS_MS;
  const llmPick = clamp01((llmPassT - LAYERS * LAYER_MS) / (PICK_MS * 0.7));
  const llmPassesDone = Math.min(LLM_OUT.length, Math.floor(t / PASS_MS) + (t > 0 ? 1 : 0));
  const llmDone = t >= LLM_END;
  // entre pases se queda a la vista la última elección
  const shownPass = llmPick > 0 || llmDone ? llmPass : llmPass - 1;
  const llmCand = LLM_OUT[shownPass];
  const llmGrow = shownPass < llmPass || llmDone ? 1 : llmPick;

  // ---------- Jev ----------
  const jevCols: Col[] = [
    ...INPUT.map((label) => ({ label, kind: "in" as const, pass: 0, bornAt: -1000 })),
    ...JEV_Q.map((label) => ({ label, kind: "q" as const, pass: 0, bornAt: -1000 })),
  ];
  const jevPick = clamp01((t - LAYERS * LAYER_MS) / (PICK_MS * 0.7));
  const jevDone = t >= PASS_MS;

  const LLM_C = "var(--info)";
  const JEV_C = "var(--accent)";

  const phase =
    fresh
      ? "Pulsa «Reproducir». Los dos reciben el mismo texto; mira cuántas veces tiene que «subir» cada uno por sus capas."
      : t < LAYERS * LAYER_MS
        ? "1 · Prefill: los dos leen TODO el texto a la vez. Cada palabra sube por las capas y deja una huella en memoria (la caché)."
        : t < PASS_MS
          ? "2 · Final del primer pase. Jev reparte probabilidades entre TUS opciones, para todas las preguntas a la vez. El LLM solo elige UNA palabra."
          : !llmDone
            ? `3 · Decode: Jev ya terminó. El LLM mete la palabra que acaba de escribir y vuelve a subir por todas las capas, consultando la memoria de todo lo anterior (pase ${llmPass + 1} de ${LLM_OUT.length}).`
            : "4 · Resultado: el LLM ha necesitado 5 pases para escribir 5 tokens. Jev, 1 pase para 3 preguntas. Por eso Jev es más rápido y sus tokens de salida son gratis.";

  return (
    <div className="font-sans">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={playing ? pause : paused ? resume : play}
          className="min-w-[8.5rem] rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white transition-transform active:scale-[0.97]"
        >
          {playing ? "⏸ Pausa" : paused ? "▶ Seguir" : fresh ? "▶ Reproducir" : "↺ Repetir"}
        </button>
        {(playing || paused) && (
          <button
            type="button"
            onClick={play}
            className="rounded-md border border-border bg-bg-elev px-3 py-2 text-sm text-fg-muted hover:bg-bg-hover"
          >
            ↺ Desde el principio
          </button>
        )}
        <div className="flex overflow-hidden rounded-md border border-border text-[12px]">
          {[0.5, 1, 2].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={`px-2.5 py-1.5 font-mono ${speed === s ? "bg-fg text-white" : "bg-bg-elev text-fg-muted hover:bg-bg-hover"}`}
            >
              {s}×
            </button>
          ))}
        </div>
        {/* barra de tiempo */}
        <div className="relative h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-bg-hover">
          <div className="absolute inset-y-0 left-0 rounded-full bg-info" style={{ width: `${(Math.min(t, LLM_END) / LLM_END) * 100}%` }} />
          <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${(Math.min(t, PASS_MS) / LLM_END) * 100}%` }} />
        </div>
      </div>
      <p key={phase} className="fade-up mb-4 min-h-[3.2em] rounded-lg bg-bg-hover px-4 py-2.5 text-[15px] text-fg" aria-live="polite">
        {phase}
      </p>

      <div className="space-y-4">
        <Panel title="LLM normal" subtitle="prefill + 1 pase por token" color={LLM_C} passes={llmPassesDone} total={LLM_OUT.length} done={llmDone}>
          <Stack cols={llmCols} t={t} color={LLM_C} attends={(i, j) => j < i} />
          {/* bucle: la palabra elegida vuelve a entrar */}
          {t > PASS_MS * 0.9 && !llmDone && (
            <path
              d={`M${SIDE_X + 70},${TOP + 118} C${SIDE_X + 70},${TOK_Y + 40} ${SIDE_X - 10},${TOK_Y + 40} ${colX(INPUT.length + llmPass - 1) + 24},${TOK_Y + 22}`}
              fill="none"
              stroke={LLM_C}
              strokeWidth={1.4}
              className="flow"
              markerEnd="url(#pa-arrow-llm)"
            />
          )}
          <defs>
            <marker id="pa-arrow-llm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill={LLM_C} />
            </marker>
          </defs>
          <g>
            <text x={SIDE_X} y={TOP - 18} fontSize={10} fill="var(--fg-dim)" letterSpacing={1}>
              SIGUIENTE TOKEN
            </text>
            {llmCand && t > 0 && (
              <Bars
                key={shownPass}
                x={SIDE_X}
                y={TOP + 2}
                title={`pase ${shownPass + 1}: ¿qué palabra va?`}
                opts={llmCand.cands}
                grow={llmGrow}
                color={LLM_C}
                pickFirst
              />
            )}
            <text x={SIDE_X} y={TOP + 92} fontSize={10} fill="var(--fg-dim)">
              elige 1 de ~200.000 palabras
            </text>
          </g>
        </Panel>

        <Panel title="Jev" subtitle="1 único pase para todo" color={JEV_C} passes={t > 0 ? 1 : 0} total={1} done={jevDone}>
          <Stack
            cols={jevCols}
            t={t}
            color={JEV_C}
            // hipótesis: cada pregunta mira el texto, pero no a las otras preguntas
            attends={(i, j) => jevCols[i].kind === "q" && jevCols[j].kind === "in"}
          />
          <text x={colX(INPUT.length + 1)} y={TOP - 20} textAnchor="middle" fontSize={10} fill="var(--fg-dim)">
            tus preguntas
          </text>
          <text x={SIDE_X} y={TOP - 18} fontSize={10} fill="var(--fg-dim)" letterSpacing={1}>
            RESPUESTAS (A LA VEZ)
          </text>
          {(jevPick > 0 || jevDone) &&
            JEV_HEADS.map((h, k) => (
              <Bars key={h.q} x={SIDE_X} y={TOP + 2 + [0, 52, 118][k]} title={h.q} opts={h.opts} grow={jevDone ? 1 : jevPick} color={JEV_C} pickFirst />
            ))}
        </Panel>
      </div>

      <div className="mt-4 grid gap-3 text-[14px] sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-bg-elev p-3">
          <p className="font-semibold text-fg">Prefill</p>
          <p>Leer la entrada. Todas las palabras se procesan en paralelo, en un solo pase. Es rápido.</p>
        </div>
        <div className="rounded-lg border border-border bg-bg-elev p-3">
          <p className="font-semibold text-info">Decode (solo el LLM)</p>
          <p>Escribir. Un pase completo por cada token, uno detrás de otro. Es lo lento y lo que más se paga.</p>
        </div>
        <div className="rounded-lg border border-border bg-bg-elev p-3">
          <p className="font-semibold text-accent">Salida de Jev</p>
          <p>Nada que escribir: al acabar el prefill ya sale una probabilidad por opción, en cada pregunta.</p>
        </div>
      </div>
    </div>
  );
}
