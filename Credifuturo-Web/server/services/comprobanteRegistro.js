/**
 * Soporte de registro: el comprobante que le llega al gerente por correo cada vez
 * que se registra un ahorro, un aporte o un préstamo. Se arma en HTML (el cuerpo
 * del correo) y en PDF (adjunto), con los mismos datos.
 *
 * Todo es puro: recibe los registros ya guardados y devuelve texto o un Buffer.
 * El PDF se escribe a mano (una página, Helvetica) para no sumar dependencias.
 *
 *     datos = datosDeAhorro(saving, client, { registradoPor })
 *     datos = datosDePrestamo(loan, client, { schedule, refinanciacion, registradoPor })
 *     htmlComprobante(datos) · pdfComprobante(datos) · asuntoComprobante(datos)
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
    'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ── Formatos ────────────────────────────────────────────────────────────────

function pesos(valor) {
    const n = Math.round(Number(valor) || 0);
    const miles = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${n < 0 ? '-' : ''}$${miles}`;
}

/** 'YYYY-MM-DD' (o Date) → «15 de diciembre de 2026», sin correr el día por zona horaria. */
function fechaLarga(valor) {
    if (!valor) return '';
    const texto = valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor).slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    if (!m) return String(valor);
    return `${parseInt(m[3], 10)} de ${MESES[parseInt(m[2], 10) - 1]} de ${m[1]}`;
}

/** Momento del registro en hora de Colombia: «15 de diciembre de 2026, 10:32». */
function momentoColombia(fecha) {
    const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(fecha).map((p) => [p.type, p.value]));
    return `${fechaLarga(`${partes.year}-${partes.month}-${partes.day}`)}, ${partes.hour}:${partes.minute}`;
}

function porcentaje(fraccion) {
    const n = Number(fraccion);
    if (!Number.isFinite(n)) return '';
    const valor = Math.round(n * 100 * 100) / 100;
    return `${String(valor).replace('.', ',')}% mensual`;
}

const nombreSocio = (client) => {
    if (!client) return '';
    return [client.name, client.surname1, client.surname2].filter(Boolean).join(' ').trim();
};

const conValor = (filas) => filas.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');

// ── Datos de cada tipo de registro ──────────────────────────────────────────

function datosDeAhorro(saving, client, { registradoPor = null, ahora = new Date() } = {}) {
    const s = saving && typeof saving.toJSON === 'function' ? saving.toJSON() : (saving || {});
    const monto = Number(s.amount || 0);
    const tipo = s.type === 'Aporte Inicial' ? 'Aporte' : (monto < 0 ? 'Movimiento de ahorro' : 'Ahorro');
    const cuota = s.mesAbonado ? `${MESES[Number(s.mesAbonado) - 1] || s.mesAbonado} de ${s.anioAbonado || s.year || ''}`.trim() : '';
    const penalizado = s.penalizacion === 'SI' && Number(s.valorAPenalizar || 0) > 0;
    return {
        tipo,
        numero: s.externalId || (s.id != null ? `#${s.id}` : ''),
        socio: nombreSocio(client),
        cedula: client && client.cedula,
        fecha: s.date,
        montoEtiqueta: monto < 0 ? 'Valor que sale del ahorro' : 'Valor registrado',
        monto,
        filas: conValor([
            ['Concepto', s.status],
            ['Fecha de pago', fechaLarga(s.date)],
            ['Cuota de', tipo === 'Aporte' ? '' : cuota],
            ['Valor ahorrado', Number(s.valorAhorrado) !== monto && s.valorAhorrado != null ? pesos(s.valorAhorrado) : ''],
            ['Penalización', penalizado ? `${pesos(s.valorAPenalizar)} por ${s.diasPenalizacion || 0} día(s) de mora` : ''],
            ['Banco', s.banco],
            ['N.º de transacción', s.numeroTransaccion],
        ]),
        observaciones: s.observaciones || '',
        registradoPor,
        registradoEn: ahora,
    };
}

