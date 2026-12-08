import React, { useMemo, useRef, useState } from 'react';
import type { ChecklistSection } from '@/lib/seedData';
import type { Franchisee, FranchiseeProgress } from '@/contexts/DataContext';
import { LAUNCH_PLAN, LAUNCH_WEEK, planWeekDate, phaseOfTitle } from '@/lib/launchPlan';
import { isGate } from '@/lib/processLock';
import { ChevronDown, ChevronRight, Printer, Check } from 'lucide-react';

/**
 * Week-by-week Gantt of the road to launch, built from the live Process Flow.
 * One row per stage (bar = the stage window, fill = share of tasks ticked, diamond = the gate),
 * optional task rows underneath. Dates count back from the agreed launch date (task 2.7)
 * or, before that, forward from the date the portal account was opened (week 4).
 */

const FIRST_WEEK = 1;
const LAST_WEEK = 24;                       // launch + 4 weeks; Phase 11 runs off the edge to month 6
const WEEKS = LAST_WEEK - FIRST_WEEK + 1;

// One colour per stage, soft enough to print well.
const COLOURS: Record<string, { bar: string; fill: string; band: string }> = {
  lead: { bar: '#e5e7eb', fill: '#9ca3af', band: '#f9fafb' },
  p0:   { bar: '#fef3c7', fill: '#f59e0b', band: '#fffbeb' },
  p1:   { bar: '#fde68a', fill: '#d97706', band: '#fffbeb' },
  p2:   { bar: '#fed7aa', fill: '#ea580c', band: '#fff7ed' },
  p3:   { bar: '#fecaca', fill: '#dc2626', band: '#fef2f2' },
  p4:   { bar: '#f5d0fe', fill: '#c026d3', band: '#fdf4ff' },
  p5:   { bar: '#ddd6fe', fill: '#7c3aed', band: '#f5f3ff' },
  p6:   { bar: '#c7d2fe', fill: '#4f46e5', band: '#eef2ff' },
  p7:   { bar: '#bfdbfe', fill: '#2563eb', band: '#eff6ff' },
  p8:   { bar: '#a5f3fc', fill: '#0891b2', band: '#ecfeff' },
  p9:   { bar: '#bbf7d0', fill: '#16a34a', band: '#f0fdf4' },
  p10:  { bar: '#d9f99d', fill: '#65a30d', band: '#f7fee7' },
  p11:  { bar: '#e5e7eb', fill: '#4b5563', band: '#f9fafb' },
};

const clean = (t: string) => t.replace(/\[(GATE|PROOF)\]\s*/g, '').split(' — ')[0].trim();
const dm = (d: Date) => d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
const full = (d: Date) => d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });
const pct = (week: number) => `${((week - FIRST_WEEK) / WEEKS) * 100}%`;

interface Props {
  franchisee?: Franchisee;
  checklist: ChecklistSection[];
  progress?: FranchiseeProgress;
}

