import connectMongoDB from '@/lib/mongodb';
import Alumno from '@/models/Alumno';
import Gasto from '@/models/Gasto';
import Ingreso from '@/models/Ingreso';
import { NextResponse } from 'next/server';
import { requireGymAuth } from '@/lib/requireAuth';
import { estaAlDia, getMesActual } from '@/lib/pagos';

export const dynamic = 'force-dynamic';

export async function GET() {
    const auth = await requireGymAuth();
    if (!auth.ok) return auth.error;
    const { gimnasioId } = auth.session.user;

    await connectMongoDB();

    // El server corre en UTC (Vercel); todo "hoy"/"este mes" se calcula en hora
    // Argentina desplazando cada instante -3h antes de leer sus campos de fecha.
    const ARG = -3 * 60 * 60 * 1000;
    const nowArg = new Date(Date.now() + ARG);
    const mesActual = getMesActual(nowArg);
    const anioActual = nowArg.getUTCFullYear();
    const mesIdx = nowArg.getUTCMonth();
    const hoyDia = nowArg.getUTCDate();

    const inicioMes = new Date(Date.UTC(anioActual, mesIdx, 1) - ARG);
    const finMes = new Date(Date.UTC(anioActual, mesIdx + 1, 0, 23, 59, 59) - ARG);

    const [alumnos, gastosData, ingresosData] = await Promise.all([
        Alumno.find({ gimnasioId }).lean(),
        Gasto.find({ gimnasioId, fecha: { $gte: inicioMes, $lte: finMes } }).lean(),
        Ingreso.find({ gimnasioId, fecha: { $gte: inicioMes, $lte: finMes } }).lean(),
    ]);

    // "Activo" = asistió en los últimos 30 días, o se registró hace menos de 30 días
    // (recién llegado, todavía no tuvo chance de faltar). Evita que el total incluya
    // a todo alumno que alguna vez se anotó, aunque haya dejado de venir hace años.
    const TREINTA_DIAS_MS = 30 * 24 * 60 * 60 * 1000;
    const ahora = Date.now();
    const alumnosActivos = alumnos.filter(a => {
        const creadoHaceMs = ahora - (a._id as any).getTimestamp().getTime();
        if (creadoHaceMs <= TREINTA_DIAS_MS) return true;
        return (a.asistencia as any[] ?? []).some(s =>
            s.presente && (ahora - new Date(s.fecha).getTime()) <= TREINTA_DIAS_MS
        );
    });

    const totalAlumnos = alumnosActivos.length;

    const pagados = alumnosActivos.filter(a =>
        estaAlDia({ pagos: a.pagos as any[], exentoCuota: a.exentoCuota as boolean | undefined }, mesActual)
    ).length;

    const planesVenciendo = alumnos
        .filter(a => (a.planEntrenamiento as any)?.fechaInicio && !(a.planEntrenamiento as any).terminado)
        .map(a => {
            const plan = a.planEntrenamiento as any;
            const fechaInicio = new Date(plan.fechaInicio);
            const asistencias = (a.asistencia as any[]).filter(s =>
                s.actividad === 'Musculación' && s.presente && new Date(s.fecha) >= fechaInicio
            ).length;
            return {
                _id: String(a._id),
                nombre: a.nombre,
                apellido: a.apellido,
                diasRestantes: plan.duracion - asistencias,
            };
        })
        .filter(a => a.diasRestantes >= 0 && a.diasRestantes <= 5)
        .sort((a, b) => a.diasRestantes - b.diasRestantes);

    const horasEsteMes: number[] = [];
    for (const a of alumnos) {
        for (const s of a.asistencia as any[]) {
            if (!s.presente) continue;
            const fArg = new Date(new Date(s.fecha).getTime() + ARG);
            if (fArg.getUTCFullYear() === anioActual && fArg.getUTCMonth() === mesIdx) {
                horasEsteMes.push(fArg.getUTCHours());
            }
        }
    }
    let horaPico: string | null = null;
    if (horasEsteMes.length > 0) {
        const freq: Record<number, number> = {};
        horasEsteMes.forEach(h => { freq[h] = (freq[h] || 0) + 1; });
        const peak = Number(Object.entries(freq).sort(([, a], [, b]) => b - a)[0][0]);
        horaPico = `${peak.toString().padStart(2, '0')}:00`;
    }

    let asistenciasHoy = 0;
    const asistenciasHoyFranja = { manana: 0, siesta: 0, tarde: 0 };
    for (const a of alumnos) {
        let horaHoy: number | null = null;
        for (const s of a.asistencia as any[]) {
            if (!s.presente) continue;
            const fArg = new Date(new Date(s.fecha).getTime() + ARG);
            if (fArg.getUTCFullYear() === anioActual && fArg.getUTCMonth() === mesIdx && fArg.getUTCDate() === hoyDia) {
                horaHoy = fArg.getUTCHours();
                break;
            }
        }
        if (horaHoy !== null) {
            asistenciasHoy++;
            if (horaHoy < 12) asistenciasHoyFranja.manana++;
            else if (horaHoy < 16) asistenciasHoyFranja.siesta++;
            else asistenciasHoyFranja.tarde++;
        }
    }

    // Se filtra por fechaPago (no por el string "mes") para contar correctamente
    // los pagos especiales, cuyo campo mes no es un nombre de mes simple.
    const ingresosCuotas = alumnos.reduce((sum, a) => {
        return sum + (a.pagos as any[])
            .filter(p => {
                const fArg = new Date(new Date(p.fechaPago).getTime() + ARG);
                return fArg.getUTCMonth() === mesIdx && fArg.getUTCFullYear() === anioActual;
            })
            .reduce((s: number, p: any) => s + (p.totalPagado ?? p.tarifa ?? 0), 0);
    }, 0);

    const gastosMes = (gastosData as any[]).reduce((s, g) => s + g.importe, 0);
    const ingresosExtra = (ingresosData as any[]).reduce((s, i) => s + i.importe, 0);

    return NextResponse.json({
        ok: true,
        totalAlumnos,
        pagados,
        porcentajePagados: totalAlumnos > 0 ? Math.round((pagados / totalAlumnos) * 100) : 0,
        planesVenciendo,
        horaPico,
        asistenciasHoy,
        asistenciasHoyFranja,
        ingresosCuotas,
        ingresosExtra,
        gastosMes,
        balance: ingresosCuotas + ingresosExtra - gastosMes,
        mes: mesActual,
    });
}