function datosDePrestamo(loan, client, { schedule = [], refinanciacion = null, registradoPor = null, ahora = new Date() } = {}) {
    const l = loan && typeof loan.toJSON === 'function' ? loan.toJSON() : (loan || {});
    const primera = schedule && schedule[0];
    const neto = refinanciacion && Number.isFinite(Number(refinanciacion.netoEntregado)) ? Number(refinanciacion.netoEntregado) : null;
    return {
        tipo: 'Préstamo',
        numero: l.idVm || (l.id != null ? `#${l.id}` : ''),
        socio: nombreSocio(client),
        cedula: client && client.cedula,
        fecha: l.fechaPrestamo,
        montoEtiqueta: 'Valor prestado',
        monto: Number(l.valorPrestado || 0),
        filas: conValor([
            ['Fecha del préstamo', fechaLarga(l.fechaPrestamo)],
            ['Plazo', l.cuotas ? `${l.cuotas} cuota(s) mensuales` : ''],
            ['Interés', l.interesMensual != null ? porcentaje(l.interesMensual) : ''],
            ['Primera cuota', primera ? `${pesos(primera.valorCuotaVariable)}, hasta el ${fechaLarga(primera.fechaPagoMax)}` : ''],
            ['Retanqueo', neto === null ? '' : (neto >= 0 ? `Neto entregado al socio: ${pesos(neto)}` : `El socio debe consignar ${pesos(Math.abs(neto))}`)],
            ['Banco', l.banco],
            ['N.º de transacción', l.numeroTransaccion],
            ['Cuenta de ahorros', l.cuentaAhorros],
        ]),
        observaciones: l.observaciones || '',
        registradoPor,
        registradoEn: ahora,
    };
}

// ── Correo ──────────────────────────────────────────────────────────────────

const escaparHtml = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const sinTildes = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

function asuntoComprobante(d) {
    return `[Credifuturo] Soporte de ${d.tipo.toLowerCase()} ${d.numero} · ${d.socio || 'socio'} · ${pesos(d.monto)}`;
}

function nombreArchivoComprobante(d) {
    const parte = (s) => sinTildes(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `soporte-${parte(d.tipo)}-${parte(d.numero) || 'registro'}.pdf`;
}

function pieComprobante(d) {
    const quien = d.registradoPor ? `Registrado por ${d.registradoPor}` : 'Registrado';
    return `${quien} el ${momentoColombia(d.registradoEn || new Date())} (hora de Colombia).`;
}

function htmlComprobante(d) {
    const filas = [['Socio', d.socio], ['Cédula', d.cedula], ...d.filas].filter(([, v]) => v);
    const celdas = filas.map(([k, v]) => `
                        <tr>
                            <td style="padding:9px 0;border-bottom:1px solid #f3f4f6;color:#6b7280;width:150px;vertical-align:top;">${escaparHtml(k)}</td>
                            <td style="padding:9px 0;border-bottom:1px solid #f3f4f6;color:#111827;font-weight:600;">${escaparHtml(v)}</td>
                        </tr>`).join('');
    const obs = d.observaciones ? `
                    <div style="margin-top:18px;padding:12px 14px;background:#f9fafb;border-radius:6px;border-left:4px solid #d1d5db;">
                        <p style="margin:0 0 4px;font-size:12px;color:#6b7280;font-weight:600;">Observaciones</p>
                        <p style="margin:0;font-size:13px;color:#374151;line-height:1.5;white-space:pre-wrap;">${escaparHtml(d.observaciones)}</p>
                    </div>` : '';
    return `
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
                <div style="background:#166534;padding:22px 26px;border-bottom:4px solid #fbbf24;">
                    <p style="margin:0 0 6px;color:#fbbf24;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Soporte de registro</p>
                    <h2 style="margin:0;color:#ffffff;font-size:22px;">${escaparHtml(d.tipo)} ${escaparHtml(d.numero)}</h2>
                    <p style="margin:4px 0 0;color:#bbf7d0;font-size:13px;">Fondo Familiar Credifuturo</p>
                </div>
                <div style="padding:24px 26px;">
                    <div style="padding:14px 16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;margin-bottom:18px;">
                        <p style="margin:0;color:#166534;font-size:12px;font-weight:600;">${escaparHtml(d.montoEtiqueta)}</p>
                        <p style="margin:4px 0 0;color:#052e16;font-size:28px;font-weight:700;">${escaparHtml(pesos(d.monto))}</p>
                    </div>
                    <table style="width:100%;border-collapse:collapse;font-size:14px;">${celdas}
                    </table>${obs}
                </div>
                <div style="padding:12px 26px;background:#f9fafb;border-top:1px solid #f3f4f6;font-size:12px;color:#6b7280;">
                    ${escaparHtml(pieComprobante(d))} El PDF adjunto es este mismo soporte.
                </div>
            </div>`;
}

// ── PDF ─────────────────────────────────────────────────────────────────────

// Helvetica con WinAnsiEncoding: las tildes y la ñ caben en Latin-1. Lo demás se
// cambia por su equivalente simple para que el PDF nunca muestre basura.
const REEMPLAZOS = { '—': '-', '–': '-', '−': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '…': '...', '•': '-', '→': '->', '·': '·', '×': 'x' };

function textoPdf(s) {
    let out = '';
    for (const ch of String(s == null ? '' : s)) {
        const r = REEMPLAZOS[ch];
        const c = r !== undefined ? r : ch;
        for (const x of c) {
            const code = x.codePointAt(0);
            if (code === 10 || code === 13 || code === 9) out += ' ';
            else if (code < 32 || (code >= 127 && code < 160)) continue;
            else if (code > 255) out += '?';
            else out += x;
        }
    }
    return out.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function partirLineas(texto, maxCaracteres) {
    const lineas = [];
    for (const parrafo of String(texto || '').split(/\r?\n/)) {
        let actual = '';
        for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
            if (!actual) actual = palabra;
            else if ((actual + ' ' + palabra).length <= maxCaracteres) actual += ' ' + palabra;
            else { lineas.push(actual); actual = palabra; }
            while (actual.length > maxCaracteres) { lineas.push(actual.slice(0, maxCaracteres)); actual = actual.slice(maxCaracteres); }
        }
        if (actual) lineas.push(actual);
    }
    return lineas;
}

const color = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(' ');
};

