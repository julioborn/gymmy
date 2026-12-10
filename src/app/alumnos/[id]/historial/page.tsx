'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Swal from 'sweetalert2';
import { swalBase, swalDanger, swalNotify } from '@/utils/swalConfig';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import { DateSelectArg, EventClickArg, EventInput } from '@fullcalendar/core';
import esLocale from '@fullcalendar/core/locales/es';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { estaAlDia, getMesActual } from '@/lib/pagos';

const Loader = () => (
    <div className="flex justify-center items-center h-16">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-gray-700"></div>
    </div>
);

const FullCalendar = dynamic(() => import('@fullcalendar/react'), {
    ssr: false,
    loading: () => <Loader />,
});

type Asistencia = {
    _id: string;
    fecha: string;
    presente: boolean;
    actividad: string;
};

type Pago = {
    _id: string;
    mes: string;
    fechaPago: string;
    tarifa: number;
    diasMusculacion?: number;
    metodoPago?: string;
    recargo?: number;
    totalPagado?: number;
    montoEfectivo?: number;
    montoTransferencia?: number;
};

type PlanEntrenamiento = {
    fechaInicio: string;
    duracion: number;
    diasRestantes: number;
    terminado: boolean;
};

type Alumno = {
    _id: string;
    nombre: string;
    apellido: string;
    dni: string;
    asistencia: Asistencia[];
    pagos: Pago[];
    planEntrenamiento: PlanEntrenamiento;
    planEntrenamientoHistorial: any[];
    telefono?: string;
    email?: string;
    horarioEntrenamiento?: string;
    horaExactaEntrenamiento?: string;
    diasEntrenaSemana?: number;
    area?: string;
    nivelExperiencia?: string;
    patologias?: string;
    archivosMedicos?: { url: string; nombre: string; tipo: string; fechaSubida: string }[];
    historialDeportivo?: string;
    historialDeVida?: string;
    objetivos?: string;
    fechaNacimiento?: string;
    exentoCuota?: boolean;
};

function verificarPagoMesActual(pagos: Pago[], exentoCuota?: boolean): boolean {
    return estaAlDia({ pagos, exentoCuota }, getMesActual(new Date()));
}

function capitalizar(texto: string) {
    return texto ? texto.charAt(0).toUpperCase() + texto.slice(1).toLowerCase() : '-';
}

const AREA_LABEL: Record<string, string> = {
    salud: '❤️ Salud', fitness: '💪 Fitness', rendimiento: '🏅 Rendimiento', formacion: '🌱 Formación',
    fuerza: '💪 Fuerza y condición', masa_muscular: '🏋️ Masa muscular',
    composicion: '⚖️ Composición corporal', retomar: '🔄 Retomar actividad',
};

const NIVEL_LABEL: Record<string, string> = {
    nunca: 'Primera vez en un gym',
    alguna_vez: 'Entrenó alguna vez',
    hace_tiempo: 'Entrena hace tiempo',
};

type Tarifa = {
    dias: number;
    valor: number;
};

const DIAS_CAL = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
const ACTIVIDAD_DOT: Record<string, string> = { 'Musculación': 'bg-blue-600', 'Intermitente': 'bg-orange-500', 'Otro': 'bg-yellow-400' };

