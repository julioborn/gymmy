'use client';

import { useEffect } from 'react';

// next-pwa ya registra el service worker con skipWaiting + clientsClaim, pero eso
// solo ayuda si el navegador llega a CHEQUEAR que hay una version nueva — y en una
// PWA instalada en Android que la gente deja abierta dias sin cerrarla del todo,
// ese chequeo casi nunca ocurre solo. Resultado real: alumnos viendo datos/calculos
// de una build vieja durante semanas, sin ningun error visible.
// Esto fuerza el chequeo activamente (al abrir la app y al volver de segundo plano)
// y recarga la pagina en cuanto un service worker nuevo toma control.
export default function PwaUpdater() {
    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;

        let reloading = false;
        const onControllerChange = () => {
            if (reloading) return;
            reloading = true;
            window.location.reload();
        };
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

        const checkForUpdate = () => {
            navigator.serviceWorker.getRegistration().then(reg => reg?.update()).catch(() => {});
        };
        checkForUpdate();

        const onVisible = () => { if (document.visibilityState === 'visible') checkForUpdate(); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', checkForUpdate);

        return () => {
            navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', checkForUpdate);
        };
    }, []);

    return null;
}
