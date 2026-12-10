'use client'

import React, { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion, animate } from 'framer-motion';
import { TrendingUp, Clock3, Dumbbell, Users, UserCheck, UserX, ChevronDown, ChevronRight } from 'lucide-react';
import TopHorariosChart from '@/components/TopHorariosChart';
import ActividadChart from '@/components/ActividadChart';

// ─── Magic UI: entrance + counter ──────────────────────────────────────────
function NumberTicker({ value }: { value: number }) {
    const [display, setDisplay] = useState(0);
    useEffect(() => {
        const ctrl = animate(0, value, {
            duration: 1,
            ease: [0.16, 1, 0.3, 1],
            onUpdate(v) { setDisplay(Math.floor(v)); },
        });
        return ctrl.stop;
    }, [value]);
    return <>{display}</>;
}
function BlurFade({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
    return (
        <motion.div
            className={className}
            initial={{ opacity: 0, filter: 'blur(8px)', y: 12 }}
            animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
            transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
        >
            {children}
        </motion.div>
    );
}

type Asistencia = {
    fecha: string;
    actividad: string;
    presente: boolean;
};

type Alumno = {
    _id: string;
    nombre: string;
    apellido: string;
    asistencia: Asistencia[];
};

// ─── Glass card helper ──────────────────────────────────────────────────────
function glassStyle(rgb: string, intensity: 'neutral' | 'glow' = 'glow') {
    if (intensity === 'neutral') {
        return { background: 'linear-gradient(165deg, rgba(255,255,255,0.05), rgba(17,17,17,0.9))', border: '1px solid rgba(255,255,255,0.1)' } as React.CSSProperties;
    }
    return {
        background: `linear-gradient(165deg, rgba(${rgb},0.06), rgba(17,17,17,0.9))`,
        border: `1px solid rgba(${rgb},0.25)`,
        boxShadow: `0 0 0 1px rgba(${rgb},0.04) inset, 0 8px 20px -10px rgba(${rgb},0.25)`,
    } as React.CSSProperties;
}

const chartDarkScales = {
    y: { beginAtZero: true, ticks: { precision: 0, color: 'rgba(255,255,255,0.45)' }, grid: { color: 'rgba(255,255,255,0.07)' } },
    x: { ticks: { color: 'rgba(255,255,255,0.45)' }, grid: { color: 'rgba(255,255,255,0.04)' } },
};

export default function Estadisticas() {
    const { data: session, status } = useSession();
    const router = useRouter();
    const [alumnos, setAlumnos] = useState<Alumno[]>([]);
    const [topHorarios, setTopHorarios] = useState<{ hora: string; frecuencia: number }[]>([]);
    const [porActividad, setPorActividad] = useState<{ actividad: string; cantidad: number }[]>([]);
    const [porDia, setPorDia] = useState<{ fecha: string; cantidad: number }[]>([]);
    const [promedio, setPromedio] = useState<number>(0);
    const [alumnosActivos, setAlumnosActivos] = useState<number>(0);
    const [alumnosInactivos, setAlumnosInactivos] = useState<{ _id: string; nombre: string; apellido: string }[]>([]);
    const [showInactivos, setShowInactivos] = useState(false);
    const [loading, setLoading] = useState(true);
    const [acento, setAcento] = useState('#10b981');
    const [acento2, setAcento2] = useState('#f97316');
    const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
    const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth());
    const [availableYears, setAvailableYears] = useState<number[]>([new Date().getFullYear()]);

    useEffect(() => {
        if (status !== 'loading' && !['dueño', 'admin', 'recepcion'].includes(session?.user?.role ?? '')) {
            router.push('/');
        }
    }, [session, status, router]);

    useEffect(() => {
        fetch('/api/gimnasio/tema')
            .then(r => r.ok ? r.json() : null)
            .then(d => {
                if (d?.temaAcento) setAcento(d.temaAcento);
                if (d?.temaAcento2) setAcento2(d.temaAcento2);
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        fetch('/api/alumnos')
            .then(res => res.json())
            .then(data => {
                setAlumnos(data);
                const años = new Set<number>([new Date().getFullYear()]);
                data.forEach((a: Alumno) => a.asistencia.forEach(s => años.add(new Date(s.fecha).getFullYear())));
                setAvailableYears(Array.from(años).sort((a, b) => b - a));
            })
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        if (alumnos.length) calcularEstadisticas(alumnos, selectedYear, selectedMonth);
    }, [alumnos, selectedYear, selectedMonth]);

    const calcularEstadisticas = (alumnos: Alumno[], year: number, month: number) => {
        const inicioMes = new Date(year, month, 1);
        const finMes = new Date(year, month + 1, 0, 23, 59, 59, 999);

        const actividadCount: Record<string, number> = {};
        const diaCount: Record<string, number> = {};
        const horarioFrecuencia: Record<string, number> = {};
        const alumnosActivosSet = new Set<string>();

        alumnos.forEach(alumno => {
            alumno.asistencia.forEach(({ fecha, actividad, presente }) => {
                if (!presente) return;
                const fechaObj = new Date(fecha);
                if (fechaObj < inicioMes || fechaObj > finMes) return;

                actividadCount[actividad] = (actividadCount[actividad] || 0) + 1;
                alumnosActivosSet.add(alumno._id);

                const dia = fechaObj.toISOString().split('T')[0];
                diaCount[dia] = (diaCount[dia] || 0) + 1;

                const hora = fechaObj.getHours();
                const minutos = fechaObj.getMinutes();
                const horarioRedondeado = minutos < 15 ? `${hora.toString().padStart(2, '0')}:00`
                    : minutos < 45 ? `${hora.toString().padStart(2, '0')}:30`
                    : `${((hora + 1) % 24).toString().padStart(2, '0')}:00`;
                horarioFrecuencia[horarioRedondeado] = (horarioFrecuencia[horarioRedondeado] || 0) + 1;
            });
        });

        const actividadData = Object.entries(actividadCount).map(([actividad, cantidad]) => ({ actividad, cantidad }));
        const diaData = Object.entries(diaCount).sort().map(([fecha, cantidad]) => ({ fecha, cantidad }));
        const top3 = Object.entries(horarioFrecuencia)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 3)
            .map(([hora, frecuencia]) => ({ hora, frecuencia }));

        const inactivos = alumnos
            .filter(a => !alumnosActivosSet.has(a._id))
            .map(a => ({ _id: a._id, nombre: a.nombre, apellido: a.apellido }))
            .sort((a, b) => `${a.apellido}, ${a.nombre}`.localeCompare(`${b.apellido}, ${b.nombre}`));

        setPorActividad(actividadData);
        setPorDia(diaData);
        setTopHorarios(top3);
        setPromedio(diaData.length ? Math.round(Object.values(diaCount).reduce((a, b) => a + b, 0) / diaData.length) : 0);
        setAlumnosActivos(alumnosActivosSet.size);
        setAlumnosInactivos(inactivos);
    };

    const actividadLider = [...porActividad].sort((a, b) => b.cantidad - a.cantidad)[0]?.actividad ?? '-';
    const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const mesActual = `${meses[selectedMonth]} ${selectedYear}`;

    const chevronSvg = (
        <svg className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-white/40 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
    );

    return (
        <div className="max-w-7xl mx-auto pt-4 pb-12 px-4 lg:px-8 space-y-4">

            {/* Banner */}
            <BlurFade delay={0}>
                <div className="rounded-[2rem] p-[1.5px]" style={{ background: `linear-gradient(135deg, ${acento} 0%, ${acento2} 100%)`, boxShadow: `0 0 28px -9px ${acento}50, 0 0 36px -14px ${acento2}38` }}>
                    <div className="relative bg-[#111] rounded-[30px] px-5 pt-5 pb-5 overflow-hidden">
                        <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1px)', backgroundSize: '20px 20px' }} />
                        <div className="pointer-events-none absolute top-0 right-0 w-48 h-48 rounded-full blur-3xl opacity-20" style={{ background: acento }} />
                        <div className="pointer-events-none absolute -bottom-8 -left-4 w-40 h-40 rounded-full blur-3xl opacity-15" style={{ background: acento2 }} />
                        <div className="relative flex items-center gap-3 flex-wrap">
                            <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={{ background: acento }}>
                                <TrendingUp size={20} className="text-white" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-white/40 text-[10px] font-semibold uppercase tracking-widest">Resumen general</p>
                                <h1 className="text-xl font-bold text-white leading-tight">Estadísticas</h1>
                            </div>
                            <div className="ml-auto flex items-center gap-2 flex-wrap">
                                <div className="relative">
                                    <select
                                        value={selectedYear}
                                        onChange={(e) => setSelectedYear(Number(e.target.value))}
                                        className="appearance-none bg-white/10 text-white/80 text-xs font-semibold rounded-xl pl-3 pr-7 py-1.5 focus:outline-none cursor-pointer"
                                    >
                                        {availableYears.map((year) => <option key={year} value={year} className="bg-slate-800 text-white">{year}</option>)}
                                    </select>
                                    {chevronSvg}
                                </div>
                                <div className="relative">
                                    <select
                                        value={selectedMonth}
                                        onChange={(e) => setSelectedMonth(Number(e.target.value))}
                                        className="appearance-none bg-white/10 text-white/80 text-xs font-semibold rounded-xl pl-3 pr-7 py-1.5 focus:outline-none cursor-pointer"
                                    >
                                        {meses.map((m, i) => <option key={i} value={i} className="bg-slate-800 text-white">{m}</option>)}
                                    </select>
                                    {chevronSvg}
                                </div>
                                <span className="flex items-center gap-1.5 bg-white/10 ring-1 ring-white/10 text-white/80 text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0">
                                    <Users size={11} />
                                    {alumnos.length}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </BlurFade>

            {loading ? (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {[0, 1, 2, 3].map(i => (
                            <div key={i} className="rounded-2xl p-4 h-[104px] animate-pulse" style={glassStyle('255,255,255', 'neutral')}>
                                <div className="w-8 h-8 rounded-lg bg-white/[0.08] mb-3" />
                                <div className="w-16 h-6 rounded bg-white/[0.08]" />
                            </div>
                        ))}
                    </div>
                    <div className="lg:grid lg:grid-cols-2 lg:gap-4 space-y-4 lg:space-y-0">
                        {[0, 1].map(i => (
                            <div key={i} className="rounded-2xl p-4 h-64 animate-pulse" style={glassStyle('255,255,255', 'neutral')} />
                        ))}
                    </div>
                    <div className="rounded-2xl p-4 h-16 animate-pulse" style={glassStyle('255,255,255', 'neutral')} />
                </div>
            ) : (
            <>
            {/* KPI Cards — {mesActual} */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <BlurFade delay={0.05}>
                    <div className="rounded-2xl p-4 h-full" style={glassStyle('14,165,233')}>
                        <div className="flex items-center gap-2 mb-2">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#0ea5e9' }}>
                                <TrendingUp size={14} className="text-white" />
                            </div>
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Promedio / día</p>
                        </div>
                        <p className="text-3xl font-bold leading-none text-white tabular-nums">{promedio}</p>
                        <p className="text-white/30 text-[10px] font-semibold mt-1.5 capitalize">{mesActual}</p>
                    </div>
                </BlurFade>
                <BlurFade delay={0.1}>
                    <div className="rounded-2xl p-4 h-full" style={glassStyle('139,92,246')}>
                        <div className="flex items-center gap-2 mb-2">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#8b5cf6' }}>
                                <UserCheck size={14} className="text-white" />
                            </div>
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Alumnos activos</p>
                        </div>
                        <p className="text-3xl font-bold leading-none text-white tabular-nums"><NumberTicker value={alumnosActivos} /></p>
                        <p className="text-white/30 text-[10px] font-semibold mt-1.5 capitalize">{mesActual}</p>
                    </div>
                </BlurFade>
                <BlurFade delay={0.15}>
                    <div className="rounded-2xl p-4 h-full" style={glassStyle('245,158,11')}>
                        <div className="flex items-center gap-2 mb-2">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#f59e0b' }}>
                                <Clock3 size={14} className="text-white" />
                            </div>
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Hora pico</p>
                        </div>
                        <p className="text-3xl font-bold leading-none text-white tabular-nums">{topHorarios[0]?.hora ?? '-'}</p>
                    </div>
                </BlurFade>
                <BlurFade delay={0.2}>
                    <div className="rounded-2xl p-4 h-full" style={glassStyle('163,230,53')}>
                        <div className="flex items-center gap-2 mb-2">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#a3e635' }}>
                                <Dumbbell size={14} className="text-white" />
                            </div>
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Actividad líder</p>
                        </div>
                        <p className="text-xl font-bold leading-tight text-white truncate">{actividadLider}</p>
                    </div>
                </BlurFade>
            </div>

            {/* Charts — side by side on desktop */}
            <div className="lg:grid lg:grid-cols-2 lg:gap-4 space-y-4 lg:space-y-0">
                <BlurFade delay={0.25}>
                    <div className="rounded-2xl p-4" style={glassStyle('0,0,0', 'neutral')}>
                        <h3 className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-4">Horarios Musculación</h3>
                        <TopHorariosChart topHorarios={topHorarios} color={acento2} scales={chartDarkScales} />
                    </div>
                </BlurFade>

                <BlurFade delay={0.3}>
                    <div className="rounded-2xl p-4" style={glassStyle('0,0,0', 'neutral')}>
                        <h3 className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-4">Asistencias por actividad</h3>
                        <ActividadChart data={porActividad} colors={[acento, acento2]} scales={chartDarkScales} />
                    </div>
                </BlurFade>
            </div>

            {/* Sin asistencia — ancho completo, al final */}
            <BlurFade delay={0.35}>
                <div className="rounded-2xl overflow-hidden" style={glassStyle('239,68,68')}>
                    <button onClick={() => setShowInactivos(v => !v)}
                        className="w-full flex items-center gap-3 px-4 py-4 text-left hover:opacity-90 transition-opacity">
                        <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: '#ef4444' }}>
                            <UserX size={16} className="text-white" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Sin asistencia</p>
                            <p className="text-white/30 text-[10px] font-semibold capitalize">{mesActual}</p>
                        </div>
                        <p className="text-3xl font-bold leading-none text-white tabular-nums"><NumberTicker value={alumnosInactivos.length} /></p>
                        <ChevronDown size={16} className={`text-white/40 transition-transform shrink-0 ${showInactivos ? 'rotate-180' : ''}`} />
                    </button>
                    {showInactivos && (
                        <div className="border-t border-white/10">
                            {alumnosInactivos.length > 0 ? (
                                <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
                                    {alumnosInactivos.map(a => (
                                        <Link key={a._id} href={`/alumnos/${a._id}/historial`}
                                            className="flex items-center justify-between px-4 py-2.5 hover:bg-white/[0.05] transition-colors group">
                                            <span className="text-white/80 text-sm font-medium group-hover:text-white truncate">{a.apellido}, {a.nombre}</span>
                                            <ChevronRight size={14} className="text-white/25 shrink-0" />
                                        </Link>
                                    ))}
                                </div>
                            ) : (
                                <p className="px-4 py-4 text-white/50 text-sm">Todos los alumnos asistieron este mes.</p>
                            )}
                        </div>
                    )}
                </div>
            </BlurFade>
            </>
            )}

        </div>
    );
}
