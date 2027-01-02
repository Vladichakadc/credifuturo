import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../config/api';

const PANTALLAS = ['/admin/loans/approvals', '/dashboard/junta-prestamos'];

/** Cuántas solicitudes de préstamo esperan decisión, para el número del menú. Se vuelve a pedir al entrar o salir de la pantalla donde se deciden. */
export default function useSolicitudesPorDecidir(activo) {
    const enPantalla = PANTALLAS.includes(useLocation().pathname);
    const [n, setN] = useState(0);
    useEffect(() => {
        if (!activo) return undefined;
        let vivo = true;
        api.get('/admin/loan-requests').then((r) => { if (vivo) setN(Number(r.data?.total) || 0); }).catch(() => { /* sin número: el menú sigue igual */ });
        return () => { vivo = false; };
    }, [activo, enPantalla]);
    return n;
}
