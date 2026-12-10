const TREINTA_DIAS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * "Activo" = asistió en los últimos 30 días, o se registró hace menos de 30
 * días (recién llegado, todavía no tuvo chance de faltar tanto). Evita que
 * los conteos de "alumnos"/"pagaron"/"deben" incluyan a cualquiera que alguna
 * vez se registró, aunque haya dejado de venir hace años. El primer segmento
 * de 8 chars hex de un ObjectId de Mongo codifica su fecha de creación, así
 * que esto funciona tanto con el _id ya como ObjectId (server) como ya
 * convertido a string (cliente, tras pasar por JSON).
 */
export function esAlumnoActivo(
    alumno: { _id: string | { toString(): string }; asistencia?: { presente?: boolean; fecha: string | Date }[] },
    ahora: number = Date.now(),
): boolean {
    const idStr = String(alumno._id);
    const creadoMs = parseInt(idStr.substring(0, 8), 16) * 1000;
    if (ahora - creadoMs <= TREINTA_DIAS_MS) return true;
    return (alumno.asistencia ?? []).some(s => s.presente && (ahora - new Date(s.fecha).getTime()) <= TREINTA_DIAS_MS);
}

export type PagoLike = {
    mes?: string;
    esEspecial?: boolean;
    fechaDesde?: string | Date | null;
    fechaHasta?: string | Date | null;
    [key: string]: any;
};

/**
 * Nombre del mes en español para la fecha dada. OJO con la zona horaria del caller:
 * en el cliente (navegador, ya en hora Argentina) pasar `new Date()` tal cual; en
 * el server (Vercel corre en UTC) pasar una fecha ya desplazada -3h, ej.
 * `new Date(Date.now() - 3 * 60 * 60 * 1000)`.
 */
export function getMesActual(fecha: Date): string {
    return fecha.toLocaleString('es-ES', { month: 'long' }).toLowerCase();
}

/**
 * Busca el pago vigente para el mes dado. Los pagos especiales (esEspecial)
 * se guardan con mes "especial-<mes>" y opcionalmente un rango fechaDesde/fechaHasta;
 * un match simple por string contra el mes actual los pasa por alto.
 */
export function pagoVigente(pagos: PagoLike[] | undefined, mesActual: string, fechaRef: Date = new Date()): PagoLike | null {
    for (const p of (pagos ?? [])) {
        if (p.esEspecial) {
            if (p.fechaDesde && p.fechaHasta) {
                const desde = new Date(p.fechaDesde);
                const hasta = new Date(p.fechaHasta);
                if (fechaRef >= desde && fechaRef <= hasta) return p;
                continue;
            }
            if (p.mes?.toLowerCase().replace(/^especial-/, '') === mesActual) return p;
            continue;
        }
        if (p.mes?.toLowerCase() === mesActual) return p;
    }
    return null;
}

/**
 * Igual que pagoVigente pero devuelve TODOS los pagos vigentes del mes, no solo
 * el primero. Útil cuando alguien pagó en más de un pago especial (ej. parte en
 * efectivo y parte por transferencia) y hay que mostrar el conjunto completo.
 */
export function pagosVigentesDelMes(pagos: PagoLike[] | undefined, mesActual: string, fechaRef: Date = new Date()): PagoLike[] {
    return (pagos ?? []).filter(p => {
        if (p.esEspecial) {
            if (p.fechaDesde && p.fechaHasta) {
                const desde = new Date(p.fechaDesde);
                const hasta = new Date(p.fechaHasta);
                return fechaRef >= desde && fechaRef <= hasta;
            }
            return p.mes?.toLowerCase().replace(/^especial-/, '') === mesActual;
        }
        return p.mes?.toLowerCase() === mesActual;
    });
}

export type PagoExpandido = { metodoPago: string; tarifa: number; fechaPago: string | Date };

/**
 * Expande cada pago "mixto" en sus dos partes (efectivo + transferencia) como si
 * fueran pagos independientes, para mostrarlas por separado en vez de una sola
 * etiqueta "Mixto" sin desglose.
 */
export function expandirPagosMixtos(pagos: PagoLike[]): PagoExpandido[] {
    return pagos.flatMap((p): PagoExpandido[] => {
        if (p.metodoPago === 'mixto') {
            const partes: PagoExpandido[] = [];
            if (p.montoEfectivo) partes.push({ metodoPago: 'efectivo', tarifa: p.montoEfectivo, fechaPago: p.fechaPago });
            if (p.montoTransferencia) partes.push({ metodoPago: 'transferencia', tarifa: p.montoTransferencia, fechaPago: p.fechaPago });
            return partes;
        }
        return [{ metodoPago: p.metodoPago, tarifa: p.tarifa, fechaPago: p.fechaPago }];
    });
}

/**
 * ¿El alumno está al día este mes? Respeta exentoCuota (ej. profes que solo
 * registran asistencia) y reconoce pagos especiales correctamente.
 */
export function estaAlDia(
    alumno: { exentoCuota?: boolean; pagos?: PagoLike[] },
    mesActual: string,
    fechaRef: Date = new Date(),
): boolean {
    if (alumno.exentoCuota) return true;
    return pagoVigente(alumno.pagos, mesActual, fechaRef) !== null;
}