function toLocalKey(fechaStr: string): string {
    const d = new Date(fechaStr);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

type CalDay = { day: number; year: number; month: number; isCurrentMonth: boolean };

function calDaysGrid(year: number, month: number): CalDay[] {
    const firstDay = new Date(year, month, 1).getDay();
    const daysCount = new Date(year, month + 1, 0).getDate();
    const offset = (firstDay + 6) % 7;
    const grid: CalDay[] = [];
    if (offset > 0) {
        const prevMonth = month === 0 ? 11 : month - 1;
        const prevYear = month === 0 ? year - 1 : year;
        const prevDays = new Date(prevYear, prevMonth + 1, 0).getDate();
        for (let i = offset - 1; i >= 0; i--) {
            grid.push({ day: prevDays - i, year: prevYear, month: prevMonth, isCurrentMonth: false });
        }
    }
    for (let d = 1; d <= daysCount; d++) {
        grid.push({ day: d, year, month, isCurrentMonth: true });
    }
    return grid;
}

// Función para ajustar las fechas a la zona horaria local
const convertirAFechaLocal = (fecha: string) => {
    const fechaUtc = new Date(fecha);
    const fechaLocal = new Date(fechaUtc.getTime() + fechaUtc.getTimezoneOffset() * 60000);
    return fechaLocal.toISOString().split('T')[0]; // Retorna la fecha en formato YYYY-MM-DD
};

// Función para obtener el color del texto del semáforo
function obtenerColorSemaforo(diasRestantes: number | null): string {
    if (diasRestantes === null) return ''; // Si no hay plan o no se ha iniciado
    if (diasRestantes > 10) return 'text-green-500';  // Verde
    if (diasRestantes > 5) return 'text-yellow-500';  // Amarillo
    return 'text-red-500';                            // Rojo
}

export default function HistorialAlumnoPage() {
    const { data: session } = useSession();
    const router = useRouter();
    const [alumno, setAlumno] = useState<Alumno | null>(null);
    const [diasRestantes, setDiasRestantes] = useState<number | null>(null);
    const [planAlumnoActivo, setPlanAlumnoActivo] = useState<any>(null);
    const params = useParams();
    const { id } = params;
    const isMobile = () => typeof window !== 'undefined' && window.innerWidth < 640;
    const [calendarView, setCalendarView] = useState<string>('dayGridMonth');
    const [headerToolbar, setHeaderToolbar] = useState({
        left: 'prev,next today',
        center: 'title',
        right: 'dayGridMonth,dayGridWeek,dayGridDay',
    });
    const [buttonText] = useState({
        today: 'Hoy',
        month: 'Mes',
        week: 'Sem',
        day: 'Día',
        list: 'Lista',
    });
    const [tarifas, setTarifas] = useState<Tarifa[]>([]);
    const [recargoDiez, setRecargoDiez] = useState<number>(0);
    const [recargoMes, setRecargoMes] = useState<number>(0);
    const [expandedYearsActividades, setExpandedYearsActividades] = useState<Record<string, boolean>>({});
    const [expandedMonthsActividades, setExpandedMonthsActividades] = useState<Record<string, Record<string, boolean>>>({});
    const [expandedYearsPagos, setExpandedYearsPagos] = useState<Record<string, boolean>>({});
    const [expandedMonthsPagos, setExpandedMonthsPagos] = useState<Record<string, Record<string, boolean>>>({});
    const toggleYearActividades = (year: string) => {
        setExpandedYearsActividades((prev) => ({ ...prev, [year]: !prev[year] }));
    };
    const toggleMonthActividades = (year: string, month: string) => {
        setExpandedMonthsActividades((prev) => ({
            ...prev,
            [year]: {
                ...prev[year],
                [month]: !prev[year]?.[month],
            },
        }));
    };
    const toggleYearPagos = (year: string) => {
        setExpandedYearsPagos((prev) => ({ ...prev, [year]: !prev[year] }));
    };
    const toggleMonthPagos = (year: string, month: string) => {
        setExpandedMonthsPagos((prev) => ({
            ...prev,
            [year]: {
                ...prev[year],
                [month]: !prev[year]?.[month],
            },
        }));
    };
    const [year, setYear] = useState(new Date().getFullYear());
    const [yearPagos, setYearPagos] = useState(new Date().getFullYear());
    const [mobCalYear, setMobCalYear] = useState(() => new Date().getFullYear());
    const [mobCalMonth, setMobCalMonth] = useState(() => new Date().getMonth());
    const [mobSelectedDay, setMobSelectedDay] = useState<string | null>(null);
    const [dayModal, setDayModal] = useState<string | null>(null);
    const [dayModalStep, setDayModalStep] = useState<'menu' | 'actividad' | 'plan' | 'pago'>('menu');
    const [dayModalActTipo, setDayModalActTipo] = useState('');
    const [dayModalActHora, setDayModalActHora] = useState(() => {
        const n = new Date();
        const m = Math.round(n.getMinutes() / 5) * 5;
        return `${String(m >= 60 ? (n.getHours() + 1) % 24 : n.getHours()).padStart(2,'0')}:${String(m >= 60 ? 0 : m).padStart(2,'0')}`;
    });
    const [dayModalPlanDur, setDayModalPlanDur] = useState('');
    const [dayModalPagoDias, setDayModalPagoDias] = useState<number | null>(null);
    const [dayModalPagoMetodo, setDayModalPagoMetodo] = useState('');
    const [dayModalMontoEfectivo, setDayModalMontoEfectivo] = useState('');
    const [dayModalMontoTransferencia, setDayModalMontoTransferencia] = useState('');
    const [dayModalPagoRecargo, setDayModalPagoRecargo] = useState(true);
    const [dayModalEspecial, setDayModalEspecial] = useState<{monto:number;dias:number;desde:string;hasta:string}|null>(null);
    const [dayModalSaving, setDayModalSaving] = useState(false);
    const [infoExpanded, setInfoExpanded] = useState(false);

    // Tabs
    const [activeTab, setActiveTab] = useState<'asistencias' | 'planes' | 'pagos'>('asistencias');
    const [filtrosAbiertos, setFiltrosAbiertos] = useState<Record<string, boolean>>({});
    const toggleFiltros = (tab: string) => setFiltrosAbiertos(prev => ({ ...prev, [tab]: !prev[tab] }));
    const sectionRef = useRef<HTMLDivElement>(null);
    // Filtros asistencias
    const [filtroActividad, setFiltroActividad] = useState('Todas');
    const [fechaDesdeAsist, setFechaDesdeAsist] = useState('');
    const [fechaHastaAsist, setFechaHastaAsist] = useState('');
    const [ordenAsist, setOrdenAsist] = useState<'recientes' | 'antiguos'>('recientes');
    // Filtros planes
    const [fechaDesdePlanes, setFechaDesdePlanes] = useState('');
    const [fechaHastaPlanes, setFechaHastaPlanes] = useState('');
    const [ordenPlanes, setOrdenPlanes] = useState<'recientes' | 'antiguos'>('recientes');
    // Filtros pagos
    const [fechaDesdePagos, setFechaDesdePagos] = useState('');
    const [fechaHastaPagos, setFechaHastaPagos] = useState('');
    const [filtroAnio, setFiltroAnio] = useState('Todos');
    const [filtroMetodo, setFiltroMetodo] = useState('Todos');
    const [ordenPagos, setOrdenPagos] = useState<'recientes' | 'antiguos'>('recientes');
    const [acento, setAcento] = useState('#111111');

    const handleTabClick = (tab: 'asistencias' | 'planes' | 'pagos') => {
        setActiveTab(tab);
    };

    const handleEliminarAsistencia = async (asistenciaId: string) => {
        const { isConfirmed } = await Swal.fire({
            ...swalDanger,
            title: '¿Eliminar asistencia?',
            text: 'Esta acción no se puede deshacer.',
            showCancelButton: true,
            confirmButtonText: 'Eliminar',
            cancelButtonText: 'Cancelar',
        });
        if (!isConfirmed) return;
        try {
            const res = await fetch(`/api/asistencias/${asistenciaId}`, { method: 'DELETE' });
            if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Asistencia eliminada' }); fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar' });
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar' }); }
    };

    const handleAgregarPlanHistorial = async () => {
        const { value: vals } = await Swal.fire({
            ...swalBase,
            title: 'Agregar plan al historial',
            html: `
                <div class="swal-form-body">
                    <label class="swal-form-label">Fecha de inicio</label>
                    <input id="sw-fi" type="date" class="swal-input" />
                    <label class="swal-form-label">Fecha de fin</label>
                    <input id="sw-ff" type="date" class="swal-input" />
                    <label class="swal-form-label">Total sesiones planificadas</label>
                    <input id="sw-dur" type="number" min="1" class="swal-input" placeholder="ej: 18" />
                    <label class="swal-form-label">Sesiones realizadas</label>
                    <input id="sw-asis" type="number" min="0" class="swal-input" placeholder="ej: 18" />
                </div>`,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Agregar',
            cancelButtonText: 'Cancelar',
            preConfirm: () => {
                const fi = (document.getElementById('sw-fi') as HTMLInputElement).value;
                const ff = (document.getElementById('sw-ff') as HTMLInputElement).value;
                const dur = parseInt((document.getElementById('sw-dur') as HTMLInputElement).value) || 0;
                const asis = parseInt((document.getElementById('sw-asis') as HTMLInputElement).value) || 0;
                if (!fi || !ff) { Swal.showValidationMessage('Completá las fechas'); return false; }
                if (new Date(fi) > new Date(ff)) { Swal.showValidationMessage('La fecha de inicio debe ser antes que la de fin'); return false; }
                return { fi, ff, dur, asis };
            },
        });
        if (!vals) return;
        try {
            const res = await fetch(`/api/alumnos/${id}/plan/historial`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fechaInicio: vals.fi, fechaFin: vals.ff, duracion: vals.dur, asistenciasContadas: vals.asis }),
            });
            if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan agregado al historial' }); fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo agregar' });
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al agregar' }); }
    };

    const handleEliminarPlanHistorial = async (planId: string) => {
        const { isConfirmed } = await Swal.fire({
            ...swalDanger,
            title: '¿Eliminar plan del historial?',
            text: 'Esta acción no se puede deshacer.',
            showCancelButton: true,
            confirmButtonText: 'Eliminar',
            cancelButtonText: 'Cancelar',
        });
        if (!isConfirmed) return;
        try {
            const res = await fetch(`/api/alumnos/${id}/plan/${planId}`, { method: 'DELETE' });
            if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan eliminado' }); fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar' });
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar' }); }
    };

    const handleEliminarPago = async (pagoId: string) => {
        const { isConfirmed } = await Swal.fire({
            ...swalDanger,
            title: '¿Eliminar pago?',
            text: 'Esta acción no se puede deshacer.',
            showCancelButton: true,
            confirmButtonText: 'Eliminar',
            cancelButtonText: 'Cancelar',
        });
        if (!isConfirmed) return;
        try {
            const res = await fetch(`/api/alumnos/${id}/pagos/${pagoId}`, { method: 'DELETE' });
            if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Pago eliminado' }); fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar' });
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar' }); }
    };

    const handleEditPagoMob = async (pago: Pago) => {
        const fechaActual = pago.fechaPago ? pago.fechaPago.split('T')[0] : '';
        const diasActual = pago.diasMusculacion ?? 3;
        const { value: formPago } = await Swal.fire({
            ...swalBase,
            title: 'Editar Pago',
            html: `
                <div class="swal-form-body">
                    <label class="swal-form-label">Días de musculación</label>
                    <select id="mob-edit-dias" class="swal2-select">
                        ${[1,2,3,4,5].map(d => `<option value="${d}" ${d === diasActual ? 'selected' : ''}>${d} día${d > 1 ? 's' : ''} por semana</option>`).join('')}
                    </select>
                    <label class="swal-form-label">Fecha de pago</label>
                    <input type="date" id="mob-edit-fecha-pago" class="swal2-input" value="${fechaActual}">
                </div>
            `,
            focusConfirm: false,
            preConfirm: () => {
                const dias = (document.getElementById('mob-edit-dias') as HTMLSelectElement).value;
                const nuevaFecha = (document.getElementById('mob-edit-fecha-pago') as HTMLInputElement).value;
                if (!nuevaFecha) { Swal.showValidationMessage('La fecha no puede estar vacía'); return; }
                return { dias, nuevaFecha };
            },
            showCancelButton: true,
            confirmButtonText: 'Guardar',
            cancelButtonText: 'Cancelar',
        });
        if (!formPago) return;
        try {
            const responseTarifa = await fetch(`/api/alumnos/${id}/tarifas?dias=${formPago.dias}`);
            const { tarifa } = await responseTarifa.json();
            const res = await fetch(`/api/alumnos/${id}/pagos/${pago._id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nuevaFechaPago: formPago.nuevaFecha, diasMusculacion: Number(formPago.dias), tarifa }),
            });
            if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Pago actualizado' }); fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar el pago' });
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al actualizar el pago' }); }
    };

    const handleEditAsistenciaMob = async (asistencia: Asistencia) => {
        const fechaActual = new Date(asistencia.fecha);
        // Mostrar fecha y hora en zona horaria Argentina (UTC-3)
        const argOffset = -3 * 60 * 60 * 1000;
        const argDate = new Date(fechaActual.getTime() + argOffset);
        const dateForInput = argDate.toISOString().split('T')[0];
        const horaActual = argDate.toISOString().split('T')[1].slice(0, 5);
        const { value: formData } = await Swal.fire({
            ...swalBase,
            title: 'Editar Actividad',
            html: `
                <div class="swal-form-body">
                    <label class="swal-form-label">Actividad</label>
                    <select id="mob-actividad" class="swal2-select">
                        <option value="Musculación" ${asistencia.actividad === 'Musculación' ? 'selected' : ''}>Musculación</option>
                        <option value="Intermitente" ${asistencia.actividad === 'Intermitente' ? 'selected' : ''}>Intermitente</option>
                        <option value="Otro" ${asistencia.actividad === 'Otro' ? 'selected' : ''}>Otro</option>
                    </select>
                    <label class="swal-form-label">Fecha</label>
                    <input type="date" id="mob-fecha" class="swal2-input" value="${dateForInput}">
                    <label class="swal-form-label">Hora</label>
                    <input type="time" id="mob-hora" class="swal2-input" value="${horaActual}">
                </div>
            `,
            preConfirm: () => {
                const nuevaActividad = (document.getElementById('mob-actividad') as HTMLSelectElement).value;
                const nuevaFecha = (document.getElementById('mob-fecha') as HTMLInputElement).value;
                const nuevaHora = (document.getElementById('mob-hora') as HTMLInputElement).value;
                const dup = alumno?.asistencia.some(
                    (a: Asistencia) => a.fecha.startsWith(nuevaFecha) && a.actividad === nuevaActividad && a._id !== asistencia._id
                );
                if (dup) { Swal.showValidationMessage(`Ya existe "${nuevaActividad}" para esa fecha.`); return; }
                // Guardar con offset explícito -03:00 para que MongoDB almacene la hora Argentina correcta
                return { nuevaActividad, nuevaFechaHora: `${nuevaFecha}T${nuevaHora}:00-03:00` };
            },
            showCancelButton: true,
            confirmButtonText: 'Guardar',
            cancelButtonText: 'Cancelar',
        });
        if (formData) {
            try {
                const res = await fetch(`/api/asistencias/${asistencia._id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fecha: formData.nuevaFechaHora, actividad: formData.nuevaActividad }),
                });
                if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Actividad actualizada' }); fetchAlumno(); }
                else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar la actividad' });
            } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al actualizar la actividad' }); }
        }
    };

    const handlePlanBadgeClick = async (key: string, planInfo: { type: 'active'; plan: any } | { type: 'historial'; plan: any; planId: string }) => {
        if (planInfo.type === 'active') {
            const plan = planInfo.plan;
            const startLabel = new Date(plan.fechaInicio + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
            const { value: action } = await Swal.fire({
                ...swalBase,
                buttonsStyling: true,
                customClass: { confirmButton: 'sg-btn', denyButton: 'sg-btn', cancelButton: 'sg-btn' },
                title: 'Plan activo',
                html: `<div class="swal-form-body" style="text-align:left"><p style="margin:0;color:#475569;font-size:0.85rem;"><strong>Inicio:</strong> ${startLabel}<br><strong>Días planificados:</strong> ${plan.duracion}<br><strong>Días restantes:</strong> ${plan.diasRestantes}</p></div>`,
                showDenyButton: true,
                showCancelButton: true,
                confirmButtonText: 'Editar días',
                confirmButtonColor: '#eab308',
                denyButtonText: 'Eliminar plan',
                denyButtonColor: '#ef4444',
                cancelButtonText: 'Cerrar',
                cancelButtonColor: '#6b7280',
            });
            if (action === true) {
                const { value: nuevaDuracion } = await Swal.fire({
                    ...swalBase,
                    title: 'Editar días del plan',
                    html: `<div class="swal-form-body"><label class="swal-form-label">Total de días</label><input type="number" id="edit-plan-dur" class="swal2-input" value="${plan.duracion}" min="1" max="365"></div>`,
                    focusConfirm: false,
                    preConfirm: () => {
                        const val = parseInt((document.getElementById('edit-plan-dur') as HTMLInputElement).value);
                        if (!val || val < 1) { Swal.showValidationMessage('Ingresá un número válido'); return; }
                        return val;
                    },
                    showCancelButton: true,
                    confirmButtonText: 'Guardar',
                    cancelButtonText: 'Cancelar',
                });
                if (!nuevaDuracion) return;
                const savedScroll = window.scrollY;
                try {
                    const res = await fetch(`/api/alumnos/${id}/plan`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ fechaInicio: plan.fechaInicio, duracion: nuevaDuracion }),
                    });
                    if (res.ok) { void Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan actualizado' }); await fetchAlumno(); requestAnimationFrame(() => window.scrollTo(0, savedScroll)); }
                    else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar el plan' });
                } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al actualizar el plan' }); }
            } else if (action === false) {
                const { isConfirmed } = await Swal.fire({ ...swalDanger, title: '¿Eliminar plan activo?', text: 'Esta acción no se puede deshacer.', icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar' });
                if (!isConfirmed) return;
                const savedScroll = window.scrollY;
                try {
                    const res = await fetch(`/api/alumnos/${id}/plan`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
                    if (res.ok) { void Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan activo eliminado' }); await fetchAlumno(); requestAnimationFrame(() => window.scrollTo(0, savedScroll)); }
                    else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar el plan' });
                } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar el plan' }); }
            }
        } else {
            const { plan, planId } = planInfo;
            const pct = plan.duracion > 0 ? Math.round((plan.asistenciasContadas / plan.duracion) * 100) : 0;
            const { isConfirmed } = await Swal.fire({
                ...swalDanger,
                title: 'Plan completado',
                html: `<div class="swal-form-body" style="text-align:left"><p style="margin:0 0 0.5rem;color:#475569;font-size:0.85rem;"><strong>Inicio:</strong> ${new Date(plan.fechaInicio).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}<br><strong>Fin:</strong> ${new Date(plan.fechaFin).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}<br><strong>Días planificados:</strong> ${plan.duracion}<br><strong>Asistencias:</strong> ${plan.asistenciasContadas} (${pct}%)${plan.horarioMasFrecuente ? `<br><strong>Horario frecuente:</strong> ${plan.horarioMasFrecuente}` : ''}</p><p style="color:#ef4444;font-size:0.8rem;margin-top:0.5rem;">¿Eliminar este plan del historial?</p></div>`,
                showCancelButton: true,
                confirmButtonText: 'Eliminar',
                cancelButtonText: 'Cerrar',
            });
            if (!isConfirmed) return;
            const savedScroll = window.scrollY;
            try {
                const res = await fetch(`/api/alumnos/${id}/plan/${planId}`, { method: 'DELETE' });
                if (res.ok) { void Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan eliminado del historial' }); await fetchAlumno(); requestAnimationFrame(() => window.scrollTo(0, savedScroll)); }
                else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar el plan' });
            } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar el plan' }); }
        }
    };

    useEffect(() => {
        const applyResponsive = () => {
            if (isMobile()) {
                setCalendarView('listMonth');
                setHeaderToolbar({ left: 'prev,next', center: 'title', right: 'listMonth,dayGridMonth' });
            } else {
                setCalendarView('dayGridMonth');
                setHeaderToolbar({ left: 'prev,next today', center: 'title', right: 'dayGridMonth,dayGridWeek,dayGridDay' });
            }
        };

        applyResponsive();
        window.addEventListener('resize', applyResponsive);
        return () => window.removeEventListener('resize', applyResponsive);
    }, []);

    useEffect(() => {
        fetch('/api/gimnasio/tema').then(r => r.json()).then(d => {
            if (d.temaAcento) setAcento(d.temaAcento);
        }).catch(() => {});
    }, []);

    useEffect(() => {
        fetchTarifas();
    }, []);

    const fetchTarifas = async () => {
        try {
            const response = await fetch('/api/tarifas');
            const data = await response.json();
            setTarifas(data.tarifas || []);
        } catch {
            // silently ignore, tarifas will be empty
        }
    };

    useEffect(() => {
        fetchRecargo();
    }, []);

    const fetchRecargo = async () => {
        try {
            const response = await fetch('/api/recargo');
            const data = await response.json();
            setRecargoDiez(data.montoDiez ?? 0);
            setRecargoMes(data.montoMes ?? 0);
        } catch {
            // silently ignore
        }
    };

    const handleConfiguracionTarifas = async () => {
        if (tarifas.length === 0) {
            await Swal.fire({ ...swalNotify, icon: 'error', title: 'No se encontraron cuotas. Por favor, recarga la página.' });
            return;
        }

        const tarifaInputs = tarifas
            .map(tarifa => `
                <div>
                    <label class="swal-form-label">Días ${tarifa.dias} por semana</label>
                    <input type="text" inputmode="numeric" id="tarifa-${tarifa.dias}" class="swal2-input" value="${tarifa.valor}">
                </div>
            `).join('');

        const result = await Swal.fire({
            ...swalBase,
            title: 'Configurar Cuotas',
            html: `<div class="swal-form-body">${tarifaInputs}</div>`,
            focusConfirm: false,
            showCancelButton: true,
            preConfirm: () => {
                const updatedTarifas = tarifas.map((tarifa) => {
                    const raw = (document.getElementById(`tarifa-${tarifa.dias}`) as HTMLInputElement).value;
                    const valor = parseInt(raw.replace(/\D/g, ''), 10);
                    if (isNaN(valor) || valor <= 0) {
                        Swal.showValidationMessage(`El valor para ${tarifa.dias} día(s) debe ser un número mayor a 0`);
                        return null;
                    }
                    return { ...tarifa, valor };
                });
                if (updatedTarifas.some(t => t === null)) return false;
                return updatedTarifas;
            },
            confirmButtonText: 'Aceptar',
            cancelButtonText: 'Cancelar',
        });

        const nuevasTarifas = result.value as Tarifa[] | undefined;
        if (nuevasTarifas) {
            try {
                const response = await fetch('/api/tarifas', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(nuevasTarifas),
                });
                if (response.ok) {
                    Swal.fire({ ...swalNotify, icon: 'success', title: 'Tarifas actualizadas' });
                    setTarifas(nuevasTarifas);
                } else {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudieron actualizar las tarifas' });
                }
            } catch {
                Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al actualizar las tarifas' });
            }
        }
    };

    const handleConfiguracionRecargos = async () => {
        const { value: result } = await Swal.fire({
            ...swalBase,
            title: 'Configurar Recargos',
            html: `
                <div class="swal-form-body">
                    <div style="margin-bottom:1rem;">
                        <label class="swal-form-label">Recargo pasando el día 10 del mes ($)</label>
                        <input type="text" inputmode="numeric" id="recargo-diez" class="swal2-input" value="${recargoDiez}" placeholder="0">
                    </div>
                    <div>
                        <label class="swal-form-label">Recargo pasando el mes completo ($)</label>
                        <input type="text" inputmode="numeric" id="recargo-mes" class="swal2-input" value="${recargoMes}" placeholder="0">
                    </div>
                </div>
            `,
            showCancelButton: true,
            confirmButtonText: 'Guardar',
            cancelButtonText: 'Cancelar',
            preConfirm: () => {
                const rawD = (document.getElementById('recargo-diez') as HTMLInputElement)?.value ?? '';
                const rawM = (document.getElementById('recargo-mes') as HTMLInputElement)?.value ?? '';
                const d = parseInt(rawD.replace(/\D/g, ''), 10) || 0;
                const m = parseInt(rawM.replace(/\D/g, ''), 10) || 0;
                if (d < 0 || m < 0) {
                    Swal.showValidationMessage('Los montos deben ser números mayores o iguales a 0');
                    return false;
                }
                return { montoDiez: d, montoMes: m };
            },
        });

        if (result) {
            try {
                const response = await fetch('/api/recargo', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(result),
                });
                if (response.ok) {
                    setRecargoDiez(result.montoDiez);
                    setRecargoMes(result.montoMes);
                    Swal.fire({ ...swalNotify, icon: 'success', title: 'Recargos actualizados' });
                } else {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudieron actualizar los recargos' });
                }
            } catch {
                Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al actualizar los recargos' });
            }
        }
    };


    // Función para obtener los datos del alumno
    const fetchAlumno = async () => {
        const [alumnoRes, planAlumnoRes] = await Promise.all([
            fetch(`/api/alumnos/${id}`),
            fetch(`/api/plan-alumno/alumno/${id}`),
        ]);
        if (alumnoRes.ok) {
            const data = await alumnoRes.json();
            setAlumno(data);

            const planAlumno = planAlumnoRes.ok ? await planAlumnoRes.json() : null;
            setPlanAlumnoActivo(planAlumno || null);

            // Calcular los días restantes del plan de entrenamiento
            if (
                data.planEntrenamiento &&
                data.planEntrenamiento.fechaInicio &&
                data.planEntrenamiento.duracion != null &&
                !data.planEntrenamiento.terminado &&
                !isNaN(new Date(data.planEntrenamiento.fechaInicio).getTime())
            ) {
                const fechaInicio = new Date(data.planEntrenamiento.fechaInicio);
                const duracion = data.planEntrenamiento.duracion;

                const asistenciasMusculacion = data.asistencia.filter(
                    (asistencia: Asistencia) =>
                        asistencia.actividad === 'Musculación' &&
                        asistencia.presente &&
                        new Date(asistencia.fecha) >= fechaInicio
                ).length;

                const diasRestantes = duracion - asistenciasMusculacion;
                setDiasRestantes(diasRestantes <= 0 ? 0 : diasRestantes);
            } else if (planAlumno && planAlumno.fechaInicio) {
                // Calcular desde PlanAlumno (plan de ejercicios) si no hay planEntrenamiento
                const fechaInicio = new Date(planAlumno.fechaInicio);
                const totalSesiones = (planAlumno.dias?.length || 0) * (planAlumno.totalSemanas || 1);
                const asistenciasMusculacion = data.asistencia.filter(
                    (a: Asistencia) =>
                        a.actividad === 'Musculación' &&
                        a.presente &&
                        new Date(a.fecha) >= fechaInicio
                ).length;
                const remaining = totalSesiones - asistenciasMusculacion;
                setDiasRestantes(remaining <= 0 ? 0 : remaining);
            } else {
                setDiasRestantes(null); // Sin plan o con fecha inválida
            }
        }
    };

    useEffect(() => {
        if (id) {
            fetchAlumno();
        }
    }, [id]);

    // ── Action handlers ─────────────────────────────────────────────────────

    const pedirSplitMixto = async (total: number): Promise<{ efectivo: number; transferencia: number } | null> => {
        const { value } = await Swal.fire({
            ...swalBase,
            title: 'Dividir el pago',
            html: `
                <div class="swal-form-body">
                    <p style="text-align:center;color:rgba(255,255,255,0.6);font-size:0.875rem;margin:0 0 1rem;">
                        Total a cobrar: <strong style="color:#fff;">$${total.toLocaleString('es-AR')}</strong>
                    </p>
                    <label class="swal-form-label">Efectivo ($)</label>
                    <input id="split-efectivo" type="text" inputmode="numeric" class="swal2-input" placeholder="0">
                    <label class="swal-form-label">Transferencia ($)</label>
                    <input id="split-transferencia" type="text" inputmode="numeric" class="swal2-input" placeholder="0">
                </div>
            `,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Confirmar',
            cancelButtonText: 'Cancelar',
            preConfirm: () => {
                const efectivo = Number((document.getElementById('split-efectivo') as HTMLInputElement).value.replace(/\D/g, '')) || 0;
                const transferencia = Number((document.getElementById('split-transferencia') as HTMLInputElement).value.replace(/\D/g, '')) || 0;
                if (efectivo + transferencia !== total) {
                    Swal.showValidationMessage(`La suma debe dar $${total.toLocaleString('es-AR')} (ingresaste $${(efectivo + transferencia).toLocaleString('es-AR')})`);
                    return;
                }
                return { efectivo, transferencia };
            },
        });
        return value ?? null;
    };

    const marcarPagoMes = async () => {
        const opcionesTarifas = tarifas.reduce((options, tarifa) => {
            options[tarifa.dias] = `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span>${tarifa.dias} día${tarifa.dias > 1 ? 's' : ''} por semana</span>
                    <strong>$${tarifa.valor}</strong>
                </div>`;
            return options;
        }, {} as Record<number, string>);

        const { value: diasMusculacion } = await Swal.fire({
            ...swalBase,
            title: 'Días de musculación por semana',
            input: 'select',
            inputOptions: opcionesTarifas,
            inputPlaceholder: 'Selecciona una opción',
            showCancelButton: true,
            confirmButtonText: 'Aceptar',
            cancelButtonText: 'Cancelar',
        });

        if (!diasMusculacion) return;

        const tarifaSeleccionada = tarifas.find(t => t.dias === Number(diasMusculacion));
        if (!tarifaSeleccionada) {
            Swal.fire({ ...swalNotify, icon: 'error', title: 'No se encontró una tarifa para los días seleccionados.' });
            return;
        }

        const { value: metodoPago } = await Swal.fire({
            ...swalBase,
            title: 'Método de pago',
            input: 'radio',
            inputOptions: { efectivo: 'Efectivo', transferencia: 'Transferencia', mixto: 'Mixto (efectivo + transferencia)' },
            inputValidator: (value) => { if (!value) return 'Debes seleccionar un método de pago'; return null; },
            confirmButtonText: 'Aceptar',
            cancelButtonText: 'Cancelar',
        });
        if (!metodoPago) return;

        const metodoLabel = metodoPago === 'efectivo' ? 'Efectivo' : metodoPago === 'transferencia' ? 'Transferencia' : 'Mixto';

        const hoy = new Date();
        const esDespuesDel10 = hoy.getDate() > 10;
        const montoRecargoDisponible = esDespuesDel10 ? recargoDiez : 0;
        const labelRecargo = `Recargo por día 10 ($${recargoDiez.toFixed(2)})`;

        const confirmacion = await Swal.fire({
            ...swalBase,
            title: 'Confirmar cobro',
            html: `
                <div class="swal-form-body">
                    <p style="text-align:center;color:#475569;font-size:0.875rem;margin:0 0 0.75rem;">
                        Días de musculación: <strong>${diasMusculacion}</strong><br>
                        Método: <strong>${metodoLabel}</strong><br>
                        Precio: <strong>$${tarifaSeleccionada.valor}</strong>
                    </p>
                    ${montoRecargoDisponible > 0 ? `
                    <label class="swal-form-label" style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;text-transform:none;font-size:0.85rem;color:#334155;">
                        <input type="checkbox" id="swal-aplicar-recargo" checked style="width:16px;height:16px;accent-color:#059669;">
                        ${labelRecargo}
                    </label>` : ''}
                </div>
            `,
            preConfirm: () => {
                const checkbox = document.getElementById('swal-aplicar-recargo') as HTMLInputElement;
                return { aplicarRecargo: checkbox?.checked ?? false };
            },
            showCancelButton: true,
            confirmButtonText: 'Cobrar',
            cancelButtonText: 'Cancelar',
        });

        if (!confirmacion.isConfirmed) return;

        try {
            const aplicarRecargo = confirmacion.value?.aplicarRecargo;
            const mesActual = new Date().toLocaleString('es-ES', { month: 'long' }).toLowerCase();
            const montoRecargo = aplicarRecargo ? montoRecargoDisponible : 0;
            const total = tarifaSeleccionada.valor + montoRecargo;

            let split: { efectivo: number; transferencia: number } | null = null;
            if (metodoPago === 'mixto') {
                split = await pedirSplitMixto(total);
                if (!split) return;
            }

            const res = await fetch('/api/alumnos/pagos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    alumnoId: id,
                    nuevoPago: {
                        mes: mesActual,
                        fechaPago: new Date(),
                        diasMusculacion: Number(diasMusculacion),
                        tarifa: tarifaSeleccionada.valor,
                        metodoPago,
                        recargo: montoRecargo,
                        totalPagado: total,
                        ...(split ? { montoEfectivo: split.efectivo, montoTransferencia: split.transferencia } : {}),
                    },
                }),
            });
            if (res.ok) {
                Swal.fire({ ...swalNotify, icon: 'success', title: 'Pago registrado correctamente' });
                fetchAlumno();
            } else {
                Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al registrar el pago' });
            }
        } catch {
            Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al registrar el pago' });
        }
    };

    const iniciarPlan = async () => {
        const { value: formValues } = await Swal.fire({
            ...swalBase,
            title: 'Iniciar plan de entrenamiento',
            html: `
                <div class="swal-form-body">
                    <label class="swal-form-label">Duración (clases)</label>
                    <input type="number" id="duracion" class="swal2-input" placeholder="Ej: 20">
                    <label class="swal-form-label">Fecha de inicio</label>
                    <input type="date" id="fecha" class="swal2-input" value="${new Date().toISOString().split('T')[0]}">
                </div>
            `,
            showCancelButton: true,
            focusConfirm: false,
            preConfirm: () => {
                const duracion = (document.getElementById('duracion') as HTMLInputElement).value;
                const fecha = (document.getElementById('fecha') as HTMLInputElement).value;
                if (!duracion || Number(duracion) <= 0) { Swal.showValidationMessage('Debes ingresar una duración válida'); return; }
                if (!fecha) { Swal.showValidationMessage('Debes seleccionar una fecha de inicio'); return; }
                return { duracion: Number(duracion), fechaInicio: fecha };
            },
            confirmButtonText: 'Aceptar',
            cancelButtonText: 'Cancelar',
        });

        if (!formValues) return;
        try {
            const res = await fetch(`/api/alumnos/${id}/plan`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fechaInicio: formValues.fechaInicio, duracion: formValues.duracion, terminado: false }),
            });
            if (res.ok) { Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan de entrenamiento iniciado' }); fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo iniciar el plan de entrenamiento' });
        } catch {
            Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al iniciar el plan' });
        }
    };

    const guardarAlumno = async (alumnoActualizado: any) => {
        try {
            const res = await fetch('/api/alumnos', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id, ...alumnoActualizado }),
            });
            if (!res.ok) throw new Error();
            Swal.fire({ ...swalNotify, icon: 'success', title: 'Alumno actualizado correctamente', showConfirmButton: false, timer: 1500 });
            fetchAlumno();
        } catch {
            Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al actualizar el alumno' });
        }
    };

    const handleEditarAlumno = async () => {
        if (!alumno) return;
        const { value: formValues } = await Swal.fire({
            ...swalBase,
            title: 'Editar alumno',
            html: `
                <div class="swal-form-body swal-form-grid">
                    <div>
                        <label class="swal-form-label">Nombre</label>
                        <input id="swal-nombre" class="swal2-input" value="${alumno.nombre || ''}">
                    </div>
                    <div>
                        <label class="swal-form-label">Apellido</label>
                        <input id="swal-apellido" class="swal2-input" value="${alumno.apellido || ''}">
                    </div>
                    <div>
                        <label class="swal-form-label">DNI</label>
                        <input id="swal-dni" class="swal2-input" value="${alumno.dni || ''}">
                    </div>
                    <div>
                        <label class="swal-form-label">Fecha de nacimiento</label>
                        <input id="swal-fecha-nac" class="swal2-input" type="date" value="${alumno.fechaNacimiento ? new Date(alumno.fechaNacimiento).toISOString().split('T')[0] : ''}">
                    </div>
                    <div>
                        <label class="swal-form-label">Teléfono</label>
                        <input id="swal-telefono" class="swal2-input" value="${alumno.telefono || ''}">
                    </div>
                    <div>
                        <label class="swal-form-label">Email</label>
                        <input id="swal-email" class="swal2-input" value="${alumno.email || ''}">
                    </div>
                    <div>
                        <label class="swal-form-label">Área</label>
                        <select id="swal-area" class="swal2-select">
                            <option value="">Sin área</option>
                            <option value="fuerza" ${alumno.area === 'fuerza' ? 'selected' : ''}>💪 Fuerza y condición</option>
                            <option value="masa_muscular" ${alumno.area === 'masa_muscular' ? 'selected' : ''}>🏋️ Masa muscular</option>
                            <option value="salud" ${alumno.area === 'salud' ? 'selected' : ''}>❤️ Salud y calidad de vida</option>
                            <option value="composicion" ${alumno.area === 'composicion' ? 'selected' : ''}>⚖️ Composición corporal</option>
                            <option value="rendimiento" ${alumno.area === 'rendimiento' ? 'selected' : ''}>🏅 Rendimiento deportivo</option>
                            <option value="formacion" ${alumno.area === 'formacion' ? 'selected' : ''}>🌱 Formación (10-17 años)</option>
                            <option value="retomar" ${alumno.area === 'retomar' ? 'selected' : ''}>🔄 Retomar actividad</option>
                        </select>
                    </div>
                    <div>
                        <label class="swal-form-label">Nivel de experiencia</label>
                        <select id="swal-nivel" class="swal2-select">
                            <option value="">Sin especificar</option>
                            <option value="nunca" ${alumno.nivelExperiencia === 'nunca' ? 'selected' : ''}>Primera vez en un gym</option>
                            <option value="alguna_vez" ${alumno.nivelExperiencia === 'alguna_vez' ? 'selected' : ''}>Entrenó alguna vez</option>
                            <option value="hace_tiempo" ${alumno.nivelExperiencia === 'hace_tiempo' ? 'selected' : ''}>Entrena hace tiempo</option>
                        </select>
                    </div>
                    <div>
                        <label class="swal-form-label">Días/semana</label>
                        <select id="swal-dias" class="swal2-select">
                            <option value="">Sin especificar</option>
                            ${[1,2,3,4,5].map(d => `<option value="${d}" ${alumno.diasEntrenaSemana === d ? 'selected' : ''}>${d} día${d > 1 ? 's' : ''}</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="swal-form-label">Franja horaria</label>
                        <select id="swal-horario" class="swal2-select">
                            <option value="">Sin especificar</option>
                            <option value="mañana" ${alumno.horarioEntrenamiento === 'mañana' ? 'selected' : ''}>Mañana (6 a 12hs)</option>
                            <option value="siesta" ${alumno.horarioEntrenamiento === 'siesta' ? 'selected' : ''}>Siesta (12 a 15hs)</option>
                            <option value="tarde" ${alumno.horarioEntrenamiento === 'tarde' ? 'selected' : ''}>Tarde (15 a 18hs)</option>
                            <option value="tarde-noche" ${alumno.horarioEntrenamiento === 'tarde-noche' ? 'selected' : ''}>Tarde-Noche (18 a 21hs)</option>
                        </select>
                    </div>
                    <div style="grid-column: 1 / -1;">
                        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                            <input id="swal-exento" type="checkbox" ${alumno.exentoCuota ? 'checked' : ''} style="width:16px;height:16px;">
                            <span class="swal-form-label" style="margin:0;">Exento de cuota (no genera alertas de pago — ej. profes que solo registran asistencia)</span>
                        </label>
                    </div>
                </div>
            `,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Guardar',
            cancelButtonText: 'Cancelar',
            width: '50rem',
            preConfirm: () => ({
                nombre: (document.getElementById('swal-nombre') as HTMLInputElement).value,
                apellido: (document.getElementById('swal-apellido') as HTMLInputElement).value,
                dni: (document.getElementById('swal-dni') as HTMLInputElement).value,
                fechaNacimiento: (document.getElementById('swal-fecha-nac') as HTMLInputElement).value || null,
                telefono: (document.getElementById('swal-telefono') as HTMLInputElement).value,
                email: (document.getElementById('swal-email') as HTMLInputElement).value,
                area: (document.getElementById('swal-area') as HTMLSelectElement).value || null,
                nivelExperiencia: (document.getElementById('swal-nivel') as HTMLSelectElement).value || null,
                diasEntrenaSemana: Number((document.getElementById('swal-dias') as HTMLSelectElement).value) || null,
                horarioEntrenamiento: (document.getElementById('swal-horario') as HTMLSelectElement).value || null,
                exentoCuota: (document.getElementById('swal-exento') as HTMLInputElement).checked,
                horaExactaEntrenamiento: alumno.horaExactaEntrenamiento || '',
                patologias: alumno.patologias || '',
                objetivos: alumno.objetivos || '',
                historialDeportivo: alumno.historialDeportivo || '',
                historialDeVida: alumno.historialDeVida || '',
            }),
        });
        if (formValues) await guardarAlumno({ ...alumno, ...formValues });
    };

    const handleResetPassword = async () => {
        if (!alumno) return;
        const { value: newPassword } = await Swal.fire({
            ...swalBase,
            title: 'Nueva contraseña',
            html: `
                <div class="swal-form-body">
                    <p style="color:#475569;font-size:0.875rem;margin:0 0 1rem;">
                        Establecé una nueva contraseña para <strong>${alumno.nombre} ${alumno.apellido}</strong>.
                    </p>
                    <label class="swal-form-label">Contraseña</label>
                    <input type="password" id="swal-new-pwd" class="swal2-input" placeholder="Mínimo 6 caracteres">
                </div>
            `,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Guardar',
            cancelButtonText: 'Cancelar',
            preConfirm: () => {
                const val = (document.getElementById('swal-new-pwd') as HTMLInputElement).value;
                if (!val || val.length < 6) { Swal.showValidationMessage('Mínimo 6 caracteres'); return false; }
                return val;
            },
        });
        if (!newPassword) return;
        try {
            const res = await fetch(`/api/alumnos/${id}/password`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: newPassword }),
            });
            if (res.ok) Swal.fire({ ...swalNotify, icon: 'success', title: 'Contraseña actualizada' });
            else { const d = await res.json(); Swal.fire({ ...swalNotify, icon: 'error', title: d.error || 'Error al actualizar la contraseña' }); }
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error de conexión' }); }
    };

    const handleVaciarHistorial = async () => {
        if (!alumno) return;
        const nombreCompleto = `${alumno.nombre} ${alumno.apellido}`;
        const { value: confirmText } = await Swal.fire({
            ...swalDanger,
            title: 'Vaciar historial',
            html: `
                <div class="swal-form-body">
                    <p style="color:rgba(255,255,255,0.6);font-size:0.875rem;margin:0 0 1rem;">
                        Esto borra <strong>todas las asistencias, todos los pagos y el historial de planes de entrenamiento</strong> de <strong>${nombreCompleto}</strong>, de todos los meses. No se puede deshacer.
                    </p>
                    <label class="swal-form-label">Escribí "${nombreCompleto}" para confirmar</label>
                    <input id="swal-confirm-nombre" class="swal2-input" placeholder="${nombreCompleto}">
                </div>
            `,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Vaciar historial',
            cancelButtonText: 'Cancelar',
            preConfirm: () => (document.getElementById('swal-confirm-nombre') as HTMLInputElement).value,
        });
        if (confirmText !== nombreCompleto) {
            if (confirmText !== undefined) Swal.fire({ ...swalNotify, icon: 'error', title: 'El nombre no coincide, no se hizo ningún cambio' });
            return;
        }
        try {
            const res = await fetch(`/api/alumnos/${id}/reset-historial`, { method: 'POST' });
            if (res.ok) {
                Swal.fire({ ...swalNotify, icon: 'success', title: 'Historial vaciado correctamente' });
                fetchAlumno();
            } else {
                const d = await res.json().catch(() => ({}));
                Swal.fire({ ...swalNotify, icon: 'error', title: d.error || 'Error al vaciar el historial' });
            }
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error de conexión' }); }
    };

    const eliminarAlumno = async () => {
        const result = await Swal.fire({
            ...swalDanger,
            title: '¿Eliminar alumno?',
            text: 'Esta acción no se puede deshacer',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Eliminar',
            cancelButtonText: 'Cancelar',
        });
        if (!result.isConfirmed) return;
        try {
            const res = await fetch('/api/alumnos', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id }),
            });
            if (res.ok) {
                Swal.fire({ ...swalNotify, icon: 'success', title: 'Alumno eliminado correctamente', showConfirmButton: false, timer: 1500 });
                router.push('/alumnos');
            } else {
                Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar el alumno' });
            }
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Hubo un problema al eliminar el alumno' }); }
    };

    // ── End action handlers ─────────────────────────────────────────────────

    if (!alumno) {
        return <Loader />;
    }

    // Mobile calendar data
    const nowCalendar = new Date();
    const asistenciasMapMob: Record<string, Asistencia[]> = {};
    (alumno.asistencia || []).filter((a: Asistencia) => a.presente).forEach((a: Asistencia) => {
        const key = toLocalKey(a.fecha);
        if (!asistenciasMapMob[key]) asistenciasMapMob[key] = [];
        asistenciasMapMob[key].push(a);
    });
    const pagosMapMob: Record<string, Pago[]> = {};
    (alumno.pagos || []).forEach((p: Pago) => {
        const key = toLocalKey(p.fechaPago);
        if (!pagosMapMob[key]) pagosMapMob[key] = [];
        pagosMapMob[key].push(p);
    });
    const mobTodayKey = `${nowCalendar.getFullYear()}-${String(nowCalendar.getMonth()+1).padStart(2,'0')}-${String(nowCalendar.getDate()).padStart(2,'0')}`;

    // Parsea "YYYY-MM-DD" como medianoche LOCAL (evita desfase UTC)
    const parseLocalDate = (dateStr: string): Date => {
        const [y, m, d] = dateStr.split('-').map(Number);
        return new Date(y, m - 1, d);
    };
    const todayLocal = new Date(nowCalendar.getFullYear(), nowCalendar.getMonth(), nowCalendar.getDate());

    // Plan range map: active (green) and completed (red)
    const planDaysMap: Record<string, 'active' | 'completed'> = {};
    // Plan boundary map: days that mark start/end of a plan
    const planBoundaryMap: Record<string, 'start' | 'end'> = {};

    const planByDateMap: Record<string, { type: 'active'; plan: any } | { type: 'historial'; plan: any; planId: string }> = {};

    // Prefer the newer plan: if planAlumnoActivo started after planEntrenamiento, use it as active
    const embStart = alumno.planEntrenamiento?.fechaInicio && !alumno.planEntrenamiento?.terminado
        ? new Date(alumno.planEntrenamiento.fechaInicio).getTime()
        : 0;
    const ejStart = planAlumnoActivo?.fechaInicio
        ? new Date(planAlumnoActivo.fechaInicio).getTime()
        : 0;
    const useEjPlan = ejStart > embStart;

    if (alumno.planEntrenamiento?.fechaInicio && !alumno.planEntrenamiento?.terminado && !useEjPlan) {
        const startStr = convertirAFechaLocal(alumno.planEntrenamiento.fechaInicio);
        const cur = parseLocalDate(startStr);
        planBoundaryMap[startStr] = 'start';
        planByDateMap[startStr] = { type: 'active', plan: alumno.planEntrenamiento };
        while (cur <= todayLocal) {
            const k = `${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,'0')}-${String(cur.getDate()).padStart(2,'0')}`;
            planDaysMap[k] = 'active';
            cur.setDate(cur.getDate() + 1);
        }
        // Treat the outdated embedded plan as if it ended the day the new exercise plan started
    } else if (planAlumnoActivo?.fechaInicio) {
        // If there's an older embedded plan that wasn't closed, show it as completed ending on the Nth session
        if (alumno.planEntrenamiento?.fechaInicio && !alumno.planEntrenamiento?.terminado && useEjPlan) {
            const oldStart = convertirAFechaLocal(alumno.planEntrenamiento.fechaInicio);
            const oldStartDate = parseLocalDate(oldStart);
            const duracion = alumno.planEntrenamiento.duracion || 0;

            // Find the Nth Musculación session (N = duracion) → that's the actual end date
            const sesiones = alumno.asistencia
                .filter((a: Asistencia) => a.actividad === 'Musculación' && a.presente && new Date(a.fecha) >= oldStartDate)
                .sort((a: Asistencia, b: Asistencia) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
            const endSession = duracion > 0 && sesiones.length >= duracion
                ? sesiones[duracion - 1]
                : sesiones[sesiones.length - 1];
            const endStr = endSession
                ? convertirAFechaLocal(endSession.fecha)
                : (() => {
                    const d = parseLocalDate(convertirAFechaLocal(planAlumnoActivo.fechaInicio));
                    d.setDate(d.getDate() - 1);
                    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
                })();

            const curOld = parseLocalDate(oldStart);
            const endOld = parseLocalDate(endStr);
            planBoundaryMap[oldStart] = 'start';
            planBoundaryMap[endStr] = 'end';
            while (curOld <= endOld) {
                const k = `${curOld.getFullYear()}-${String(curOld.getMonth()+1).padStart(2,'0')}-${String(curOld.getDate()).padStart(2,'0')}`;
                planDaysMap[k] = 'completed';
                curOld.setDate(curOld.getDate() + 1);
            }
        }
    }
    for (const plan of alumno.planEntrenamientoHistorial || []) {
        if (!plan.fechaInicio || !plan.fechaFin) continue;
        const startStr = convertirAFechaLocal(plan.fechaInicio);
        const endStr = convertirAFechaLocal(plan.fechaFin);
        planBoundaryMap[startStr] = 'start';
        planBoundaryMap[endStr] = 'end';
        planByDateMap[startStr] = { type: 'historial', plan, planId: plan._id };
        planByDateMap[endStr] = { type: 'historial', plan, planId: plan._id };
        const cur = parseLocalDate(startStr);
        const pe = parseLocalDate(endStr);
        while (cur <= pe) {
            const k = `${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,'0')}-${String(cur.getDate()).padStart(2,'0')}`;
            if (!planDaysMap[k]) planDaysMap[k] = 'completed';
            cur.setDate(cur.getDate() + 1);
        }
    }

    // Helper: add one day using local-time constructor to avoid UTC timezone shift
    const addOneDay = (dateStr: string) => {
        const [y, m, d] = dateStr.split('-').map(Number);
        const next = new Date(y, m - 1, d + 1);
        return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    };

    const localToday = (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();

    const asistenciasPlan = (() => {
        const fi = alumno.planEntrenamiento?.fechaInicio && !alumno.planEntrenamiento?.terminado
            ? new Date(alumno.planEntrenamiento.fechaInicio)
            : planAlumnoActivo?.fechaInicio
                ? new Date(planAlumnoActivo.fechaInicio)
                : null;
        if (!fi) return 0;
        return alumno.asistencia.filter((a: Asistencia) =>
            a.actividad === 'Musculación' && a.presente && new Date(a.fecha) >= fi
        ).length;
    })();

    const events: EventInput[] = [
        // Asistencias
        ...alumno.asistencia.map((asistencia) => {
            let color = '';
            switch (asistencia.actividad) {
                case 'Musculación': color = '#007bff'; break;
                case 'Intermitente': color = '#ff851b'; break;
                case 'Otro': color = '#f1c40f'; break;
                default: color = '#28a745';
            }
            return asistencia.presente ? {
                title: asistencia.actividad,
                start: asistencia.fecha,
                display: 'list-item',
                color,
                extendedProps: { _id: asistencia._id, tipo: 'actividad' },
            } : null;
        }).filter(Boolean),

        // Plan activo (planEntrenamiento embebido): rango desde inicio hasta hoy
        alumno.planEntrenamiento?.fechaInicio && !alumno.planEntrenamiento?.terminado && {
            title: `Plan iniciado (${asistenciasPlan}/${alumno.planEntrenamiento.duracion})`,
            start: convertirAFechaLocal(alumno.planEntrenamiento.fechaInicio),
            end: addOneDay(localToday),
            display: 'block',
            backgroundColor: '#bbf7d0',
            borderColor: '#4ade80',
            textColor: '#15803d',
            extendedProps: { tipo: 'plan' },
        },

        // Plan activo (PlanAlumno con ejercicios) cuando no hay planEntrenamiento embebido
        !alumno.planEntrenamiento?.fechaInicio && planAlumnoActivo?.fechaInicio && {
            title: `${planAlumnoActivo.nombre ?? 'Plan'} (${asistenciasPlan}/${(planAlumnoActivo.dias?.length || 0) * (planAlumnoActivo.totalSemanas || 1)})`,
            start: convertirAFechaLocal(planAlumnoActivo.fechaInicio),
            end: addOneDay(localToday),
            display: 'block',
            backgroundColor: '#bbf7d0',
            borderColor: '#4ade80',
            textColor: '#15803d',
            extendedProps: { tipo: 'plan' },
        },

        // Planes históricos: rango completo de inicio a fin (rojo = finalizado)
        ...alumno.planEntrenamientoHistorial.map((plan: any) => {
            const inicioStr = convertirAFechaLocal(plan.fechaInicio);
            const finStr = convertirAFechaLocal(plan.fechaFin);
            return {
                title: `Plan completado`,
                start: inicioStr,
                end: addOneDay(finStr),
                display: 'block',
                backgroundColor: '#fecaca',
                borderColor: '#f87171',
                textColor: '#b91c1c',
                extendedProps: { tipo: 'planHistorial', planId: plan._id, plan },
            };
        }),

        // Pagos — use local date+time so list view shows actual registration time
        ...alumno.pagos.map((pago) => {
            const pf = new Date(pago.fechaPago);
            const pStart = `${pf.getFullYear()}-${String(pf.getMonth() + 1).padStart(2, '0')}-${String(pf.getDate()).padStart(2, '0')}T${String(pf.getHours()).padStart(2, '0')}:${String(pf.getMinutes()).padStart(2, '0')}:00`;
            return {
                title: `Pago ${pago.mes}`,
                start: pStart,
                allDay: false,
                display: 'block',
                color: '#28a745',
                extendedProps: { _id: pago._id, tipo: 'pago', tarifa: pago.tarifa },
            };
        }),
    ].filter(Boolean) as EventInput[];

    const getTodayStr = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const openDayModal = (dateKey: string) => {
        setDayModal(dateKey);
        setDayModalStep('menu');
        setDayModalActTipo('');
        const n = new Date();
        const m = Math.round(n.getMinutes() / 5) * 5;
        setDayModalActHora(`${String(m >= 60 ? (n.getHours() + 1) % 24 : n.getHours()).padStart(2,'0')}:${String(m >= 60 ? 0 : m).padStart(2,'0')}`);
        setDayModalPlanDur('');
        setDayModalPagoDias(null);
        setDayModalPagoMetodo('');
        setDayModalMontoEfectivo('');
        setDayModalMontoTransferencia('');
        setDayModalPagoRecargo(true);
        setDayModalEspecial(null);
    };

    const closeDayModal = () => {
        setDayModal(null);
        setDayModalStep('menu');
    };

    const submitDayModalActividad = async () => {
        if (!dayModalActTipo || !dayModal || dayModalSaving) return;
        setDayModalSaving(true);
        try {
            const [year, month, day] = dayModal.split('-').map(Number);
            const [hh, mm] = dayModalActHora.split(':').map(Number);
            const fechaLocal = new Date(year, month - 1, day, hh, mm);
            const res = await fetch(`/api/asistencias/${id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fecha: fechaLocal.toISOString(), actividad: dayModalActTipo, presente: true }),
            });
            if (res.ok) { closeDayModal(); await fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al registrar asistencia' });
        } finally {
            setDayModalSaving(false);
        }
    };

    const submitDayModalPlan = async () => {
        if (!dayModalPlanDur || !dayModal || dayModalSaving) return;
        setDayModalSaving(true);
        try {
            const res = await fetch(`/api/alumnos/${id}/plan`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fechaInicio: dayModal, duracion: Number(dayModalPlanDur), terminado: false }),
            });
            if (res.ok) { closeDayModal(); await fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al iniciar plan' });
        } finally {
            setDayModalSaving(false);
        }
    };

    const handleEspecialCard = async () => {
        const ahora = new Date();
        const hoy = ahora.toISOString().split('T')[0];
        const finDeMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).toISOString().split('T')[0];
        const { value: datosEsp } = await Swal.fire({
            ...swalBase,
            title: 'Pago especial',
            html: `<div class="swal-form-body">
                <p style="text-align:center;color:rgba(255,255,255,0.5);font-size:0.8rem;margin:0 0 0.75rem;">Por defecto cubre hasta fin de mes — acortalo solo si es por un día suelto.</p>
                <div><label class="swal-form-label">Monto ($) *</label><input id="esp-monto" class="swal2-input" inputmode="numeric" placeholder="0"></div>
                <div><label class="swal-form-label">Días por semana *</label><input id="esp-dias" class="swal2-input" inputmode="numeric" placeholder="Ej: 3"></div>
                <div><label class="swal-form-label">Desde *</label><input id="esp-desde" class="swal2-input" type="date" value="${hoy}"></div>
                <div><label class="swal-form-label">Hasta *</label><input id="esp-hasta" class="swal2-input" type="date" value="${finDeMes}"></div>
            </div>`,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Confirmar',
            cancelButtonText: 'Cancelar',
            preConfirm: () => {
                const monto = Number((document.getElementById('esp-monto') as HTMLInputElement).value.replace(/\D/g, ''));
                const dias = Number((document.getElementById('esp-dias') as HTMLInputElement).value);
                const desde = (document.getElementById('esp-desde') as HTMLInputElement).value;
                const hasta = (document.getElementById('esp-hasta') as HTMLInputElement).value;
                if (!monto || !dias || !desde || !hasta) { Swal.showValidationMessage('Completá todos los campos'); return; }
                if (hasta < desde) { Swal.showValidationMessage('La fecha hasta debe ser igual o posterior a desde'); return; }
                return { monto, dias, desde, hasta };
            },
        });
        if (!datosEsp) return;
        setDayModalEspecial(datosEsp);
        setDayModalPagoDias(0);
        setDayModalPagoRecargo(false);
    };

    const submitDayModalPago = async () => {
        if (dayModalPagoDias === null || !dayModalPagoMetodo || !dayModal || dayModalSaving) return;
        const splitMixto = () => {
            const efectivo = Number(dayModalMontoEfectivo.replace(/\D/g, '')) || 0;
            const transferencia = Number(dayModalMontoTransferencia.replace(/\D/g, '')) || 0;
            return { efectivo, transferencia };
        };
        setDayModalSaving(true);
        try {
            if (dayModalPagoDias === 0 && dayModalEspecial) {
                if (dayModalPagoMetodo === 'mixto') {
                    const { efectivo, transferencia } = splitMixto();
                    if (efectivo + transferencia !== dayModalEspecial.monto) {
                        Swal.fire({ ...swalNotify, icon: 'error', title: `La suma debe dar $${dayModalEspecial.monto.toLocaleString('es-AR')}` });
                        setDayModalSaving(false);
                        return;
                    }
                }
                const mesDesde = new Date(dayModalEspecial.desde + 'T12:00:00').toLocaleString('es-ES', { month: 'long' }).toLowerCase();
                const res = await fetch('/api/alumnos/pagos', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        alumnoId: id,
                        nuevoPago: {
                            mes: `especial-${mesDesde}`,
                            // Antes quedaba siempre "hoy": si se cargaba un pago especial para cubrir
                            // un mes anterior, Finanzas lo sumaba al mes en que se CARGÓ el pago, no
                            // al mes que en realidad cubría. Usamos la fecha "Desde" elegida.
                            fechaPago: new Date(dayModalEspecial.desde + 'T12:00:00').toISOString(),
                            diasMusculacion: dayModalEspecial.dias,
                            tarifa: dayModalEspecial.monto,
                            metodoPago: dayModalPagoMetodo,
                            recargo: 0,
                            esEspecial: true,
                            fechaDesde: new Date(dayModalEspecial.desde + 'T12:00:00').toISOString(),
                            fechaHasta: new Date(dayModalEspecial.hasta + 'T23:59:59').toISOString(),
                            ...(dayModalPagoMetodo === 'mixto' ? { montoEfectivo: splitMixto().efectivo, montoTransferencia: splitMixto().transferencia } : {}),
                        },
                    }),
                });
                if (res.ok) { closeDayModal(); await fetchAlumno(); }
                else Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al registrar pago' });
                return;
            }
            const tarifaSel = tarifas.find(t => t.dias === dayModalPagoDias);
            if (!tarifaSel) return;
            const selDate = new Date(dayModal + 'T12:00:00');
            // Si el día elegido es hoy, el pago se registra con la hora real (para que
            // aparezca en el cierre de caja del turno actual); si es un día pasado, se
            // guarda al mediodía de ese día (no importa la hora exacta, ya quedó fuera
            // de cualquier caja abierta de todos modos).
            const fechaPagoReal = dayModal === getTodayStr() ? new Date() : selDate;
            const esMesPasado = selDate < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
            const recargoAplicable = esMesPasado ? recargoMes : (selDate.getDate() > 10 ? recargoDiez : 0);
            const montoRecargo = dayModalPagoRecargo ? recargoAplicable : 0;
            const totalDia = tarifaSel.valor + montoRecargo;
            if (dayModalPagoMetodo === 'mixto') {
                const { efectivo, transferencia } = splitMixto();
                if (efectivo + transferencia !== totalDia) {
                    Swal.fire({ ...swalNotify, icon: 'error', title: `La suma debe dar $${totalDia.toLocaleString('es-AR')}` });
                    setDayModalSaving(false);
                    return;
                }
            }
            const mesNombre = selDate.toLocaleString('es-ES', { month: 'long' }).toLowerCase();
            const res = await fetch('/api/alumnos/pagos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    alumnoId: id,
                    nuevoPago: {
                        mes: mesNombre,
                        fechaPago: fechaPagoReal.toISOString(),
                        diasMusculacion: dayModalPagoDias,
                        tarifa: tarifaSel.valor,
                        metodoPago: dayModalPagoMetodo,
                        recargo: montoRecargo,
                        totalPagado: totalDia,
                        ...(dayModalPagoMetodo === 'mixto' ? { montoEfectivo: splitMixto().efectivo, montoTransferencia: splitMixto().transferencia } : {}),
                    },
                }),
            });
            if (res.ok) { closeDayModal(); await fetchAlumno(); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al registrar pago' });
        } finally {
            setDayModalSaving(false);
        }
    };

    // Seleccionar fecha para agregar o editar una actividad, plan o pago
    const handleDateSelect = async (selectInfo: DateSelectArg, forceAction?: 'plan' | 'actividad' | 'pago') => {
        const fechaSeleccionada = selectInfo.startStr;

        let action: string | undefined = forceAction;
        if (!action) {
            const result = await Swal.fire({
                ...swalBase,
                title: 'Seleccionar acción',
                input: 'select',
                inputOptions: {
                    plan: 'Ingresar duración del plan',
                    actividad: 'Ingresar actividad',
                    pago: 'Registrar pago',
                },
                inputPlaceholder: 'Selecciona una opción',
                showCancelButton: true,
                confirmButtonText: 'Aceptar',
                cancelButtonText: 'Cancelar',
            });
            action = result.value;
        }

        if (action === 'plan') {
            const { value: duracion } = await Swal.fire({
                ...swalBase,
                title: 'Duración del plan de entrenamiento',
                input: 'number',
                inputLabel: 'Cantidad de días de entrenamiento',
                inputPlaceholder: 'Ej: 20',
                showCancelButton: true,
                inputValidator: (value) => {
                    if (!value || Number(value) <= 0) return 'Debes ingresar una duración válida';
                    return null;
                },
                confirmButtonText: 'Aceptar',
                cancelButtonText: 'Cancelar',
            });

            if (duracion) {
                try {
                    const response = await fetch(`/api/alumnos/${id}/plan`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ fechaInicio: fechaSeleccionada, duracion: Number(duracion), terminado: false }),
                    });
                    if (response.ok) {
                        Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan de entrenamiento actualizado' });
                        fetchAlumno();
                    } else {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar el plan de entrenamiento' });
                    }
                } catch {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al actualizar el plan' });
                }
            }
        } else if (action === 'actividad') {
            const { value: actividad } = await Swal.fire({
                ...swalBase,
                title: 'Ingresar Actividad',
                input: 'select',
                inputOptions: {
                    Musculación: 'Musculación',
                    Intermitente: 'Intermitente',
                    Otro: 'Otro',
                },
                inputPlaceholder: 'Selecciona una actividad',
                showCancelButton: true,
                confirmButtonText: 'Aceptar',
                cancelButtonText: 'Cancelar',
            });

            if (actividad) {
                // Verificar si ya existe esta actividad para la fecha seleccionada
                const actividadDuplicada = alumno?.asistencia.some(
                    (asistencia: Asistencia) =>
                        asistencia.fecha.startsWith(fechaSeleccionada) && asistencia.actividad === actividad && asistencia.presente
                );

                if (actividadDuplicada) {
                    Swal.fire({ ...swalNotify, icon: 'info', title: 'Actividad duplicada', text: `Ya tienes registrada la actividad "${actividad}" para esta fecha.` });
                    return;
                }

                const { value: fechaHora } = await Swal.fire({
                    ...swalBase,
                    title: 'Hora de la actividad',
                    html: `
                        <div class="swal-form-body">
                            <label class="swal-form-label">Hora</label>
                            <input type="time" id="hora-actividad" value="12:00" class="swal2-input">
                        </div>
                    `,
                    focusConfirm: false,
                    preConfirm: () => {
                        const hora = (document.getElementById('hora-actividad') as HTMLInputElement).value;
                        if (!hora) {
                            Swal.showValidationMessage('La hora no puede estar vacía');
                        }
                        const [year, month, day] = fechaSeleccionada.split('-');
                        const [hh, mm] = hora.split(':');
                        const fechaLocal = new Date(Number(year), Number(month) - 1, Number(day), Number(hh), Number(mm));
                        return fechaLocal.toISOString();
                    },
                    showCancelButton: true,
                    confirmButtonText: 'Aceptar',
                    cancelButtonText: 'Cancelar',
                });

                if (fechaHora) {
                    try {
                        const response = await fetch(`/api/asistencias/${id}`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ fecha: fechaHora, actividad, presente: true }),
                        });
                        if (response.ok) {
                            Swal.fire({ ...swalNotify, icon: 'success', title: 'Actividad registrada' });
                            fetchAlumno();
                        } else {
                            Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo registrar la actividad' });
                        }
                    } catch {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al registrar la actividad' });
                    }
                }
            }
        } else if (action === 'pago') {
            if (!tarifas.length) {
                Swal.fire({ ...swalNotify, icon: 'error', title: 'No se encontraron tarifas disponibles.' });
                return;
            }

            const opcionesTarifas = tarifas.reduce((options, tarifa) => {
                options[tarifa.dias] = `${tarifa.dias} día${tarifa.dias > 1 ? 's' : ''} por semana — $${tarifa.valor}`;
                return options;
            }, {} as Record<number, string>);

            const { value: diasMusculacion } = await Swal.fire({
                ...swalBase,
                title: 'Días de musculación por semana',
                input: 'select',
                inputOptions: opcionesTarifas,
                inputPlaceholder: 'Selecciona una opción',
                showCancelButton: true,
                confirmButtonText: 'Aceptar',
                cancelButtonText: 'Cancelar',
            });

            if (diasMusculacion) {
                const tarifaSeleccionada = tarifas.find((tarifa) => tarifa.dias === Number(diasMusculacion));

                if (!tarifaSeleccionada) {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'No se encontró la tarifa para los días seleccionados.' });
                    return;
                }

                const { value: metodoPago } = await Swal.fire({
                    ...swalBase,
                    title: 'Método de pago',
                    input: 'select',
                    inputOptions: { efectivo: 'Efectivo', transferencia: 'Transferencia', mixto: 'Mixto (efectivo + transferencia)' },
                    inputPlaceholder: 'Selecciona un método',
                    showCancelButton: true,
                    confirmButtonText: 'Aceptar',
                    cancelButtonText: 'Cancelar',
                });

                if (!metodoPago) return;
                const metodoLabel = metodoPago === 'efectivo' ? 'Efectivo' : metodoPago === 'transferencia' ? 'Transferencia' : 'Mixto';

                // Determinar qué recargo aplica según la fecha seleccionada
                const [_yr, _mo, _dy] = selectInfo.startStr.split('-');
                const fechaSel = new Date(Number(_yr), Number(_mo) - 1, Number(_dy));
                const hoy = new Date();
                const esMesPasado = fechaSel.getFullYear() < hoy.getFullYear() || (fechaSel.getFullYear() === hoy.getFullYear() && fechaSel.getMonth() < hoy.getMonth());
                const esDespuesDel10 = !esMesPasado && hoy.getDate() > 10;
                const recargoAplicable = esMesPasado ? recargoMes : esDespuesDel10 ? recargoDiez : 0;
                const labelRecargo = esMesPasado ? `Recargo mes vencido ($${recargoMes.toFixed(2)})` : `Recargo por día 10 ($${recargoDiez.toFixed(2)})`;

                const confirmacion = await Swal.fire({
                    ...swalBase,
                    title: 'Confirmar cobro',
                    html: `
                        <div class="swal-form-body">
                            <p style="text-align:center;color:#475569;font-size:0.875rem;margin:0 0 0.75rem;">
                                Días de musculación: <strong>${diasMusculacion}</strong><br>
                                Método: <strong>${metodoLabel}</strong><br>
                                Precio: <strong>$${tarifaSeleccionada.valor}</strong>
                            </p>
                            ${recargoAplicable > 0 ? `
                            <label class="swal-form-label" style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;text-transform:none;font-size:0.85rem;color:#334155;">
                                <input type="checkbox" id="incluir-recargo" checked style="width:16px;height:16px;accent-color:#059669;">
                                ${labelRecargo}
                            </label>` : ''}
                        </div>
                    `,
                    preConfirm: () => {
                        const incluirRecargo = (document.getElementById('incluir-recargo') as HTMLInputElement)?.checked ?? false;
                        return { incluirRecargo };
                    },
                    showCancelButton: true,
                    confirmButtonText: 'Cobrar',
                    cancelButtonText: 'Cancelar',
                });

                if (confirmacion.isConfirmed) {
                    try {
                        const incluirRecargo = confirmacion.value?.incluirRecargo ?? false;

                        const [year, month, day] = selectInfo.startStr.split('-');
                        const _now = new Date();
                        const fechaPago = new Date(Number(year), Number(month) - 1, Number(day), _now.getHours(), _now.getMinutes(), _now.getSeconds());
                        const mesActual = fechaPago.toLocaleDateString('es-ES', { month: 'long' }).toLowerCase();
                        const montoRecargo = incluirRecargo ? recargoAplicable : 0;
                        const totalCalendario = tarifaSeleccionada.valor + montoRecargo;

                        let splitCal: { efectivo: number; transferencia: number } | null = null;
                        if (metodoPago === 'mixto') {
                            splitCal = await pedirSplitMixto(totalCalendario);
                            if (!splitCal) return;
                        }

                        const nuevoPago = {
                            mes: mesActual,
                            fechaPago,
                            diasMusculacion: Number(diasMusculacion),
                            tarifa: tarifaSeleccionada.valor,
                            metodoPago,
                            recargo: montoRecargo,
                            ...(splitCal ? { montoEfectivo: splitCal.efectivo, montoTransferencia: splitCal.transferencia } : {}),
                        };

                        const response = await fetch('/api/alumnos/pagos', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ alumnoId: id, nuevoPago }),
                        });

                        if (!response.ok) throw new Error('Error al registrar el pago');

                        Swal.fire({ ...swalNotify, icon: 'success', title: 'Pago registrado correctamente' });
                        fetchAlumno();
                    } catch {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al registrar el pago', text: 'Hubo un problema al registrar el pago.' });
                    }
                }
            }
        }
    }

    // Editar o eliminar una actividad o un pago existente
    const handleEventClick = async (clickInfo: EventClickArg) => {
        const eventoId = clickInfo.event.extendedProps._id;
        const tipoEvento = clickInfo.event.extendedProps.tipo;

        if (tipoEvento === 'actividad') {
            const { value: action } = await Swal.fire({
                ...swalBase,
                title: 'Actividad',
                input: 'select',
                inputOptions: { editar: 'Editar Actividad', eliminar: 'Eliminar Actividad' },
                inputPlaceholder: 'Selecciona una acción',
                showCancelButton: true,
                confirmButtonText: 'Aceptar',
                cancelButtonText: 'Cancelar',
            });

            if (action === 'editar') {
                const fechaActual = clickInfo.event.start ? new Date(clickInfo.event.start) : null;
                const horaActual = fechaActual
                    ? fechaActual.toLocaleTimeString('es-ES', { hour12: false, hour: '2-digit', minute: '2-digit' })
                    : '12:00';

                // Nuevo modal para editar actividad, fecha y hora
                const { value: formData } = await Swal.fire({
                    ...swalBase,
                    title: 'Editar Actividad',
                    html: `
                        <div class="swal-form-body">
                            <label class="swal-form-label">Actividad</label>
                            <select id="nueva-actividad" class="swal2-select">
                                <option value="Musculación" ${clickInfo.event.title === 'Musculación' ? 'selected' : ''}>Musculación</option>
                                <option value="Intermitente" ${clickInfo.event.title === 'Intermitente' ? 'selected' : ''}>Intermitente</option>
                                <option value="Otro" ${clickInfo.event.title === 'Otro' ? 'selected' : ''}>Otro</option>
                            </select>
                            <label class="swal-form-label">Fecha</label>
                            <input type="date" id="nueva-fecha-actividad" class="swal2-input" value="${fechaActual?.toISOString().split('T')[0]}">
                            <label class="swal-form-label">Hora</label>
                            <input type="time" id="nueva-hora-actividad" class="swal2-input" value="${horaActual}">
                        </div>
                    `,
                    preConfirm: () => {
                        const nuevaActividad = (document.getElementById('nueva-actividad') as HTMLSelectElement).value;
                        const nuevaFecha = (document.getElementById('nueva-fecha-actividad') as HTMLInputElement).value;
                        const nuevaHora = (document.getElementById('nueva-hora-actividad') as HTMLInputElement).value;
                        const actividadDuplicada = alumno?.asistencia.some(
                            (asistencia: Asistencia) =>
                                asistencia.fecha.startsWith(nuevaFecha) &&
                                asistencia.actividad === nuevaActividad &&
                                asistencia._id !== clickInfo.event.extendedProps._id
                        );
                        if (actividadDuplicada) {
                            Swal.showValidationMessage(`Ya existe una actividad "${nuevaActividad}" registrada para esa fecha.`);
                        }
                        return { nuevaActividad, nuevaFechaHora: `${nuevaFecha}T${nuevaHora}` };
                    },
                    showCancelButton: true,
                    confirmButtonText: 'Guardar',
                    cancelButtonText: 'Cancelar',
                });

                if (formData) {
                    try {
                        const response = await fetch(`/api/asistencias/${eventoId}`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ fecha: formData.nuevaFechaHora, actividad: formData.nuevaActividad }),
                        });
                        if (response.ok) {
                            Swal.fire({ ...swalNotify, icon: 'success', title: 'Actividad actualizada' });
                            fetchAlumno();
                        } else {
                            Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar la actividad' });
                        }
                    } catch {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al actualizar la actividad' });
                    }
                }
            }
            else if (action === 'eliminar') {
                try {
                    const response = await fetch(`/api/asistencias/${eventoId}`, {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                    });
                    if (response.ok) {
                        Swal.fire({ ...swalNotify, icon: 'success', title: 'Actividad eliminada' });
                        fetchAlumno();
                    } else {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar la actividad' });
                    }
                } catch {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'Hubo un problema al eliminar la actividad' });
                }
            }
        } else if (tipoEvento === 'pago') {
            const { value: action } = await Swal.fire({
                ...swalBase,
                title: 'Pago',
                input: 'select',
                inputOptions: { editar: 'Editar Pago', eliminar: 'Eliminar Pago' },
                inputPlaceholder: 'Selecciona una acción',
                showCancelButton: true,
                confirmButtonText: 'Aceptar',
                cancelButtonText: 'Cancelar',
            });

            if (action === 'eliminar') {
                try {
                    const response = await fetch(`/api/alumnos/${id}/pagos/${eventoId}`, {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                    });
                    if (response.ok) {
                        Swal.fire({ ...swalNotify, icon: 'success', title: 'Pago eliminado' });
                        fetchAlumno();
                    } else {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar el pago' });
                    }
                } catch {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'Hubo un problema al eliminar el pago' });
                }
            } else if (action === 'editar') {
                const { value: formPago } = await Swal.fire({
                    ...swalBase,
                    title: 'Editar Pago',
                    html: `
                        <div class="swal-form-body">
                            <label class="swal-form-label">Días de musculación</label>
                            <select id="edit-dias" class="swal2-select">
                                ${[1,2,3,4,5].map(d => `<option value="${d}">${d} día${d > 1 ? 's' : ''} por semana</option>`).join('')}
                            </select>
                            <label class="swal-form-label">Fecha de pago</label>
                            <input type="date" id="nueva-fecha-pago" class="swal2-input" value="${clickInfo.event.startStr.split('T')[0]}">
                        </div>
                    `,
                    focusConfirm: false,
                    preConfirm: () => {
                        const dias = (document.getElementById('edit-dias') as HTMLSelectElement).value;
                        const nuevaFecha = (document.getElementById('nueva-fecha-pago') as HTMLInputElement).value;
                        if (!nuevaFecha) Swal.showValidationMessage('La fecha no puede estar vacía');
                        return { dias, nuevaFecha };
                    },
                    showCancelButton: true,
                    confirmButtonText: 'Guardar',
                    cancelButtonText: 'Cancelar',
                });

                if (formPago) {
                    try {
                        const responseTarifa = await fetch(`/api/alumnos/${id}/tarifas?dias=${formPago.dias}`);
                        const { tarifa } = await responseTarifa.json();
                        const response = await fetch(`/api/alumnos/${id}/pagos/${eventoId}`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ nuevaFechaPago: formPago.nuevaFecha, diasMusculacion: Number(formPago.dias), tarifa }),
                        });
                        if (response.ok) {
                            Swal.fire({ ...swalNotify, icon: 'success', title: 'Pago actualizado correctamente' });
                            fetchAlumno();
                        } else {
                            Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar el pago' });
                        }
                    } catch {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al actualizar el pago' });
                    }
                }
            }
        } else if (tipoEvento === 'plan') {
            const confirmPlan = await Swal.fire({
                ...swalDanger,
                title: '¿Eliminar plan activo?',
                text: 'Esta acción no se puede deshacer.',
                icon: 'warning',
                showCancelButton: true,
                confirmButtonText: 'Eliminar',
                cancelButtonText: 'Cancelar',
            });

            if (confirmPlan.isConfirmed) {
                const savedScroll = window.scrollY;
                try {
                    const response = await fetch(`/api/alumnos/${id}/plan`, {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                    });
                    if (response.ok) {
                        void Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan activo eliminado' });
                        await fetchAlumno();
                        requestAnimationFrame(() => window.scrollTo(0, savedScroll));
                    } else {
                        Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar el plan' });
                    }
                } catch {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'Ocurrió un problema al eliminar el plan' });
                }
            }
        } else if (tipoEvento === 'planHistorial') {
            const plan = clickInfo.event.extendedProps.plan;
            const planId = clickInfo.event.extendedProps.planId;
            const pct = plan.duracion > 0 ? Math.round((plan.asistenciasContadas / plan.duracion) * 100) : 0;
            const { isConfirmed } = await Swal.fire({
                ...swalDanger,
                title: 'Plan completado',
                html: `
                    <div class="swal-form-body" style="text-align:left">
                        <p style="margin:0 0 0.5rem;color:#475569;font-size:0.85rem;">
                            <strong>Inicio:</strong> ${new Date(plan.fechaInicio).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}<br>
                            <strong>Fin:</strong> ${new Date(plan.fechaFin).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}<br>
                            <strong>Días planificados:</strong> ${plan.duracion}<br>
                            <strong>Asistencias:</strong> ${plan.asistenciasContadas} (${pct}%)<br>
                            ${plan.horarioMasFrecuente ? `<strong>Horario frecuente:</strong> ${plan.horarioMasFrecuente}` : ''}
                        </p>
                        <p style="color:#ef4444;font-size:0.8rem;margin-top:0.5rem;">¿Eliminar este plan del historial?</p>
                    </div>
                `,
                showCancelButton: true,
                confirmButtonText: 'Eliminar',
                cancelButtonText: 'Cerrar',
            });
            if (!isConfirmed) return;
            const savedScroll = window.scrollY;
            try {
                const res = await fetch(`/api/alumnos/${id}/plan/${planId}`, { method: 'DELETE' });
                if (res.ok) {
                    void Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan eliminado del historial' });
                    await fetchAlumno();
                    requestAnimationFrame(() => window.scrollTo(0, savedScroll));
                } else {
                    Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo eliminar' });
                }
            } catch {
                Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al eliminar' });
            }
        }
    };

    // Obtener los años disponibles en los datos
    const availableYears = Array.from(
        new Set(alumno.pagos.map((pago) => new Date(pago.fechaPago).getFullYear()))
    ).sort(); // Asegurar que estén en orden ascendente

    // Filtrar y procesar los datos según el año seleccionado
    const pagosPorMes = [
        'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
    ].map((mes) => {
        const pagoMes = alumno.pagos.find(
            (pago) =>
                pago.mes === mes &&
                new Date(pago.fechaPago).getFullYear() === yearPagos
        );
        return pagoMes ? pagoMes.tarifa : 0;
    });

    // Datos filtrados para los panels
    const asistenciasFiltradas = (alumno.asistencia || [])
        .filter((a: Asistencia) => {
            const fecha = new Date(a.fecha);
            const dentroRango = (!fechaDesdeAsist || fecha >= new Date(fechaDesdeAsist)) && (!fechaHastaAsist || fecha <= new Date(fechaHastaAsist));
            return dentroRango && (filtroActividad === 'Todas' || a.actividad === filtroActividad) && a.presente;
        })
        .sort((a: Asistencia, b: Asistencia) =>
            ordenAsist === 'recientes'
                ? new Date(b.fecha).getTime() - new Date(a.fecha).getTime()
                : new Date(a.fecha).getTime() - new Date(b.fecha).getTime()
        );

    const historialPlanesFiltrado = (alumno.planEntrenamientoHistorial || [])
        .filter((plan: any) => {
            const fi = new Date(plan.fechaInicio);
            return (!fechaDesdePlanes || fi >= new Date(fechaDesdePlanes)) && (!fechaHastaPlanes || fi <= new Date(fechaHastaPlanes));
        })
        .sort((a: any, b: any) =>
            ordenPlanes === 'recientes'
                ? new Date(b.fechaInicio).getTime() - new Date(a.fechaInicio).getTime()
                : new Date(a.fechaInicio).getTime() - new Date(b.fechaInicio).getTime()
        );

    const aniosDisponibles = Array.from(new Set((alumno.pagos || []).map((p: Pago) => new Date(p.fechaPago).getFullYear()))).sort((a, b) => (b as number) - (a as number));
    const pagosPanelFiltrados = (alumno.pagos || [])
        .filter((p: Pago) => {
            const fecha = new Date(p.fechaPago);
            return (!fechaDesdePagos || fecha >= new Date(fechaDesdePagos))
                && (!fechaHastaPagos || fecha <= new Date(fechaHastaPagos))
                && (filtroAnio === 'Todos' || fecha.getFullYear() === Number(filtroAnio))
                && (filtroMetodo === 'Todos' || p.metodoPago?.toLowerCase() === filtroMetodo.toLowerCase());
        })
        .sort((a: Pago, b: Pago) =>
            ordenPagos === 'recientes'
                ? new Date(b.fechaPago).getTime() - new Date(a.fechaPago).getTime()
                : new Date(a.fechaPago).getTime() - new Date(b.fechaPago).getTime()
        );

    const inputCls = "w-full border border-slate-200 rounded-lg px-3 py-1.5 bg-slate-50 text-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300";
    const darkInputCls = "w-full border border-white/[0.12] rounded-lg px-3 py-1.5 bg-white/[0.07] text-white text-sm focus:outline-none focus:ring-2 focus:ring-white/20";

    // Planes tab — computed before return to avoid IIFE inside JSX
    const planActivoEmb = alumno?.planEntrenamiento?.fechaInicio && !alumno?.planEntrenamiento?.terminado ? alumno.planEntrenamiento : null;
    const planActivoEj = !planActivoEmb && planAlumnoActivo?.fechaInicio ? planAlumnoActivo : null;
    const hayPlanActivo = !!(planActivoEmb || planActivoEj);
    const totalPlanesCount = historialPlanesFiltrado.length + (hayPlanActivo ? 1 : 0);
    const planActivoFiRaw = planActivoEmb ? planActivoEmb.fechaInicio : planActivoEj?.fechaInicio;
    const planActivoFiInput = planActivoFiRaw ? convertirAFechaLocal(planActivoFiRaw) : '';
    const planActivoFiLabel = planActivoFiRaw ? parseLocalDate(planActivoFiInput).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
    const planActivoTotal = planActivoEmb
        ? (planActivoEmb.duracion ?? 0)
        : (planActivoEj?.dias?.length || 0) * (planActivoEj?.totalSemanas || 1);
    const planActivoHechas = Math.max(0, planActivoTotal - (diasRestantes ?? 0));
    const planActivoPct = planActivoTotal > 0 ? Math.min(100, Math.round((planActivoHechas / planActivoTotal) * 100)) : 0;

    const handleEditarPlanActivo = async () => {
        const { value: vals } = await Swal.fire({
            ...swalBase,
            title: 'Editar plan activo',
            html: `
                <div class="swal-form-body">
                    <label class="swal-form-label">Fecha de inicio</label>
                    <input type="date" id="ep-fecha" class="swal2-input" value="${planActivoFiInput}">
                    <label class="swal-form-label">Total de clases</label>
                    <input type="number" id="ep-dur" class="swal2-input" value="${planActivoTotal}" min="1">
                </div>
            `,
            focusConfirm: false,
            showCancelButton: true,
            confirmButtonText: 'Guardar',
            cancelButtonText: 'Cancelar',
            preConfirm: () => {
                const fecha = (document.getElementById('ep-fecha') as HTMLInputElement).value;
                const dur = parseInt((document.getElementById('ep-dur') as HTMLInputElement).value);
                if (!fecha) { Swal.showValidationMessage('Ingresá una fecha'); return; }
                if (!dur || dur < 1) { Swal.showValidationMessage('Ingresá un número válido'); return; }
                return { fechaInicio: fecha, duracion: dur };
            },
        });
        if (!vals) return;
        const savedScroll = window.scrollY;
        try {
            const res = await fetch(`/api/alumnos/${id}/plan`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fechaInicio: vals.fechaInicio, duracion: vals.duracion }),
            });
            if (res.ok) { void Swal.fire({ ...swalNotify, icon: 'success', title: 'Plan actualizado' }); await fetchAlumno(); requestAnimationFrame(() => window.scrollTo(0, savedScroll)); }
            else Swal.fire({ ...swalNotify, icon: 'error', title: 'No se pudo actualizar' });
        } catch { Swal.fire({ ...swalNotify, icon: 'error', title: 'Error al actualizar' }); }
    };

    return (
        <>
        <div className="max-w-7xl mx-auto pt-4 pb-12 px-4 lg:px-8 space-y-4">
            {/* Header + Info */}
            <div className="rounded-2xl overflow-hidden"
                style={{ background: `linear-gradient(165deg, ${acento}14, rgba(17,17,17,0.9))`, border: `1px solid ${acento}45`, boxShadow: `0 0 0 1px ${acento}0A inset, 0 10px 26px -9px ${acento}35` }}>

                {/* Barra siempre visible */}
                <div className="px-4 sm:px-5 py-4 flex items-start gap-3">
                    <Link href="/alumnos" className="flex-shrink-0 mt-0.5 w-9 h-9 flex items-center justify-center rounded-xl hover:bg-white/[0.1] text-white/40 hover:text-white transition">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                        </svg>
                    </Link>
                    <div className="flex-1 min-w-0">
                        <h1 className="text-lg font-bold text-white leading-snug">{alumno.nombre} {alumno.apellido}</h1>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${alumno.exentoCuota ? 'bg-white/[0.08] text-white/60' : verificarPagoMesActual(alumno.pagos, alumno.exentoCuota) ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                                {alumno.exentoCuota ? 'Sin cuota' : verificarPagoMesActual(alumno.pagos, alumno.exentoCuota) ? '✓ Al día' : '✗ Debe'}
                            </span>
                            {diasRestantes != null && diasRestantes > 0 ? (
                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${diasRestantes > 10 ? 'bg-white/[0.08] text-white/70' : diasRestantes > 5 ? 'bg-amber-500/20 text-amber-400' : 'bg-red-500/20 text-red-400'}`}>
                                    {planAlumnoActivo?.nombre ? `${planAlumnoActivo.nombre} · ` : ''}quedan {diasRestantes}{((alumno.planEntrenamiento?.duracion ?? null) || ((planAlumnoActivo?.dias?.length || 0) * (planAlumnoActivo?.totalSemanas || 1)) || null) ? ` de ${alumno.planEntrenamiento?.duracion ?? ((planAlumnoActivo?.dias?.length || 0) * (planAlumnoActivo?.totalSemanas || 1))}` : ''} entrenos
                                </span>
                            ) : diasRestantes === 0 ? (
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400">
                                    {planAlumnoActivo?.nombre ? `${planAlumnoActivo.nombre} · ` : ''}Plan completado
                                </span>
                            ) : (
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/[0.07] text-white/30">Sin plan</span>
                            )}
                        </div>
                    </div>
                    <Link
                        href={`/alumnos/${alumno._id}/plan`}
                        style={{ backgroundColor: acento }}
                        className="shrink-0 mt-0.5 px-2.5 py-1.5 text-white text-xs font-semibold rounded-xl hover:opacity-80 transition-opacity shadow-sm"
                    >
                        Plan
                    </Link>
                    <button
                        onClick={() => setInfoExpanded(v => !v)}
                        className="shrink-0 mt-0.5 w-8 h-8 flex items-center justify-center rounded-xl hover:bg-white/[0.1] text-white/40 hover:text-white/60 transition"
                        title={infoExpanded ? 'Ocultar información' : 'Ver información'}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className={`transition-transform duration-200 ${infoExpanded ? 'rotate-180' : ''}`}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                        </svg>
                    </button>
                </div>

                {/* Expandable: datos + acciones */}
                {infoExpanded && (
                    <>
                    <div className="border-t border-white/[0.08]" />

                    {/* Grid de datos */}
                    <div className="px-4 sm:px-5 pt-4 pb-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                        <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">DNI</p>
                            <p className="text-sm font-bold text-white/80 tabular-nums">{alumno.dni}</p>
                        </div>
                        {alumno.fechaNacimiento && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Nacimiento</p>
                                <p className="text-sm font-bold text-white/80">
                                    {new Date(alumno.fechaNacimiento).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}
                                </p>
                            </div>
                        )}
                        {alumno.telefono && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Teléfono</p>
                                <p className="text-sm font-bold text-white/80 tabular-nums">{alumno.telefono}</p>
                            </div>
                        )}
                        {alumno.email && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Email</p>
                                <p className="text-sm font-bold text-white/80 truncate">{alumno.email}</p>
                            </div>
                        )}
                        {alumno.area && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Área</p>
                                <p className="text-sm font-bold text-white/80">{AREA_LABEL[alumno.area] ?? alumno.area}</p>
                            </div>
                        )}
                        {alumno.nivelExperiencia && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Experiencia</p>
                                <p className="text-sm font-bold text-white/80">{NIVEL_LABEL[alumno.nivelExperiencia] ?? alumno.nivelExperiencia}</p>
                            </div>
                        )}
                        {alumno.horarioEntrenamiento && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Horario</p>
                                <p className="text-sm font-bold text-white/80">{capitalizar(alumno.horarioEntrenamiento)}</p>
                            </div>
                        )}
                        {alumno.diasEntrenaSemana && (
                            <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-0.5">Días/sem</p>
                                <p className="text-sm font-bold text-white/80">{alumno.diasEntrenaSemana} días</p>
                            </div>
                        )}
                    </div>

                    {/* Secciones de texto largo */}
                    {(alumno.patologias || alumno.objetivos || alumno.historialDeportivo || alumno.historialDeVida) && (
                        <div className="px-4 sm:px-5 pb-3 flex flex-col gap-2">
                            {alumno.patologias && (
                                <div className="bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-3">
                                    <p className="text-[10px] font-bold text-red-400 uppercase tracking-widest mb-1">Condición física / Patologías</p>
                                    <p className="text-sm text-white/70 whitespace-pre-line">{alumno.patologias}</p>
                                </div>
                            )}
                            {alumno.objetivos && (
                                <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                    <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-1">Objetivos</p>
                                    <p className="text-sm text-white/70 whitespace-pre-line">{alumno.objetivos}</p>
                                </div>
                            )}
                            {alumno.historialDeportivo && (
                                <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                    <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-1">Historial deportivo</p>
                                    <p className="text-sm text-white/70 whitespace-pre-line">{alumno.historialDeportivo}</p>
                                </div>
                            )}
                            {alumno.historialDeVida && (
                                <div className="bg-white/[0.05] rounded-xl px-3.5 py-3">
                                    <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-1">Historial de vida</p>
                                    <p className="text-sm text-white/70 whitespace-pre-line">{alumno.historialDeVida}</p>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="border-t border-white/[0.08] mx-4 sm:mx-5" />

                    {/* Acciones */}
                    <div className="px-4 sm:px-5 py-4 flex flex-wrap items-center gap-2">
                        <button onClick={marcarPagoMes} className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-semibold rounded-xl transition-all active:scale-95 shadow-sm">
                            <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18.75a60.07 60.07 0 0 1 15.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 0 1 3 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 0 0-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 0 1-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 0 0 3 15h-.75" /></svg>
                            Marcar Pago
                        </button>
                        {hayPlanActivo ? (
                            <button disabled className="flex items-center gap-2 px-4 py-2.5 bg-white/[0.08] text-white/30 text-sm font-semibold rounded-xl cursor-not-allowed opacity-60">
                                <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z" /></svg>
                                Plan iniciado
                            </button>
                        ) : (
                            <button onClick={iniciarPlan} className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold rounded-xl transition-all active:scale-95 shadow-sm">
                                <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z" /></svg>
                                Iniciar Plan
                            </button>
                        )}
                        <button onClick={handleEditarAlumno} className="flex items-center gap-2 px-4 py-2.5 bg-white/[0.08] hover:bg-white/[0.14] text-white/70 text-sm font-semibold rounded-xl transition-all active:scale-95">
                            <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" /></svg>
                            Editar
                        </button>
                        {['dueño', 'admin'].includes(session?.user?.role ?? '') && (
                            <button onClick={handleResetPassword} className="flex items-center gap-2 px-4 py-2.5 bg-white/[0.08] hover:bg-white/[0.14] text-white/50 text-sm font-semibold rounded-xl transition-all active:scale-95">
                                <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 0 1 21.75 8.25Z" /></svg>
                                Resetear contraseña
                            </button>
                        )}
                        {['dueño', 'admin'].includes(session?.user?.role ?? '') && (
                            <button onClick={handleVaciarHistorial} className="flex items-center gap-2 px-4 py-2.5 bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 text-sm font-semibold rounded-xl transition-all active:scale-95 border border-orange-500/20">
                                <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9.75 9.75l4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
                                Vaciar historial
                            </button>
                        )}
                        <button onClick={eliminarAlumno} className="flex items-center gap-2 px-4 py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-sm font-semibold rounded-xl transition-all active:scale-95 ml-auto border border-red-500/20">
                            <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                            Eliminar alumno
                        </button>
                    </div>

                    {/* Archivos médicos */}
                    {alumno.archivosMedicos && alumno.archivosMedicos.length > 0 && (
                        <>
                        <div className="border-t border-white/[0.08] mx-4 sm:mx-5" />
                        <div className="px-4 sm:px-5 py-4">
                            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-2">Archivos médicos</p>
                            <div className="flex flex-col gap-2">
                                {alumno.archivosMedicos.map((a, i) => (
                                    <a key={i} href={a.url} target="_blank" rel="noopener noreferrer"
                                        className="flex items-center gap-3 bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] rounded-xl px-3 py-2.5 transition-all">
                                        <span className="text-xl">
                                            {a.tipo === 'application/pdf' ? '📄' : '🖼️'}
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-semibold text-white/80 truncate">{a.nombre}</p>
                                            <p className="text-[11px] text-white/40">
                                                {new Date(a.fechaSubida).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' })}
                                            </p>
                                        </div>
                                        <svg className="w-4 h-4 text-white/30 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                                        </svg>
                                    </a>
                                ))}
                            </div>
                        </div>
                        </>
                    )}
                    </>
                )}
            </div>

            <div className="rounded-2xl overflow-hidden"
                style={{ background: `linear-gradient(165deg, ${acento}14, rgba(17,17,17,0.9))`, border: `1px solid ${acento}45`, boxShadow: `0 0 0 1px ${acento}0A inset, 0 10px 26px -9px ${acento}35` }}>
                {/* Calendario */}
                <div className="px-4 sm:px-5 py-4 border-b border-white/[0.08] overflow-x-hidden">

                    {/* ── Calendario ────────────────────────────────────── */}
                    <div className="flex flex-col gap-3">

                        <div className="order-2 rounded-xl p-3 sm:pt-5 sm:px-0 sm:pb-5" style={{ background: 'rgba(255,255,255,0.04)', border: `1px solid ${acento}30` }}>
                                {/* Nav */}
                                <div className="flex items-center justify-between mb-3 sm:mb-4">
                                    <button
                                        onClick={() => { if (mobCalMonth === 0) { setMobCalMonth(11); setMobCalYear(y => y - 1); } else setMobCalMonth(m => m - 1); }}
                                        className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg hover:bg-white/[0.1] text-white/60 transition text-xl"
                                    >‹</button>
                                    <span className="text-white font-semibold sm:text-lg capitalize">{new Date(mobCalYear, mobCalMonth, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })}</span>
                                    <button
                                        onClick={() => { if (mobCalMonth === 11) { setMobCalMonth(0); setMobCalYear(y => y + 1); } else setMobCalMonth(m => m + 1); }}
                                        disabled={mobCalYear >= nowCalendar.getFullYear() && mobCalMonth >= nowCalendar.getMonth()}
                                        className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg hover:bg-white/[0.1] text-white/60 transition disabled:opacity-30 text-xl"
                                    >›</button>
                                </div>
                                {/* Day headers */}
                                <div className="grid grid-cols-7 sm:border-t sm:border-l" style={{ borderColor: `${acento}25` }}>
                                    {DIAS_CAL.map(d => (
                                        <div key={d} className="flex items-center justify-center py-1.5 sm:py-2 sm:border-r sm:border-b" style={{ borderColor: `${acento}25` }}>
                                            <span className="w-6 h-6 flex items-center justify-center rounded-full bg-white/[0.06] text-white text-xs font-bold sm:bg-transparent sm:w-auto sm:h-auto sm:font-semibold">{d.toLowerCase()}</span>
                                        </div>
                                    ))}
                                </div>
                                {/* Grid */}
                                <div className="grid grid-cols-7 gap-y-0.5 sm:gap-0 sm:border-l" style={{ borderColor: `${acento}25` }}>
                                    {calDaysGrid(mobCalYear, mobCalMonth).map((calDay, i) => {
                                        const key = `${calDay.year}-${String(calDay.month + 1).padStart(2, '0')}-${String(calDay.day).padStart(2, '0')}`;
                                        const asists = asistenciasMapMob[key] || [];
                                        const pags = pagosMapMob[key] || [];
                                        const isToday = key === mobTodayKey;
                                        const isSelected = key === dayModal;
                                        const hasData = asists.length > 0 || pags.length > 0;
                                        const isOverflow = !calDay.isCurrentMonth;
                                        const dotColors: Record<string, string> = { Musculación: 'bg-blue-600', Intermitente: 'bg-orange-500', Otro: 'bg-yellow-400' };
                                        return (
                                            <button
                                                key={`${key}-${i}`}
                                                onClick={() => openDayModal(key)}
                                                style={{ borderColor: `${acento}25` }}
                                                className={`relative flex flex-col items-center py-1 sm:py-0 sm:items-start sm:min-h-[90px] rounded-lg sm:rounded-none sm:border-r sm:border-b transition-colors overflow-hidden ${
                                                    isSelected
                                                        ? 'bg-white/[0.22]'
                                                        : planDaysMap[key] === 'active'
                                                        ? 'bg-emerald-500/[0.18] hover:bg-emerald-500/[0.28]'
                                                        : planDaysMap[key] === 'completed'
                                                        ? 'bg-red-500/[0.14] hover:bg-red-500/[0.22]'
                                                        : isOverflow
                                                        ? 'hover:bg-white/[0.06]'
                                                        : 'hover:bg-white/[0.1]'
                                                }`}
                                            >
                                                {/* Franja de plan (escritorio) */}
                                                {planDaysMap[key] && (
                                                    <span className={`hidden sm:block absolute top-0 left-0 right-0 h-[3px] ${planDaysMap[key] === 'active' ? 'bg-emerald-400' : 'bg-red-300'}`} />
                                                )}
                                                {/* Número del día */}
                                                <div className="sm:w-full sm:flex sm:justify-end sm:pt-2 sm:pr-2">
                                                    <span className={`text-xs sm:text-[13px] leading-none mb-1 sm:mb-0 ${
                                                        isToday
                                                            ? 'bg-white text-[#111] w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center font-bold'
                                                            : planBoundaryMap[key] === 'start'
                                                            ? 'bg-emerald-500 text-white w-5 h-5 rounded-full flex items-center justify-center font-bold sm:bg-transparent sm:text-white/80 sm:w-auto sm:h-auto sm:rounded-none sm:font-medium'
                                                            : planBoundaryMap[key] === 'end'
                                                            ? 'bg-red-400 text-white w-5 h-5 rounded-full flex items-center justify-center font-bold sm:bg-transparent sm:text-white/80 sm:w-auto sm:h-auto sm:rounded-none sm:font-medium'
                                                            : isOverflow
                                                            ? 'text-white/30'
                                                            : (hasData || planDaysMap[key])
                                                            ? 'text-white font-medium'
                                                            : 'text-white/55'
                                                    }`}>{calDay.day}</span>
                                                </div>
                                                {/* Mobile: dots */}
                                                <div className="sm:hidden flex gap-0.5 flex-wrap justify-center max-w-[28px]">
                                                    {asists.map((a, idx) => (
                                                        <span key={idx} className={`w-1.5 h-1.5 rounded-full ${ACTIVIDAD_DOT[a.actividad] || 'bg-slate-400'}`} />
                                                    ))}
                                                    {pags.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                                                </div>
                                                {/* Desktop: filas estilo FullCalendar */}
                                                <div className="hidden sm:flex flex-col gap-px w-full px-0.5 pb-1 mt-0.5">
                                                    {planBoundaryMap[key] === 'start' && planByDateMap[key] && (
                                                        <div
                                                            onClick={(e) => { e.stopPropagation(); handlePlanBadgeClick(key, planByDateMap[key]); }}
                                                            className="flex items-center gap-1 px-1 py-0.5 bg-emerald-500 hover:bg-emerald-600 rounded-[3px] mx-0.5 cursor-pointer"
                                                        >
                                                            <span className="w-1.5 h-1.5 rounded-full bg-white flex-shrink-0" />
                                                            <span className="text-white text-[10px] font-semibold truncate">Plan iniciado</span>
                                                        </div>
                                                    )}
                                                    {planBoundaryMap[key] === 'end' && planByDateMap[key] && (
                                                        <div
                                                            onClick={(e) => { e.stopPropagation(); handlePlanBadgeClick(key, planByDateMap[key]); }}
                                                            className="flex items-center gap-1 px-1 py-0.5 bg-red-400 hover:bg-red-500 rounded-[3px] mx-0.5 cursor-pointer"
                                                        >
                                                            <span className="w-1.5 h-1.5 rounded-full bg-white flex-shrink-0" />
                                                            <span className="text-white text-[10px] font-semibold truncate">Fin de plan</span>
                                                        </div>
                                                    )}
                                                    {asists.map((a, idx) => {
                                                        const time = new Date(a.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
                                                        return (
                                                            <div
                                                                key={idx}
                                                                onClick={async (e) => {
                                                                    e.stopPropagation();
                                                                    const result = await Swal.fire({ ...swalBase, buttonsStyling: true, customClass: { confirmButton: 'sg-btn', denyButton: 'sg-btn', cancelButton: 'sg-btn' }, title: a.actividad, showConfirmButton: true, confirmButtonText: 'Editar', confirmButtonColor: '#eab308', showDenyButton: true, denyButtonText: 'Eliminar', denyButtonColor: '#ef4444', showCancelButton: true, cancelButtonText: 'Cancelar', cancelButtonColor: '#6b7280' });
                                                                    if (result.isConfirmed) handleEditAsistenciaMob(a);
                                                                    else if (result.isDenied) handleEliminarAsistencia(a._id);
                                                                }}
                                                                className="flex items-center gap-1 px-1.5 py-0.5 bg-white/[0.18] hover:bg-white/[0.28] rounded-[3px] mx-0.5 cursor-pointer"
                                                            >
                                                                <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotColors[a.actividad] || 'bg-slate-400'}`} />
                                                                <span className="text-white text-[10px] truncate flex-1 text-left">{a.actividad}</span>
                                                                <span className="text-red-400 text-[10px] flex-shrink-0 font-medium">{time}</span>
                                                            </div>
                                                        );
                                                    })}
                                                    {pags.map((p, idx) => (
                                                        <div
                                                            key={idx}
                                                            onClick={async (e) => {
                                                                e.stopPropagation();
                                                                const result = await Swal.fire({ ...swalBase, buttonsStyling: true, customClass: { confirmButton: 'sg-btn', denyButton: 'sg-btn', cancelButton: 'sg-btn' }, title: `Pago ${p.mes}`, showConfirmButton: true, confirmButtonText: 'Editar', confirmButtonColor: '#eab308', showDenyButton: true, denyButtonText: 'Eliminar', denyButtonColor: '#ef4444', showCancelButton: true, cancelButtonText: 'Cancelar', cancelButtonColor: '#6b7280' });
                                                                if (result.isConfirmed) handleEditPagoMob(p);
                                                                else if (result.isDenied) handleEliminarPago(p._id);
                                                            }}
                                                            className="flex items-center justify-between px-1.5 py-0.5 bg-emerald-700 hover:bg-emerald-800 rounded-[3px] mx-0.5 cursor-pointer"
                                                        >
                                                            <span className="text-white text-[10px] font-semibold truncate">Pago {p.mes}</span>
                                                            <span className="text-white text-[10px] font-bold ml-1 flex-shrink-0">${(p.totalPagado ?? p.tarifa ?? 0).toLocaleString('es-AR')}</span>
                                                        </div>
                                                    ))}
                                                    {/* Flecha de continuidad: último día del plan activo */}
                                                    {planDaysMap[key] === 'active' && key === mobTodayKey && (
                                                        <div className="flex justify-end pr-1 pt-0.5">
                                                            <span className="text-emerald-500 font-black text-xl leading-none">→</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                                {/* Legend */}
                                <div className="flex items-center gap-3 mt-3 pt-3 border-t border-white/[0.18] flex-wrap">
                                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-500" /><span className="text-white/70 text-xs">Musculación</span></div>
                                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-orange-400" /><span className="text-white/70 text-xs">Intermitente</span></div>
                                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-yellow-400" /><span className="text-white/70 text-xs">Otro</span></div>
                                    <div className="flex items-center gap-1.5"><span className="inline-flex items-center px-1.5 py-px bg-emerald-600 rounded-[3px] text-white text-[10px] font-semibold">Pago</span></div>
                                    <div className="flex items-center gap-1.5"><span className="inline-flex items-center px-1.5 py-px bg-emerald-500 rounded-[3px] text-white text-[10px] font-semibold">●</span><span className="text-white/70 text-xs">Plan activo</span></div>
                                    <div className="flex items-center gap-1.5"><span className="inline-flex items-center px-1.5 py-px bg-red-400 rounded-[3px] text-white text-[10px] font-semibold">●</span><span className="text-white/70 text-xs">Plan completado</span></div>
                                </div>
                            </div>


                    </div>

                    {/* Resumen del mes — tarjeta separada */}
                    <div className="mt-4 rounded-xl p-4"
                        style={{ background: `linear-gradient(165deg, ${acento}0F, rgba(17,17,17,0.9))`, border: `1px solid ${acento}30` }}>
                        <p className="text-xs font-semibold text-white/60 uppercase tracking-wide mb-3 capitalize">
                            Resumen — {new Date(mobCalYear, mobCalMonth, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })}
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-xl p-3 text-center"
                                style={{ background: 'linear-gradient(165deg, rgba(16,185,129,0.09), rgba(17,17,17,0.9))', border: '1px solid rgba(16,185,129,0.32)', boxShadow: '0 0 0 1px rgba(16,185,129,0.05) inset, 0 10px 26px -9px rgba(16,185,129,0.34)' }}>
                                <div className="text-2xl font-bold text-white">
                                    {Object.entries(asistenciasMapMob)
                                        .filter(([k]) => k.startsWith(`${mobCalYear}-${String(mobCalMonth+1).padStart(2,'0')}`))
                                        .reduce((sum, [, a]) => sum + a.length, 0)}
                                </div>
                                <div className="text-white/60 text-xs mt-0.5">asistencias</div>
                            </div>
                            <div className="rounded-xl p-3 text-center"
                                style={{ background: 'linear-gradient(165deg, rgba(245,158,11,0.09), rgba(17,17,17,0.9))', border: '1px solid rgba(245,158,11,0.32)', boxShadow: '0 0 0 1px rgba(245,158,11,0.05) inset, 0 10px 26px -9px rgba(245,158,11,0.34)' }}>
                                <div className="text-2xl font-bold text-amber-400">
                                    ${Object.entries(pagosMapMob)
                                        .filter(([k]) => k.startsWith(`${mobCalYear}-${String(mobCalMonth+1).padStart(2,'0')}`))
                                        .reduce((sum, [, ps]) => sum + ps.reduce((s, p) => s + (p.totalPagado ?? p.tarifa ?? 0), 0), 0)
                                        .toLocaleString('es-AR')}
                                </div>
                                <div className="text-white/60 text-xs mt-0.5">pagado</div>
                            </div>
                        </div>
                    </div>

                    {/* FullCalendar oculto (mantenido para compatibilidad de eventos) */}
                    <div className="hidden">
                    <Suspense fallback={<Loader />}>
                        <FullCalendar
                            key={calendarView}
                            firstDay={1}
                            plugins={[dayGridPlugin, interactionPlugin, listPlugin]}
                            timeZone="local"
                            initialView={calendarView}
                            events={events}
                            locales={[esLocale]}
                            locale="es"
                            headerToolbar={headerToolbar}
                            buttonText={buttonText}
                            titleFormat={isMobile() ? { month: 'short', year: 'numeric' } : { month: 'long', year: 'numeric' }}
                            height="auto"
                            selectable={true}
                            select={handleDateSelect}
                            aspectRatio={isMobile() ? 1.0 : 1.5}
                            eventClick={handleEventClick}
                            noEventsText="No hay actividades"
                            eventContent={(arg) => {
                                const tipo = arg.event.extendedProps.tipo;
                                const isListView = calendarView === 'listMonth';
                                if (tipo === 'plan') {
                                    const dotColor = '#15803d';
                                    const dot = <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: dotColor, flexShrink: 0, display: 'inline-block' }} />;
                                    const arrow = <span style={{ fontSize: '1rem', fontWeight: 700, color: dotColor, flexShrink: 0, lineHeight: 1 }}>→</span>;
                                    if (arg.isStart && arg.isEnd) {
                                        return (
                                            <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                                {dot}
                                                <strong style={{ fontSize: '0.68rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{arg.event.title}</strong>
                                                {arrow}
                                            </div>
                                        );
                                    }
                                    if (arg.isStart) {
                                        return (
                                            <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                                {dot}
                                                <strong style={{ fontSize: '0.68rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{arg.event.title}</strong>
                                            </div>
                                        );
                                    }
                                    if (arg.isEnd) {
                                        return (
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                                {arrow}
                                            </div>
                                        );
                                    }
                                    return <div style={{ width: '100%', height: '100%', cursor: 'pointer' }} />;
                                }
                                if (tipo === 'planHistorial') {
                                    const dotColor = '#b91c1c';
                                    const dot = <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: dotColor, flexShrink: 0, display: 'inline-block' }} />;
                                    const planData = arg.event.extendedProps.plan;
                                    const countStr = planData ? `(${planData.asistenciasContadas}/${planData.duracion})` : '';
                                    if (arg.isStart && arg.isEnd) {
                                        return (
                                            <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                                {dot}
                                                <strong style={{ fontSize: '0.68rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>Inicio plan</strong>
                                                <strong style={{ fontSize: '0.68rem', whiteSpace: 'nowrap', flexShrink: 0 }}>Plan finalizado {countStr}</strong>
                                                {dot}
                                            </div>
                                        );
                                    }
                                    if (arg.isStart) {
                                        return (
                                            <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                                {dot}
                                                <strong style={{ fontSize: '0.68rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>Inicio plan</strong>
                                            </div>
                                        );
                                    }
                                    if (arg.isEnd) {
                                        return (
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                                <strong style={{ fontSize: '0.68rem', whiteSpace: 'nowrap', flexShrink: 0 }}>Plan finalizado {countStr}</strong>
                                                {dot}
                                            </div>
                                        );
                                    }
                                    return (
                                        <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', padding: '0 4px', overflow: 'hidden', gap: 4, cursor: 'pointer' }}>
                                            <strong style={{ fontSize: '0.68rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                                                {planData?.duracion ? `${planData.duracion} días` : '—'}
                                            </strong>
                                        </div>
                                    );
                                }
                                if (tipo === 'pago') {
                                    return (
                                        <div className="flex items-center justify-between w-full h-full text-xs cursor-pointer px-1 gap-1" style={{ whiteSpace: 'normal' }}>
                                            <div className="flex items-center gap-1 min-w-0">
                                                <span style={{ backgroundColor: '#28a745', width: 7, height: 7, flexShrink: 0, display: 'inline-block', borderRadius: '50%' }} />
                                                <strong className="truncate">{arg.event.title}</strong>
                                            </div>
                                            <strong className="text-white shrink-0">${arg.event.extendedProps.tarifa}</strong>
                                        </div>
                                    );
                                }
                                if (tipo === 'actividad') {
                                    const hora = arg.event.start ? new Date(arg.event.start).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
                                    return (
                                        <div className="flex items-center justify-between w-full h-full text-xs cursor-pointer px-1 gap-1 overflow-hidden">
                                            <div className="flex items-center gap-1 min-w-0">
                                                <span style={{ backgroundColor: arg.event.backgroundColor, width: 7, height: 7, flexShrink: 0, display: 'inline-block', borderRadius: '50%' }} />
                                                <strong className="truncate">{arg.event.title}</strong>
                                            </div>
                                            {hora && !isListView && <strong className="text-red-600 shrink-0">{hora}</strong>}
                                            {hora && isListView && <span className="text-slate-500 shrink-0">{hora}</span>}
                                        </div>
                                    );
                                }
                                return <div className="flex items-center w-full h-full text-xs px-1">{arg.event.title}</div>;
                            }}
                        />
                    </Suspense>
                    </div>
                </div>

                {/* Tab nav */}
                <div className="px-4 sm:px-5 pt-4 pb-3 flex gap-2 border-b border-white/[0.08]">
                    {([
                        { key: 'asistencias' as const, label: 'Asistencias' },
                        { key: 'planes' as const,      label: 'Planes' },
                        ...(!['profesor', 'recepcion'].includes(session?.user?.role ?? '') ? [{ key: 'pagos' as const, label: 'Pagos' }] : []),
                    ]).map(({ key, label }) => (
                        <button
                            key={key}
                            onClick={() => handleTabClick(key)}
                            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                                activeTab === key
                                    ? 'bg-white text-black'
                                    : 'bg-white/[0.08] border border-white/[0.12] text-white/60 hover:bg-white/[0.14]'
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>

                {/* Panels */}
                <div ref={sectionRef} className="px-4 sm:px-5 py-5">

                        {/* ── ASISTENCIAS ── */}
                        {activeTab === 'asistencias' && (
                            <div>
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-bold text-white">Asistencias</h3>
                                        <span className="px-2 py-0.5 rounded-full bg-white/[0.1] text-white/60 text-xs font-semibold">{asistenciasFiltradas.length}</span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            onClick={() => handleDateSelect({ startStr: getTodayStr(), allDay: true } as DateSelectArg, 'actividad')}
                                            style={{ color: acento }}
                                            className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.08] hover:bg-white/[0.14] transition"
                                        >+ Registrar</button>
                                        <button
                                            onClick={() => toggleFiltros('asistencias')}
                                            className={`p-1.5 rounded-lg transition ${filtrosAbiertos['asistencias'] ? 'bg-white/[0.14] text-white' : 'text-white/40 hover:bg-white/[0.08] hover:text-white/60'}`}
                                            title="Filtros"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M6 10.5a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 0 1h-3a.5.5 0 0 1-.5-.5zm-2-3a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5zm-2-3a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 0 1h-11a.5.5 0 0 1-.5-.5z"/></svg>
                                        </button>
                                    </div>
                                </div>
                                {filtrosAbiertos['asistencias'] && (
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4 p-3 bg-white/[0.05] rounded-xl border border-white/[0.08]">
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Desde</label>
                                        <input type="date" className={darkInputCls} value={fechaDesdeAsist} onChange={(e) => setFechaDesdeAsist(e.target.value)} />
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Hasta</label>
                                        <input type="date" className={darkInputCls} value={fechaHastaAsist} onChange={(e) => setFechaHastaAsist(e.target.value)} />
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Actividad</label>
                                        <select className={darkInputCls} value={filtroActividad} onChange={(e) => setFiltroActividad(e.target.value)}>
                                            <option value="Todas">Todas</option>
                                            <option value="Musculación">Musculación</option>
                                            <option value="Intermitente">Intermitente</option>
                                            <option value="Otro">Otro</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Orden</label>
                                        <select className={darkInputCls} value={ordenAsist} onChange={(e) => setOrdenAsist(e.target.value as any)}>
                                            <option value="recientes">Más recientes</option>
                                            <option value="antiguos">Más antiguas</option>
                                        </select>
                                    </div>
                                    <div className="col-span-2 sm:col-span-4 flex justify-end">
                                        <button onClick={() => { setFechaDesdeAsist(''); setFechaHastaAsist(''); setFiltroActividad('Todas'); setOrdenAsist('recientes'); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.1] hover:bg-white/[0.18] text-white/60 transition">
                                            Limpiar filtros
                                        </button>
                                    </div>
                                </div>
                                )}
                                {asistenciasFiltradas.length > 0 ? (
                                    <div className="rounded-xl border border-white/[0.08] overflow-hidden max-h-[32rem] overflow-y-auto">
                                        {asistenciasFiltradas.map((a: Asistencia) => {
                                            const f = new Date(a.fecha);
                                            const colorMap: Record<string, string> = { Musculación: 'bg-blue-400/20 text-blue-400', Intermitente: 'bg-orange-400/20 text-orange-400', Otro: 'bg-yellow-400/20 text-yellow-400' };
                                            const badgeCls = colorMap[a.actividad] || 'bg-white/[0.1] text-white/70';
                                            return (
                                                <div key={a._id} className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] last:border-0 hover:bg-white/[0.05] transition group">
                                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                                        <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeCls}`}>{a.actividad}</span>
                                                        <span className="text-sm text-white/80 capitalize">{f.toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: 'short' })}</span>
                                                        <span className="text-xs text-white/40 shrink-0">{f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })} hs</span>
                                                    </div>
                                                    <button onClick={() => handleEliminarAsistencia(a._id)} className="shrink-0 p-1.5 text-white/20 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition sm:opacity-0 sm:group-hover:opacity-100" title="Eliminar">
                                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg>
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-white/40 text-sm text-center py-10">No hay asistencias para los filtros aplicados.</p>
                                )}
                            </div>
                        )}

                        {/* ── PLANES ── */}
                        {activeTab === 'planes' && (
                            <div>
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-bold text-white">Planes</h3>
                                        <span className="px-2 py-0.5 rounded-full bg-white/[0.1] text-white/60 text-xs font-semibold">{totalPlanesCount}</span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            onClick={handleAgregarPlanHistorial}
                                            className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white/60 transition"
                                        >+ Historial</button>
                                        <button
                                            onClick={() => handleDateSelect({ startStr: getTodayStr(), allDay: true } as DateSelectArg, 'plan')}
                                            style={{ color: acento }}
                                            className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.08] hover:bg-white/[0.14] transition"
                                        >+ Registrar</button>
                                        <button
                                            onClick={() => toggleFiltros('planes')}
                                            className={`p-1.5 rounded-lg transition ${filtrosAbiertos['planes'] ? 'bg-white/[0.14] text-white' : 'text-white/40 hover:bg-white/[0.08] hover:text-white/60'}`}
                                            title="Filtros"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M6 10.5a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 0 1h-3a.5.5 0 0 1-.5-.5zm-2-3a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5zm-2-3a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 0 1h-11a.5.5 0 0 1-.5-.5z"/></svg>
                                        </button>
                                    </div>
                                </div>
                                {filtrosAbiertos['planes'] && (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4 p-3 bg-white/[0.05] rounded-xl border border-white/[0.08]">
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Desde</label>
                                        <input type="date" className={darkInputCls} value={fechaDesdePlanes} onChange={(e) => setFechaDesdePlanes(e.target.value)} />
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Hasta</label>
                                        <input type="date" className={darkInputCls} value={fechaHastaPlanes} onChange={(e) => setFechaHastaPlanes(e.target.value)} />
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Orden</label>
                                        <select className={darkInputCls} value={ordenPlanes} onChange={(e) => setOrdenPlanes(e.target.value as any)}>
                                            <option value="recientes">Más recientes</option>
                                            <option value="antiguos">Más antiguos</option>
                                        </select>
                                    </div>
                                    <div className="col-span-2 sm:col-span-3 flex justify-end">
                                        <button onClick={() => { setFechaDesdePlanes(''); setFechaHastaPlanes(''); setOrdenPlanes('recientes'); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.1] hover:bg-white/[0.18] text-white/60 transition">
                                            Limpiar filtros
                                        </button>
                                    </div>
                                </div>
                                )}
                                {/* Plan activo */}
                                {hayPlanActivo && (
                                    <div className="mb-3 p-4 bg-emerald-500/[0.1] rounded-xl border border-emerald-500/25">
                                        <div className="flex items-center justify-between mb-3">
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wide">Plan activo</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-semibold text-white/70">Inicio: {planActivoFiLabel}</span>
                                                <button
                                                    onClick={handleEditarPlanActivo}
                                                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 transition"
                                                >
                                                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" /></svg>
                                                    Editar
                                                </button>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2 text-sm mb-3">
                                            <div className="text-center bg-white/[0.08] rounded-lg p-2 border border-emerald-500/20">
                                                <p className="text-xs text-white/40 font-semibold uppercase mb-0.5">Total</p>
                                                <p className="font-bold text-white">{planActivoTotal}</p>
                                            </div>
                                            <div className="text-center bg-white/[0.08] rounded-lg p-2 border border-emerald-500/20">
                                                <p className="text-xs text-white/40 font-semibold uppercase mb-0.5">Hechas</p>
                                                <p className="font-bold text-white">{planActivoHechas}</p>
                                            </div>
                                            <div className="text-center bg-white/[0.08] rounded-lg p-2 border border-emerald-500/20">
                                                <p className="text-xs text-white/40 font-semibold uppercase mb-0.5">Restan</p>
                                                <p className="font-bold text-emerald-400">{diasRestantes ?? 0}</p>
                                            </div>
                                        </div>
                                        <div className="w-full bg-emerald-500/20 rounded-full h-1.5">
                                            <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${planActivoPct}%` }} />
                                        </div>
                                        <p className="text-right text-xs text-emerald-400 mt-1">{planActivoPct}%</p>
                                    </div>
                                )}
                                {historialPlanesFiltrado.length > 0 ? (
                                    <div className="space-y-3 max-h-[32rem] overflow-y-auto pr-1">
                                        {historialPlanesFiltrado.map((plan: any, idx: number) => {
                                            const pct = plan.duracion > 0 ? Math.min(100, Math.round((plan.asistenciasContadas / plan.duracion) * 100)) : 0;
                                            return (
                                                <div key={plan._id || idx} className="p-4 bg-white/[0.05] rounded-xl border border-white/[0.08] hover:bg-white/[0.09] transition group">
                                                    <div className="flex items-start justify-between gap-2 mb-3">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="text-sm font-semibold text-white">
                                                                {parseLocalDate(convertirAFechaLocal(plan.fechaInicio)).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                            </span>
                                                            <span className="text-white/30 text-xs">→</span>
                                                            <span className="text-sm font-semibold text-white">
                                                                {parseLocalDate(convertirAFechaLocal(plan.fechaFin)).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                            </span>
                                                        </div>
                                                        <button
                                                            onClick={() => handleEliminarPlanHistorial(plan._id)}
                                                            className="shrink-0 p-1.5 text-white/20 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition sm:opacity-0 sm:group-hover:opacity-100"
                                                            title="Eliminar plan"
                                                        >
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                                                                <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/>
                                                                <path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/>
                                                            </svg>
                                                        </button>
                                                    </div>
                                                    <div className="grid grid-cols-3 gap-2 text-sm mb-3">
                                                        <div className="text-center bg-white/[0.07] rounded-lg p-2 border border-white/[0.08]">
                                                            <p className="text-xs text-white/40 font-semibold uppercase mb-0.5">Días</p>
                                                            <p className="font-bold text-white">{plan.duracion}</p>
                                                        </div>
                                                        <div className="text-center bg-white/[0.07] rounded-lg p-2 border border-white/[0.08]">
                                                            <p className="text-xs text-white/40 font-semibold uppercase mb-0.5">Asistencias</p>
                                                            <p className="font-bold text-white">{plan.asistenciasContadas}</p>
                                                        </div>
                                                        <div className="text-center bg-white/[0.07] rounded-lg p-2 border border-white/[0.08]">
                                                            <p className="text-xs text-white/40 font-semibold uppercase mb-0.5">Horario</p>
                                                            <p className="font-bold text-white">{plan.horarioMasFrecuente || '—'}</p>
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <div className="flex justify-between text-xs text-white/40 mb-1">
                                                            <span>Completado</span>
                                                            <span>{pct}%</span>
                                                        </div>
                                                        <div className="w-full bg-white/[0.12] rounded-full h-1.5">
                                                            <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, backgroundColor: acento }} />
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    !hayPlanActivo && <p className="text-white/40 text-sm text-center py-10">No hay planes registrados.</p>
                                )}
                            </div>
                        )}

                        {/* ── PAGOS ── */}
                        {activeTab === 'pagos' && (
                            <div>
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-bold text-white">Pagos</h3>
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-semibold">
                                            ${pagosPanelFiltrados.reduce((s: number, p: Pago) => s + (p.totalPagado ?? p.tarifa ?? 0), 0).toLocaleString('es-AR')}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            onClick={() => handleDateSelect({ startStr: getTodayStr(), allDay: true } as DateSelectArg, 'pago')}
                                            style={{ color: acento }}
                                            className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.08] hover:bg-white/[0.14] transition"
                                        >+ Registrar</button>
                                        <button
                                            onClick={() => toggleFiltros('pagos')}
                                            className={`p-1.5 rounded-lg transition ${filtrosAbiertos['pagos'] ? 'bg-white/[0.14] text-white' : 'text-white/40 hover:bg-white/[0.08] hover:text-white/60'}`}
                                            title="Filtros"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M6 10.5a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 0 1h-3a.5.5 0 0 1-.5-.5zm-2-3a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5zm-2-3a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 0 1h-11a.5.5 0 0 1-.5-.5z"/></svg>
                                        </button>
                                    </div>
                                </div>
                                {filtrosAbiertos['pagos'] && (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4 p-3 bg-white/[0.05] rounded-xl border border-white/[0.08]">
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Desde</label>
                                        <input type="date" className={darkInputCls} value={fechaDesdePagos} onChange={(e) => setFechaDesdePagos(e.target.value)} />
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Hasta</label>
                                        <input type="date" className={darkInputCls} value={fechaHastaPagos} onChange={(e) => setFechaHastaPagos(e.target.value)} />
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Año</label>
                                        <select className={darkInputCls} value={filtroAnio} onChange={(e) => setFiltroAnio(e.target.value)}>
                                            <option value="Todos">Todos</option>
                                            {aniosDisponibles.map((a) => <option key={a as number} value={a as number}>{a as number}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Método</label>
                                        <select className={darkInputCls} value={filtroMetodo} onChange={(e) => setFiltroMetodo(e.target.value)}>
                                            <option value="Todos">Todos</option>
                                            <option value="efectivo">Efectivo</option>
                                            <option value="transferencia">Transferencia</option>
                                            <option value="mixto">Mixto</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs text-white/50 font-semibold mb-1">Orden</label>
                                        <select className={darkInputCls} value={ordenPagos} onChange={(e) => setOrdenPagos(e.target.value as any)}>
                                            <option value="recientes">Más recientes</option>
                                            <option value="antiguos">Más antiguos</option>
                                        </select>
                                    </div>
                                    <div className="col-span-2 sm:col-span-3 flex justify-end">
                                        <button onClick={() => { setFechaDesdePagos(''); setFechaHastaPagos(''); setFiltroAnio('Todos'); setFiltroMetodo('Todos'); setOrdenPagos('recientes'); }} className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/[0.1] hover:bg-white/[0.18] text-white/60 transition">
                                            Limpiar filtros
                                        </button>
                                    </div>
                                </div>
                                )}
                                {pagosPanelFiltrados.length > 0 ? (
                                    <div className="rounded-xl border border-white/[0.08] overflow-hidden max-h-[32rem] overflow-y-auto">
                                        {pagosPanelFiltrados.map((p: Pago, idx: number) => {
                                            const metodoCls = p.metodoPago === 'efectivo' ? 'bg-emerald-500/20 text-emerald-400' : p.metodoPago === 'transferencia' ? 'bg-white/[0.1] text-white/70' : p.metodoPago === 'mixto' ? 'bg-amber-500/15 text-amber-400' : 'bg-white/[0.08] text-white/50';
                                            return (
                                                <div key={p._id || idx} className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] last:border-0 hover:bg-white/[0.05] transition group">
                                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                                        <div className="flex flex-col min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="text-sm font-semibold text-white capitalize">{p.mes}</span>
                                                                {p.metodoPago && <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${metodoCls} capitalize`}>{p.metodoPago}</span>}
                                                            </div>
                                                            <span className="text-xs text-white/40 mt-0.5">{new Date(p.fechaPago).toLocaleDateString('es-AR')}{p.diasMusculacion ? ` · ${p.diasMusculacion}d/sem` : ''}</span>
                                                            {p.metodoPago === 'mixto' && (
                                                                <span className="text-[11px] text-amber-400/70 mt-0.5">
                                                                    Efectivo ${(p.montoEfectivo ?? 0).toLocaleString('es-AR')} + Transf. ${(p.montoTransferencia ?? 0).toLocaleString('es-AR')}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-3 shrink-0">
                                                        <div className="text-right">
                                                            <p className="font-bold text-emerald-400">${(p.totalPagado ?? p.tarifa ?? 0).toLocaleString('es-AR')}</p>
                                                            {p.recargo ? <p className="text-xs text-white/40">incl. ${p.recargo} recargo</p> : null}
                                                        </div>
                                                        <button onClick={() => handleEliminarPago(p._id)} className="p-1.5 text-white/20 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition sm:opacity-0 sm:group-hover:opacity-100" title="Eliminar">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg>
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-white/40 text-sm text-center py-10">No hay pagos para los filtros aplicados.</p>
                                )}
                            </div>
                        )}
                    </div>
            </div>
        </div>

        {/* Day action bottom sheet */}
        {dayModal && (
            <div className="fixed inset-0 z-[100] flex items-end">
                <div className="absolute inset-0 bg-black/60" onClick={closeDayModal} />
                <div className="relative w-full bg-[#111] rounded-t-3xl max-h-[85vh] flex flex-col shadow-2xl border-t border-white/[0.12]">
                    {/* Grip handle */}
                    <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
                        <div className="w-10 h-1 rounded-full bg-white/20" />
                    </div>

                    {/* ── MENU ── */}
                    {dayModalStep === 'menu' && (
                        <>
                            <div className="px-5 pt-2 pb-3 flex items-center justify-between flex-shrink-0">
                                <div>
                                    <p className="text-xs font-semibold text-white/40 uppercase tracking-wide capitalize">
                                        {new Date(dayModal + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long' })}
                                    </p>
                                    <h3 className="text-lg font-bold text-white capitalize">
                                        {new Date(dayModal + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })}
                                    </h3>
                                </div>
                                <button onClick={closeDayModal} className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.08] text-white/60 text-xl font-medium hover:bg-white/[0.14] transition">×</button>
                            </div>
                            <div className="overflow-y-auto flex-1 px-5 pb-8">
                                {/* Existing records */}
                                {(asistenciasMapMob[dayModal] || []).length > 0 || (pagosMapMob[dayModal] || []).length > 0 ? (
                                    <div className="mb-4 space-y-2">
                                        {(asistenciasMapMob[dayModal] || []).map((a: Asistencia) => {
                                            const badgeMap: Record<string, string> = { Musculación: 'bg-blue-400/20 text-blue-400', Intermitente: 'bg-orange-400/20 text-orange-400', Otro: 'bg-yellow-400/20 text-yellow-400' };
                                            return (
                                                <div key={a._id} className="flex items-center justify-between bg-white/[0.05] rounded-xl px-3 py-2.5 border border-white/[0.08]">
                                                    <div className="flex items-center gap-2">
                                                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badgeMap[a.actividad] || 'bg-white/[0.08] text-white/70'}`}>{a.actividad}</span>
                                                        <span className="text-white/40 text-xs">{new Date(a.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })} hs</span>
                                                    </div>
                                                    <div className="flex items-center gap-1">
                                                        <button onClick={() => { closeDayModal(); handleEditAsistenciaMob(a); }} className="p-1.5 text-white/30 hover:text-white/70 hover:bg-white/[0.08] rounded-lg transition">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207 11.207 2.5zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293l6.5-6.5zm-9.761 5.175-.106.106-1.528 3.821 3.821-1.528.106-.106A.5.5 0 0 1 5 12.5V12h-.5a.5.5 0 0 1-.5-.5V11h-.5a.5.5 0 0 1-.468-.325z"/></svg>
                                                        </button>
                                                        <button onClick={() => { closeDayModal(); handleEliminarAsistencia(a._id); }} className="p-1.5 text-white/30 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg>
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                        {(pagosMapMob[dayModal] || []).map((p: Pago) => (
                                            <div key={p._id} className="flex items-center justify-between bg-emerald-500/[0.08] rounded-xl px-3 py-2.5 border border-emerald-500/20">
                                                <div className="flex items-center gap-2">
                                                    <span className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0" />
                                                    <span className="text-emerald-400 text-sm font-medium capitalize">Pago — {p.mes}</span>
                                                    <span className="text-emerald-400 font-bold text-sm">${(p.totalPagado ?? p.tarifa ?? 0).toLocaleString('es-AR')}</span>
                                                </div>
                                                <button onClick={() => { closeDayModal(); handleEliminarPago(p._id); }} className="p-1.5 text-white/30 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fillRule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/></svg>
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-white/40 text-sm text-center py-2 mb-4">Sin registros para este día.</p>
                                )}
                                {/* Action buttons */}
                                <p className="text-xs font-semibold text-white/40 uppercase tracking-wide mb-3">Agregar</p>
                                <div className="grid grid-cols-3 gap-3">
                                    <button
                                        onClick={() => setDayModalStep('actividad')}
                                        className="flex flex-col items-center gap-2 py-5 rounded-2xl bg-blue-600 active:bg-blue-700 transition shadow-sm">
                                        <svg width="26" height="26" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg">
                                            <rect x="1" y="7" width="3" height="10" rx="1.5"/>
                                            <rect x="4" y="9" width="2.5" height="6" rx="1"/>
                                            <rect x="6.5" y="11" width="11" height="2" rx="1"/>
                                            <rect x="17.5" y="9" width="2.5" height="6" rx="1"/>
                                            <rect x="20" y="7" width="3" height="10" rx="1.5"/>
                                        </svg>
                                        <span className="text-white font-semibold text-xs text-center leading-tight">Actividad</span>
                                    </button>
                                    <button
                                        onClick={() => setDayModalStep('plan')}
                                        className="flex flex-col items-center gap-2 py-5 rounded-2xl bg-violet-600 active:bg-violet-700 transition shadow-sm">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="white" viewBox="0 0 16 16"><path d="M5 10.5a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 0 1h-2a.5.5 0 0 1-.5-.5zm0-2a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5zm0-2a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5zm0-2a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5z"/><path d="M3 0h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H3z"/></svg>
                                        <span className="text-white font-semibold text-xs text-center leading-tight">Plan</span>
                                    </button>
                                    <button
                                        onClick={() => setDayModalStep('pago')}
                                        className="flex flex-col items-center gap-2 py-5 rounded-2xl bg-emerald-600 active:bg-emerald-700 transition shadow-sm">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="white" viewBox="0 0 16 16"><path d="M0 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V4zm2.5 1a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5h-2zm0 3a.5.5 0 0 0 0 1h1a.5.5 0 0 0 0-1h-1zm3 0a.5.5 0 0 0 0 1h1a.5.5 0 0 0 0-1h-1zm3 0a.5.5 0 0 0 0 1h1a.5.5 0 0 0 0-1h-1zm3 0a.5.5 0 0 0 0 1h1a.5.5 0 0 0 0-1h-1z"/></svg>
                                        <span className="text-white font-semibold text-xs text-center leading-tight">Pago</span>
                                    </button>
                                </div>
                            </div>
                        </>
                    )}

                    {/* ── ACTIVIDAD ── */}
                    {dayModalStep === 'actividad' && (
                        <>
                            <div className="px-5 pt-2 pb-3 flex items-center gap-3 flex-shrink-0 border-b border-white/[0.08]">
                                <button onClick={() => setDayModalStep('menu')} className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.08] text-white/60 text-xl hover:bg-white/[0.14] transition">‹</button>
                                <div>
                                    <p className="text-xs text-white/40 capitalize">
                                        {new Date(dayModal + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
                                    </p>
                                    <h3 className="font-bold text-white">Ingresar actividad</h3>
                                </div>
                            </div>
                            <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5">
                                <div>
                                    <p className="text-xs font-semibold text-white/40 uppercase tracking-wide mb-3">Tipo de actividad</p>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[
                                            { label: 'Musculación', active: 'bg-blue-600 text-white', idle: 'bg-blue-400/10 text-blue-400 border border-blue-400/20' },
                                            { label: 'Intermitente', active: 'bg-orange-500 text-white', idle: 'bg-orange-400/10 text-orange-400 border border-orange-400/20' },
                                            { label: 'Otro', active: 'bg-yellow-400 text-slate-900', idle: 'bg-yellow-400/10 text-yellow-400 border border-yellow-400/20' },
                                        ].map(({ label, active, idle }) => (
                                            <button key={label} onClick={() => setDayModalActTipo(label)}
                                                className={`py-3.5 rounded-xl font-semibold text-sm transition ${dayModalActTipo === label ? active : idle}`}>
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <p className="text-xs font-semibold text-white/40 uppercase tracking-wide">Horario</p>
                                    </div>
                                    <input
                                        type="time"
                                        value={dayModalActHora}
                                        onChange={e => setDayModalActHora(e.target.value)}
                                        className="w-full border border-white/[0.12] rounded-xl px-4 py-3 text-2xl font-bold text-blue-400 text-center bg-white/[0.07] focus:outline-none focus:border-blue-400/40 focus:ring-2 focus:ring-blue-400/10"
                                    />
                                </div>
                                <button onClick={submitDayModalActividad} disabled={!dayModalActTipo || dayModalSaving}
                                    className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-base transition disabled:opacity-40">
                                    {dayModalSaving ? 'Guardando...' : 'Registrar asistencia'}
                                </button>
                            </div>
                        </>
                    )}

                    {/* ── PLAN ── */}
                    {dayModalStep === 'plan' && (
                        <>
                            <div className="px-5 pt-2 pb-3 flex items-center gap-3 flex-shrink-0 border-b border-white/[0.08]">
                                <button onClick={() => setDayModalStep('menu')} className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.08] text-white/60 text-xl hover:bg-white/[0.14] transition">‹</button>
                                <div>
                                    <p className="text-xs text-white/40 capitalize">
                                        Inicio: {new Date(dayModal + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
                                    </p>
                                    <h3 className="font-bold text-white">Iniciar plan</h3>
                                </div>
                            </div>
                            <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5">
                                <div>
                                    <p className="text-xs font-semibold text-white/40 uppercase tracking-wide mb-3">Duración del plan</p>
                                    <div className="flex items-center gap-3">
                                        <input type="number" min="1" max="365" value={dayModalPlanDur} onChange={e => setDayModalPlanDur(e.target.value)}
                                            placeholder="ej: 20"
                                            className="flex-1 px-4 py-3.5 rounded-xl border border-white/[0.12] text-white text-lg font-medium focus:outline-none focus:border-violet-400/40 focus:ring-2 focus:ring-violet-400/10 bg-white/[0.07]" />
                                        <span className="text-white/50 font-medium">clases</span>
                                    </div>
                                </div>
                                <button onClick={submitDayModalPlan} disabled={!dayModalPlanDur || dayModalSaving}
                                    className="w-full py-4 rounded-2xl bg-violet-600 hover:bg-violet-700 active:bg-violet-800 text-white font-bold text-base transition disabled:opacity-40">
                                    {dayModalSaving ? 'Guardando...' : 'Iniciar plan'}
                                </button>
                            </div>
                        </>
                    )}

                    {/* ── PAGO ── */}
                    {dayModalStep === 'pago' && (
                        <>
                            <div className="px-5 pt-2 pb-3 flex items-center gap-3 flex-shrink-0 border-b border-white/[0.08]">
                                <button onClick={() => setDayModalStep('menu')} className="w-9 h-9 flex items-center justify-center rounded-full bg-white/[0.08] text-white/60 text-xl hover:bg-white/[0.14] transition">‹</button>
                                <div>
                                    <p className="text-xs text-white/40 capitalize">
                                        {new Date(dayModal + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
                                    </p>
                                    <h3 className="font-bold text-white">Marcar pago</h3>
                                </div>
                            </div>
                            <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5">
                                <div>
                                    <p className="text-xs font-semibold text-white/40 uppercase tracking-wide mb-3">Tarifa</p>
                                    <div className="grid grid-cols-2 gap-2">
                                        {tarifas.map(t => (
                                            <button key={t.dias} onClick={() => { setDayModalPagoDias(t.dias); setDayModalEspecial(null); }}
                                                className={`flex flex-col items-start px-4 py-3.5 rounded-xl border transition ${dayModalPagoDias === t.dias ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-emerald-500/[0.08] border-emerald-500/20 text-emerald-400'}`}>
                                                <span className="font-bold text-lg">${t.valor.toLocaleString('es-AR')}</span>
                                                <span className="text-xs opacity-80">{t.dias} días/sem</span>
                                            </button>
                                        ))}
                                        <button onClick={handleEspecialCard}
                                            className={`col-span-2 flex items-center justify-between px-4 py-3.5 rounded-xl border transition ${dayModalPagoDias === 0 ? 'bg-violet-600 border-violet-600 text-white' : 'bg-violet-500/[0.08] border-violet-500/20 text-violet-400'}`}>
                                            <div className="flex flex-col items-start">
                                                <span className="font-bold text-base">★ Pago especial</span>
                                                {dayModalPagoDias === 0 && dayModalEspecial ? (
                                                    <span className="text-xs opacity-80">${dayModalEspecial.monto.toLocaleString('es-AR')} · {dayModalEspecial.dias} días/sem · {new Date(dayModalEspecial.desde + 'T12:00:00').toLocaleDateString('es-AR')} → {new Date(dayModalEspecial.hasta + 'T12:00:00').toLocaleDateString('es-AR')}</span>
                                                ) : (
                                                    <span className="text-xs opacity-70">Monto y fecha personalizada</span>
                                                )}
                                            </div>
                                            <span className="text-base">›</span>
                                        </button>
                                    </div>
                                </div>
                                <div className={dayModalPagoDias === null ? 'opacity-40 pointer-events-none' : ''}>
                                    <p className="text-xs font-semibold text-white/40 uppercase tracking-wide mb-3">
                                        Método de pago
                                        {dayModalPagoDias === null && <span className="normal-case font-normal text-white/30"> · elegí primero la cuota</span>}
                                    </p>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[{ value: 'efectivo', label: 'Efectivo' }, { value: 'transferencia', label: 'Transferencia' }, { value: 'mixto', label: 'Mixto' }].map(m => (
                                            <button key={m.value} disabled={dayModalPagoDias === null} onClick={() => setDayModalPagoMetodo(m.value)}
                                                className={`py-3.5 rounded-xl border font-semibold text-sm transition ${dayModalPagoMetodo === m.value ? 'bg-white text-black border-white' : 'bg-white/[0.08] border-white/[0.12] text-white/60 hover:bg-white/[0.14]'}`}>
                                                {m.label}
                                            </button>
                                        ))}
                                    </div>
                                    {dayModalPagoMetodo === 'mixto' && (() => {
                                        const totalMixto = dayModalPagoDias === 0 && dayModalEspecial
                                            ? dayModalEspecial.monto
                                            : (() => {
                                                const t = tarifas.find(t => t.dias === dayModalPagoDias);
                                                if (!t) return 0;
                                                const selDate = new Date(dayModal + 'T12:00:00');
                                                const esMesPasado = selDate < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
                                                const recargoAplicable = esMesPasado ? recargoMes : (selDate.getDate() > 10 ? recargoDiez : 0);
                                                return t.valor + (dayModalPagoRecargo ? recargoAplicable : 0);
                                            })();
                                        const ingresado = (Number(dayModalMontoEfectivo) || 0) + (Number(dayModalMontoTransferencia) || 0);
                                        const coincide = ingresado === totalMixto;
                                        return (
                                            <div className="mt-2 space-y-2">
                                                <div className="grid grid-cols-2 gap-2">
                                                    <div>
                                                        <label className="text-[11px] text-white/40 font-semibold uppercase tracking-wide mb-1 block">Efectivo ($)</label>
                                                        <input type="text" inputMode="numeric" value={dayModalMontoEfectivo}
                                                            onChange={e => setDayModalMontoEfectivo(e.target.value.replace(/\D/g, ''))}
                                                            placeholder="0"
                                                            className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-lime-400/40" />
                                                    </div>
                                                    <div>
                                                        <label className="text-[11px] text-white/40 font-semibold uppercase tracking-wide mb-1 block">Transferencia ($)</label>
                                                        <input type="text" inputMode="numeric" value={dayModalMontoTransferencia}
                                                            onChange={e => setDayModalMontoTransferencia(e.target.value.replace(/\D/g, ''))}
                                                            placeholder="0"
                                                            className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-lime-400/40" />
                                                    </div>
                                                </div>
                                                <p className={`text-xs font-medium text-right ${coincide ? 'text-lime-400' : 'text-amber-400'}`}>
                                                    Ingresado ${ingresado.toLocaleString('es-AR')} de ${totalMixto.toLocaleString('es-AR')}
                                                </p>
                                            </div>
                                        );
                                    })()}
                                </div>
                                {dayModalPagoDias !== 0 && (() => {
                                    const selDate = new Date(dayModal + 'T12:00:00');
                                    const esMesPasado = selDate < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
                                    const recargoAplicable = esMesPasado ? recargoMes : (selDate.getDate() > 10 ? recargoDiez : 0);
                                    if (recargoAplicable <= 0) return null;
                                    return (
                                        <button onClick={() => setDayModalPagoRecargo(!dayModalPagoRecargo)}
                                            className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border transition ${dayModalPagoRecargo ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : 'bg-white/[0.05] border-white/[0.1] text-white/50'}`}>
                                            <span className="text-sm font-medium">
                                                {esMesPasado ? 'Recargo mes vencido' : 'Recargo por día 10'} (+${recargoAplicable.toLocaleString('es-AR')})
                                            </span>
                                            <span className={`w-5 h-5 rounded flex items-center justify-center text-xs font-bold ${dayModalPagoRecargo ? 'bg-amber-500 text-white' : 'bg-white/[0.1] text-white/30'}`}>
                                                {dayModalPagoRecargo ? '✓' : ''}
                                            </span>
                                        </button>
                                    );
                                })()}
                                {dayModalPagoDias !== null && (
                                    <div className="bg-white/[0.05] rounded-xl px-4 py-3 flex items-center justify-between border border-white/[0.08]">
                                        <span className="text-white/50 text-sm">Total a cobrar</span>
                                        <span className="text-white font-bold text-xl">
                                            ${dayModalPagoDias === 0 && dayModalEspecial
                                                ? dayModalEspecial.monto.toLocaleString('es-AR')
                                                : (() => {
                                                    const t = tarifas.find(t => t.dias === dayModalPagoDias);
                                                    if (!t) return '—';
                                                    const selDate = new Date(dayModal + 'T12:00:00');
                                                    const esMesPasado = selDate < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
                                                    const recargoAplicable = esMesPasado ? recargoMes : (selDate.getDate() > 10 ? recargoDiez : 0);
                                                    return (t.valor + (dayModalPagoRecargo ? recargoAplicable : 0)).toLocaleString('es-AR');
                                                })()
                                            }
                                        </span>
                                    </div>
                                )}
                                <button onClick={submitDayModalPago} disabled={dayModalPagoDias === null || !dayModalPagoMetodo || dayModalSaving || (dayModalPagoMetodo === 'mixto' && (() => {
                                    const totalMixto = dayModalPagoDias === 0 && dayModalEspecial
                                        ? dayModalEspecial.monto
                                        : (() => {
                                            const t = tarifas.find(t => t.dias === dayModalPagoDias);
                                            if (!t) return 0;
                                            const selDate = new Date(dayModal + 'T12:00:00');
                                            const esMesPasado = selDate < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
                                            const recargoAplicable = esMesPasado ? recargoMes : (selDate.getDate() > 10 ? recargoDiez : 0);
                                            return t.valor + (dayModalPagoRecargo ? recargoAplicable : 0);
                                        })();
                                    const ingresado = (Number(dayModalMontoEfectivo) || 0) + (Number(dayModalMontoTransferencia) || 0);
                                    return ingresado !== totalMixto;
                                })())}
                                    className="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-base transition disabled:opacity-40">
                                    {dayModalSaving ? 'Guardando...' : 'Confirmar cobro'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        )}
        </>
    );
}
