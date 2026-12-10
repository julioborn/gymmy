import connectMongoDB from './mongodb';
import Alumno from '@/models/Alumno';
import Recargo from '@/models/Recargo';
import { sendGymNotif, notifyOwners } from './notifications';
import mongoose from 'mongoose';
import { estaAlDia } from './pagos';

// Notifica a quienes todavía no pagaron el mes en curso, el día 10 (último día sin
// recargo) — solo para los gimnasios que tienen configurado un recargo por día 10
// (montoDiez > 0); si un gym no usa ese recargo, no tiene sentido avisarle a nadie.
export async function cronRecordatorioRecargo() {
    const hoy = new Date();
    if (hoy.getDate() !== 10) return { skipped: true, motivo: 'no es dia 10' };

    await connectMongoDB();

    const mesActual = hoy.toLocaleString('es-ES', { month: 'long' }).toLowerCase();

    const recargosConfigurados = await Recargo.find({ montoDiez: { $gt: 0 } }).lean();
    const gimnasiosConRecargo = recargosConfigurados.map(r => r.gimnasioId);
    if (!gimnasiosConRecargo.length) return { skipped: true, motivo: 'ningun gimnasio tiene recargo de dia 10 configurado' };

    const alumnos = await Alumno.find({ gimnasioId: { $in: gimnasiosConRecargo } }).select('+fcmTokens').lean();

    const sinPagar: string[] = [];
    const notificados: string[] = [];
    const sinNotifsActivas: string[] = [];

    for (const alumno of alumnos) {
        const pagoCorriente = estaAlDia({ pagos: alumno.pagos, exentoCuota: alumno.exentoCuota }, mesActual);
        if (pagoCorriente) continue;
        const nombreCompleto = `${alumno.apellido}, ${alumno.nombre}`;
        sinPagar.push(nombreCompleto);
        if (!alumno.fcmTokens?.length) {
            sinNotifsActivas.push(nombreCompleto);
            continue;
        }
        await sendGymNotif(alumno.gimnasioId?.toString() ?? '', alumno.fcmTokens, {
            title: '⏰ Último día sin recargo',
            body: `Hoy es el último día para pagar tu cuota de ${mesActual} sin recargo.`,
            url: '/mi-cuenta',
        });
        notificados.push(nombreCompleto);
    }

    const resultado = {
        mesActual,
        gimnasiosConRecargo: gimnasiosConRecargo.length,
        totalAlumnosRevisados: alumnos.length,
        totalSinPagar: sinPagar.length,
        notificados: notificados.length,
        sinNotificacionesActivas: sinNotifsActivas.length,
        listaNotificados: notificados,
        listaSinNotifsActivas: sinNotifsActivas,
    };
    console.log('[Cron] recordatorio recargo procesado', resultado);
    return resultado;
}

// Notifica alumnos que no pagaron el mes actual y estamos en los últimos días del mes
export async function cronVencimientoCuotas() {
    const hoy = new Date();
    const dia = hoy.getDate();
    if (dia < 24) return; // Solo correr desde el día 24

    await connectMongoDB();

    const mesActual = hoy.toLocaleString('es-ES', { month: 'long' }).toLowerCase();

    const alumnos = await Alumno.find({}).select('+fcmTokens').lean();

    for (const alumno of alumnos) {
        if (!alumno.fcmTokens?.length) continue;
        const pagoCorriente = estaAlDia({ pagos: alumno.pagos, exentoCuota: alumno.exentoCuota }, mesActual);
        if (!pagoCorriente) {
            await sendGymNotif(alumno.gimnasioId?.toString() ?? '', alumno.fcmTokens, {
                title: '⚠️ Cuota pendiente',
                body: `Recordá abonar tu cuota de ${mesActual}. ¡Gracias!`,
                url: '/mi-cuenta',
            });
        }
    }
    // Notificar a dueños por gimnasio con el conteo de morosos
    const morososPorGimnasio: Record<string, number> = {};
    for (const alumno of alumnos) {
        const pagoCorriente = estaAlDia({ pagos: alumno.pagos, exentoCuota: alumno.exentoCuota }, mesActual);
        if (!pagoCorriente) {
            const gid = alumno.gimnasioId?.toString();
            if (gid) morososPorGimnasio[gid] = (morososPorGimnasio[gid] ?? 0) + 1;
        }
    }
    for (const [gid, cantidad] of Object.entries(morososPorGimnasio)) {
        await notifyOwners(gid, {
            title: '⚠️ Cuotas pendientes',
            body: `${cantidad} alumno${cantidad > 1 ? 's' : ''} aún no pagó la cuota de ${mesActual}.`,
            url: '/',
        });
    }

    console.log('[Cron] vencimiento cuotas procesado');
}

// Notifica alumnos con más de 7 días sin asistencia y plan activo
export async function cronAusenciaProlongada() {
    await connectMongoDB();

    const hoy = new Date();
    const hace7dias = new Date(hoy);
    hace7dias.setDate(hoy.getDate() - 7);

    const alumnos = await Alumno.find({
        'planEntrenamiento.terminado': false,
        'planEntrenamiento.fechaInicio': { $ne: null },
    }).select('+fcmTokens').lean();

    for (const alumno of alumnos) {
        if (!alumno.fcmTokens?.length) continue;

        const asistencias: any[] = alumno.asistencia ?? [];
        const presentes = asistencias.filter((a: any) => a.presente);

        if (!presentes.length) continue;

        const ultima = presentes.reduce((max: any, a: any) =>
            new Date(a.fecha) > new Date(max.fecha) ? a : max
        );

        const diasAusente = Math.floor(
            (hoy.getTime() - new Date(ultima.fecha).getTime()) / (1000 * 60 * 60 * 24)
        );

        if (diasAusente >= 7) {
            await sendGymNotif(alumno.gimnasioId?.toString() ?? '', alumno.fcmTokens, {
                title: '🏃 ¡Te extrañamos!',
                body: `Hace ${diasAusente} días que no venís al gym. ¡Volvé a entrenar!`,
                url: '/mi-cuenta',
            });
        }
    }
    console.log('[Cron] ausencia prolongada procesado');
}