const LaunchGantt: React.FC<Props> = ({ franchisee, checklist, progress }) => {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [allOpen, setAllOpen] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const anchor = { launchDate: franchisee?.launchDate, startDate: franchisee?.startDate };
  const dated = !!(anchor.launchDate || anchor.startDate);
  const launch = planWeekDate(anchor, LAUNCH_WEEK);
  const isDone = (id: string) => !!progress?.tasks[id]?.completed;

  // Process Flow sections per phase number, with Gantt numbering (phase.task)
  const byPhase = useMemo(() => {
    const out: Record<number, { id: string; num: string; text: string; gate: boolean }[]> = {};
    for (const s of checklist) {
      const n = phaseOfTitle(s.title);
      if (n === null) continue;
      const list = out[n] || (out[n] = []);
      s.tasks.forEach(t => list.push({ id: t.id, num: `${n}.${list.length + 1}`, text: clean(t.text), gate: isGate(t.text) }));
    }
    return out;
  }, [checklist]);

  // Where "today" falls, in weeks from enquiry
  const todayWeek = useMemo(() => {
    const w4 = planWeekDate(anchor, FIRST_WEEK);
    if (!w4) return null;
    const w = FIRST_WEEK + (Date.now() - w4.getTime()) / (7 * 864e5);
    return w >= FIRST_WEEK && w <= LAST_WEEK + 1 ? w : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor.launchDate, anchor.startDate]);

  const weeks = Array.from({ length: WEEKS }, (_, i) => FIRST_WEEK + i);

  const print = () => {
    const node = printRef.current;
    if (!node) return;
    const w = window.open('', '_blank', 'width=1200,height=800');
    if (!w) return;
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(n => n.outerHTML).join('\n');
    const title = `Launch Plan${franchisee ? ` — ${franchisee.name}` : ''}`;
    w.document.write(`<!doctype html><html><head><title>${title.replace(/</g, '&lt;')}</title>${styles}
      <style>@page { size: A4 landscape; margin: 10mm; } body { background: #fff; zoom: 0.82; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .gantt-noprint { display: none !important; } .gantt-scroll { overflow: visible !important; }</style></head>
      <body class="p-2">${node.outerHTML}</body></html>`);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 600);
  };

  const toggle = (k: string) => setOpen(o => ({ ...o, [k]: !(o[k] ?? allOpen) }));

  return (
    <div>
      <div className="gantt-noprint flex flex-wrap items-center justify-between gap-3 mb-3">
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
          <input type="checkbox" checked={allOpen} onChange={e => { setAllOpen(e.target.checked); setOpen({}); }} />
          Show every task
        </label>
        <button onClick={print} className="border border-gray-300 hover:bg-gray-50 px-3 py-2 rounded-lg text-sm font-semibold flex items-center gap-2">
          <Printer className="h-4 w-4" /> Print / save as PDF
        </button>
      </div>

      <div ref={printRef} className="bg-white border border-gray-200 rounded-xl p-4">
        {/* Heading: who, where, when */}
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#C41E3A]">The Surgeon Group · Launch Plan</div>
            <div className="text-xl font-bold text-gray-900">{franchisee ? franchisee.name : 'General plan'}{franchisee?.territory ? ` — ${franchisee.territory}` : ''}</div>
          </div>
          <div className="text-right text-sm">
            {franchisee?.launchDate && launch ? (
              <><div className="text-gray-500">Agreed launch date</div><div className="text-lg font-bold text-gray-900">{full(launch)}</div></>
            ) : launch ? (
              <><div className="text-gray-500">Planned launch (about) — not yet agreed</div><div className="text-lg font-bold text-gray-900">{full(launch)}</div></>
            ) : (
              <div className="text-gray-500">Weeks counted from the first enquiry · launch in about week {LAUNCH_WEEK}</div>
            )}
          </div>
        </div>

        <div className="gantt-scroll overflow-x-auto">
          <div style={{ minWidth: 340 + WEEKS * 34 }}>
            {/* Header: week dates and T-minus */}
            <div className="flex border-b border-gray-300 text-[10px] text-gray-500">
              <div className="w-[340px] shrink-0 font-semibold text-gray-700 text-xs flex items-end pb-1">Stage / task</div>
              <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${WEEKS}, 1fr)` }}>
                {weeks.map(w => {
                  const d = planWeekDate(anchor, w);
                  const t = w - LAUNCH_WEEK;
                  return (
                    <div key={w} className={`text-center border-l border-gray-100 py-1 ${w === LAUNCH_WEEK ? 'bg-[#C41E3A] text-white font-bold' : ''}`}>
                      <div className="leading-tight">{d ? dm(d) : `W${w}`}</div>
                      <div className="leading-tight opacity-80">{t === 0 ? 'Launch' : t < 0 ? `T${t}` : `+${t}`}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rows */}
            <div className="relative">
              {LAUNCH_PLAN.map((s, i) => {
                const c = COLOURS[s.key] || COLOURS.lead;
                const tasks = s.phase !== null ? byPhase[s.phase] || [] : [];
                const done = tasks.filter(t => isDone(t.id)).length;
                const total = tasks.length;
                const complete = total > 0 && done === total;
                const gates = tasks.filter(t => t.gate);
                const gatesDone = gates.length > 0 && gates.every(g => isDone(g.id));
                const start = s.weeks[0];
                const end = Math.min(s.weeks[1], LAST_WEEK);
                const runsOff = s.weeks[1] > LAST_WEEK;
                const endDate = planWeekDate(anchor, s.weeks[1] + 1);
                const behind = !!(progress && endDate && !complete && total > 0 && endDate.getTime() < Date.now());
                const expanded = open[s.key] ?? allOpen;
                return (
                  <React.Fragment key={s.key}>
                    <div className="flex items-center relative border-b border-gray-100" style={{ background: c.band }}>
                      <button
                        className="w-[340px] shrink-0 text-left flex items-center gap-1.5 py-2 pr-2"
                        onClick={() => tasks.length && toggle(s.key)}
                        disabled={!tasks.length}
                      >
                        <span className="gantt-noprint w-4">{tasks.length ? (expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />) : null}</span>
                        <span className="text-[11px] font-bold text-gray-400 w-5">{i + 1}</span>
                        <span className="text-sm font-semibold text-gray-900 truncate" title={s.title}>{s.phase !== null ? `Phase ${s.phase} · ` : ''}{s.title}</span>
                        {total > 0 && <span className={`ml-auto text-[10px] font-semibold whitespace-nowrap ${complete ? 'text-green-700' : behind ? 'text-red-600' : 'text-gray-500'}`}>{complete ? 'Done' : behind ? `Behind · ${done}/${total}` : `${done}/${total}`}</span>}
                      </button>
                      <div className="flex-1 relative h-9">
                        <div
                          className={`absolute top-2 h-5 rounded overflow-hidden ${behind ? 'ring-2 ring-red-500' : ''}`}
                          style={{ left: pct(start), width: `calc(${pct(end + 1)} - ${pct(start)})`, background: c.bar }}
                          title={`${s.when}: ${s.summary}`}
                        >
                          <div className="h-full" style={{ width: total ? `${(100 * done) / total}%` : '0%', background: complete ? '#16a34a' : c.fill }} />
                          {runsOff && <span className="absolute right-1 top-0.5 text-[10px] font-semibold text-gray-700">to month 6 →</span>}
                        </div>
                        {!runsOff && (
                          <div
                            className="absolute top-[11px] h-3 w-3 rotate-45 border border-gray-700"
                            style={{ left: `calc(${pct(end + 1)} - 6px)`, background: (s.phase === null ? !!franchisee : gatesDone || (complete && !gates.length)) ? '#16a34a' : '#fff' }}
                            title={`Gate: ${s.gate}`}
                          />
                        )}
                      </div>
                    </div>

                    {expanded && tasks.map(t => {
                      const d = isDone(t.id);
                      return (
                        <div key={t.id} className="flex items-center relative border-b border-gray-50">
                          <div className="w-[340px] shrink-0 flex items-center gap-1.5 py-1 pl-6 pr-2">
                            <span className="text-[10px] font-mono text-gray-400 w-8 shrink-0">{t.num}</span>
                            <span className={`text-xs truncate ${t.gate ? 'font-bold text-gray-900' : 'text-gray-700'} ${d ? 'line-through decoration-gray-400' : ''}`} title={t.text}>{t.text}</span>
                            {d && <Check className="h-3.5 w-3.5 text-green-600 shrink-0 ml-auto" />}
                          </div>
                          <div className="flex-1 relative h-6">
                            {t.gate ? (
                              <div
                                className="absolute top-[7px] h-2.5 w-2.5 rotate-45 border border-gray-700"
                                style={{ left: `calc(${pct(end + 1)} - 5px)`, background: d ? '#16a34a' : '#fff' }}
                              />
                            ) : (
                              <div
                                className="absolute top-[9px] h-1.5 rounded-full"
                                style={{ left: pct(start), width: `calc(${pct(end + 1)} - ${pct(start)})`, background: d ? '#16a34a' : c.fill, opacity: d ? 0.9 : 0.45 }}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </React.Fragment>
                );
              })}
              {/* week grid + launch and today lines */}
              <div className="absolute inset-0 flex pointer-events-none z-10">
                <div className="w-[340px] shrink-0" />
                <div className="flex-1 relative grid" style={{ gridTemplateColumns: `repeat(${WEEKS}, 1fr)` }}>
                  {weeks.map(w => <div key={w} className="border-l border-gray-200/50" />)}
                  <div className="absolute top-0 bottom-0 w-[2px] bg-[#C41E3A]/60" style={{ left: pct(LAUNCH_WEEK) }} />
                  {todayWeek !== null && (
                    <div className="absolute top-0 bottom-0 border-l-2 border-dashed border-blue-500" style={{ left: pct(todayWeek) }}>
                      <span className="absolute -top-0 left-1 text-[9px] font-bold text-blue-600 bg-white px-0.5">Today</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Key */}
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-[11px] text-gray-600">
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rotate-45 border border-gray-700 bg-white" /> Gate: the next stage opens when this is ticked</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rotate-45 border border-gray-700 bg-green-600" /> Gate passed</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-6 rounded bg-gray-300" /> Stage window; the darker fill shows tasks done</span>
          <span>Phases 5–8 run side by side.</span>
          <span>No signing sooner than 14 days after the disclosure document.</span>
          {!franchisee?.launchDate && dated && <span className="text-amber-700">Dates are approximate until the launch date is agreed (task 2.7).</span>}
        </div>
      </div>
    </div>
  );
};

export default LaunchGantt;