function pdfComprobante(d) {
    const ops = [];
    const rect = (x, y, w, h, hex) => ops.push(`${color(hex)} rg ${x} ${y} ${w} ${h} re f`);
    const linea = (x1, y1, x2, y2, hex) => ops.push(`${color(hex)} RG 0.8 w ${x1} ${y1} m ${x2} ${y2} l S`);
    const texto = (x, y, s, { tam = 11, negrita = false, hex = '#111827' } = {}) =>
        ops.push(`BT /${negrita ? 'F2' : 'F1'} ${tam} Tf ${color(hex)} rg ${x} ${y} Td (${textoPdf(s)}) Tj ET`);

    // Encabezado
    rect(0, 692, 612, 100, '#166534');
    rect(0, 688, 612, 4, '#fbbf24');
    texto(50, 762, 'SOPORTE DE REGISTRO', { tam: 9, negrita: true, hex: '#fbbf24' });
    texto(50, 734, `${d.tipo} ${d.numero}`, { tam: 22, negrita: true, hex: '#ffffff' });
    texto(50, 712, 'Fondo Familiar Credifuturo', { tam: 11, hex: '#bbf7d0' });

    // Valor
    rect(50, 606, 512, 62, '#f0fdf4');
    ops.push(`${color('#bbf7d0')} RG 0.8 w 50 606 512 62 re S`);
    texto(66, 646, d.montoEtiqueta, { tam: 10, negrita: true, hex: '#166534' });
    texto(66, 618, pesos(d.monto), { tam: 24, negrita: true, hex: '#052e16' });

    // Filas
    let y = 576;
    const filas = [['Socio', d.socio], ['Cédula', d.cedula], ...d.filas].filter(([, v]) => v);
    for (const [k, v] of filas) {
        const partes = partirLineas(v, 58);
        texto(50, y, k, { tam: 10, hex: '#6b7280' });
        partes.forEach((p, i) => texto(200, y - i * 14, p, { tam: 11, negrita: true, hex: '#111827' }));
        y -= 14 * (partes.length - 1) + 10;
        linea(50, y, 562, y, '#e5e7eb');
        y -= 16;
    }

    // Observaciones
    if (d.observaciones) {
        y -= 6;
        texto(50, y, 'Observaciones', { tam: 10, negrita: true, hex: '#6b7280' });
        y -= 15;
        const lineas = partirLineas(d.observaciones, 95);
        const caben = Math.max(1, Math.floor((y - 90) / 13) + 1);
        const visibles = lineas.length > caben ? [...lineas.slice(0, caben - 1), `${lineas[caben - 1].slice(0, 90)}...`] : lineas;
        for (const l of visibles) { texto(50, y, l, { tam: 9.5, hex: '#374151' }); y -= 13; }
    }

    // Pie
    linea(50, 64, 562, 64, '#e5e7eb');
    texto(50, 48, pieComprobante(d), { tam: 9, hex: '#6b7280' });
    texto(50, 35, 'Soporte generado automáticamente por el sistema Credifuturo.', { tam: 9, hex: '#9ca3af' });

    const contenido = ops.join('\n');
    const objetos = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
        `<< /Length ${Buffer.byteLength(contenido, 'latin1')} >>\nstream\n${contenido}\nendstream`,
        `<< /Title (${textoPdf(`Soporte de ${d.tipo.toLowerCase()} ${d.numero}`)}) /Producer (Credifuturo) >>`,
    ];
    let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const offsets = [];
    objetos.forEach((o, i) => {
        offsets.push(Buffer.byteLength(pdf, 'latin1'));
        pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = Buffer.byteLength(pdf, 'latin1');
    pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
    pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(pdf, 'latin1');
}

module.exports = {
    pesos,
    fechaLarga,
    momentoColombia,
    datosDeAhorro,
    datosDePrestamo,
    asuntoComprobante,
    nombreArchivoComprobante,
    htmlComprobante,
    pdfComprobante,
    textoPdf,
    partirLineas,
};
