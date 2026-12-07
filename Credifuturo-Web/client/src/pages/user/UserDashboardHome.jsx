import React, { useState, useEffect } from 'react';
import api from '../../config/api';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { PiggyBank, CreditCard, DollarSign, User, Activity, Wallet } from 'lucide-react';
import { useUi } from '../../context/UiContext';
import { Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, LabelList } from 'recharts';
import { TrendingUp, ShieldCheck, ActivitySquare, AlertCircle } from 'lucide-react';
import { COLOR_CONCEPTO, ticksBonitos, tendenciaMismoCorte, textoCorte, acumuladoMensual } from '../../utils/graficos';
import AhorroAcumulado from '../../components/user/AhorroAcumulado';
import { hoyISO } from '../../utils/fechas';

const pesos = (v) => `$${Math.round(Number(v) || 0).toLocaleString('es-CO')}`;

const StatCard = ({ title, value, description, icon: Icon, color, isDark = false, textColor }) => (
    <Card className="transition-all duration-200 overflow-hidden relative">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 relative z-10">
            <CardTitle className={`text-sm font-medium ${isDark ? 'text-white/90' : 'text-gray-500'}`}>{title}</CardTitle>
            <Icon className={`h-4 w-4 ${color}`} />
        </CardHeader>
        <CardContent className="relative z-10">
            <div className={`text-2xl font-bold ${textColor || (isDark ? 'text-white' : 'text-gray-900')}`}>{value}</div>
            <p className={`text-xs mt-1 ${isDark ? 'text-white/80' : 'text-gray-500'}`}>{description}</p>
        </CardContent>
    </Card>
);

const BusinessIntelligenceDashboard = ({ balance, savingsData, tendencia }) => {
    if (!balance || !savingsData) return null;

    const totalSavings = Number(balance.totalSavings || 0);
    const debt = Number(balance.debt || 0);
    // Ahorro neto de deuda: lo que le quedaría al socio si pagara todo lo que debe con lo que ahorró. Sumar ahorro y deuda
    // (el «volumen») no responde ninguna pregunta: la deuda del socio no es parte de su capital.
    const ahorroNeto = totalSavings - debt;

    // Datos del gráfico anual: el año en curso se rotula «(a hoy)» porque su barra es parcial, y las marcas del eje salen redondas.
    const anioHoy = String(new Date().getFullYear());
    savingsData = savingsData.map((d) => ({ ...d, etiqueta: d.year === anioHoy ? `${d.year} (a hoy)` : d.year, parcial: d.year === anioHoy }));
    const ticksAhorro = ticksBonitos(Math.max(0, ...savingsData.map((d) => d.ahorros)));

    // Ahorro frente a deuda, en la MISMA escala que parte de cero: dos barras que se pueden comparar a simple vista.
    const comparacion = [
        { name: 'Tu ahorro', value: totalSavings, color: COLOR_CONCEPTO.ahorro.hex },
        { name: 'Tu deuda', value: debt, color: COLOR_CONCEPTO.prestamo.hex },
    ];
    const { ticks: ticksComparacion, tope: topeComparacion } = ticksBonitos(Math.max(totalSavings, debt));

    // Cálculos de Inteligencia de Negocios
    const solvencyRatio = debt === 0 ? 100 : ((totalSavings / debt) * 100);
    const isSolid = totalSavings >= debt;

    // Tendencia: lo ahorrado en el año en curso frente al MISMO TRAMO del año anterior. Comparar el año a medias con el
    // anterior completo medía el calendario: en agosto cualquiera aparecía con -40 %.
    let growthText = 'Sin datos suficientes';
    let growthIcon = <ActivitySquare className="h-5 w-5 text-gray-400" />;
    let growthColor = 'text-gray-600';
    let growthNota = 'Todavía no hay un año anterior con qué comparar';
    if (tendencia) {
        const tramo = textoCorte(hoyISO());
        if (tendencia.pct !== null) {
            const sube = tendencia.pct >= 0;
            growthText = `${sube ? '+' : ''}${tendencia.pct.toFixed(1).replace('.', ',')} %`;
            growthIcon = <TrendingUp className={`h-5 w-5 ${sube ? 'text-emerald-500' : 'text-red-500 rotate-180'}`} />;
            growthColor = sube ? 'text-emerald-600' : 'text-red-600';
            growthNota = `Ahorro mensual de ${tendencia.anioActual} frente al mismo tramo de ${tendencia.anioPrevio} (${tramo})`;
        } else if (tendencia.actual > 0) {
            growthText = 'Primer año de ahorro';
            growthIcon = <TrendingUp className="h-5 w-5 text-emerald-500" />;
            growthNota = `Aún no hay ahorro de ${tendencia.anioPrevio} en el mismo tramo para comparar`;
        }
    }

    const TooltipComparacion = ({ active, payload }) => {
        if (!active || !payload?.length) return null;
        const d = payload[0].payload;
        return (
            <div className="bg-white p-3 border border-gray-200 shadow-lg rounded-lg">
                <p className="text-sm font-bold text-gray-800 mb-1">{d.name}</p>
                <p className="text-sm text-gray-900 tabular-nums"><span className="font-bold" style={{ color: d.color }}>{pesos(d.value)}</span></p>
            </div>
        );
    };

    const CustomBarTooltip = ({ active, payload, label }) => {
        if (active && payload && payload.length) {
            return (
                <div className="bg-white p-3 border border-gray-200 shadow-lg rounded-lg">
                    <p className="text-sm font-bold text-gray-800 mb-1">Año {label}</p>
                    {payload[0].payload.parcial && <p className="text-[11px] text-gray-500 mb-1">Año en curso, hasta hoy</p>}
                    <p className="text-sm text-gray-900 tabular-nums">
                        Ahorrado: <span className="font-bold text-emerald-600">${Number(payload[0].value).toLocaleString('es-CO')}</span>
                    </p>
                </div>
            );
        }
        return null;
    };

    return (
        <Card className="mt-8 overflow-hidden bg-gradient-to-br from-white to-gray-50/50 shadow-md">
            <CardHeader className="border-b border-gray-100 bg-white/50 pb-4">
                <CardTitle className="text-xl flex items-center gap-2 text-gray-900">
                    <ActivitySquare className="h-5 w-5 text-brand-primary" />
                    Análisis Financiero Inteligente
                </CardTitle>
                <p className="text-sm text-gray-500 mt-1">Métricas clave y comportamiento histórico de tu portafolio</p>
            </CardHeader>
            <CardContent className="p-0">
                {/* Insights Row */}
                <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-gray-100 border-b border-gray-100 bg-white">
                    <div className="p-5 flex items-start gap-4">
                        <div className="bg-emerald-50 p-2.5 rounded-lg flex-shrink-0">
                            <DollarSign className="h-6 w-6 text-emerald-600" />
                        </div>
                        <div className="w-full">
                            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Tu ahorro neto de deuda</p>
                            <p className={`text-2xl font-bold tabular-nums ${ahorroNeto < 0 ? 'text-red-600' : 'text-gray-900'}`}>{ahorroNeto < 0 ? '−' : ''}{pesos(Math.abs(ahorroNeto))}</p>
                            <div className="mt-2 space-y-1.5 border-t border-emerald-100 pt-2 w-full pr-4">
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-gray-600 flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: COLOR_CONCEPTO.ahorro.hex }}></span>
                                        Tu ahorro
                                    </span>
                                    <span className={`font-semibold tabular-nums ${COLOR_CONCEPTO.ahorro.texto}`}>{pesos(totalSavings)}</span>
                                </div>
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-gray-600 flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: COLOR_CONCEPTO.prestamo.hex }}></span>
                                        Lo que debes
                                    </span>
                                    <span className={`font-semibold tabular-nums ${COLOR_CONCEPTO.prestamo.texto}`}>{pesos(debt)}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="p-5 flex items-start gap-4">
                        <div className={`p-2.5 rounded-lg flex-shrink-0 ${isSolid ? 'bg-blue-50' : 'bg-amber-50'}`}>
                            {isSolid ? <ShieldCheck className="h-6 w-6 text-blue-600" /> : <AlertCircle className="h-6 w-6 text-amber-600" />}
                        </div>
                        <div>
                            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Índice de Solidez</p>
                            <p className="text-2xl font-bold text-gray-900 tabular-nums">{solvencyRatio > 999 ? '>999' : solvencyRatio.toFixed(1).replace('.', ',')}<span className="text-lg text-gray-500 ml-0.5">%</span></p>
                            <p className="text-xs text-gray-500 mt-1">{isSolid ? 'Cobertura total de deuda' : 'Deuda supera el ahorro'}</p>
                        </div>
                    </div>
                    <div className="p-5 flex items-start gap-4">
                        <div className="bg-gray-50 p-2.5 rounded-lg flex-shrink-0">
                            {growthIcon}
                        </div>
                        <div>
                            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Tendencia de Ahorro</p>
                            <p className={`text-xl font-bold ${growthColor}`}>{growthText}</p>
                            <p className="text-xs text-gray-500 mt-1.5 leading-snug">{growthNota}</p>
                        </div>
                    </div>
                </div>

                {/* Charts Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-gray-100">
                    
                    {/* Left Chart: ahorro frente a deuda — dos barras en la misma escala, desde cero */}
                    <div className="p-6">
                        <h3 className="text-sm font-semibold text-gray-700 text-center">Tu ahorro frente a tu deuda</h3>
                        <p className="text-[11px] text-gray-500 text-center mb-4">$ COP · lo que tienes ahorrado y lo que aún debes</p>
                        {totalSavings === 0 && debt === 0 ? (
                            <div className="h-[220px] flex items-center justify-center text-gray-400 text-sm">Sin datos financieros para graficar</div>
                        ) : (
                            <>
                                <div className="h-[170px] w-full" role="img" aria-label={`Tu ahorro ${pesos(totalSavings)}; tu deuda ${pesos(debt)}`}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={comparacion} layout="vertical" margin={{ top: 5, right: 90, left: 10, bottom: 0 }}>
                                            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e5e7eb" />
                                            <XAxis type="number" domain={[0, topeComparacion]} ticks={ticksComparacion} axisLine={false} tickLine={false}
                                                tick={{ fill: '#9ca3af', fontSize: 11 }}
                                                tickFormatter={(v) => v === 0 ? '$0' : v >= 1000000 ? `$${+(v / 1000000).toFixed(1)}M`.replace('.', ',') : `$${Math.round(v / 1000)}k`} />
                                            <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={84} tick={{ fill: "#374151", fontSize: 12, fontWeight: 600 }} />
                                            <Tooltip content={<TooltipComparacion />} cursor={{ fill: 'rgba(148,163,184,0.08)' }} />
                                            <Bar dataKey="value" radius={[0, 6, 6, 0]} maxBarSize={34} animationDuration={900}>
                                                {comparacion.map((d) => <Cell key={d.name} fill={d.color} />)}
                                                <LabelList dataKey="value" position="right" formatter={pesos} style={{ fill: '#374151', fontSize: 12, fontWeight: 700 }} />
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                                <p className="text-xs text-gray-600 text-center mt-3">
                                    {debt === 0
                                        ? 'No tienes deuda con el fondo: todo tu ahorro está libre.'
                                        : isSolid
                                            ? `Por cada $1 que debes tienes ${(totalSavings / debt).toFixed(1).replace('.', ',')} ahorrados.`
                                            : `Tu deuda supera tu ahorro en ${pesos(debt - totalSavings)}.`}
                                </p>
                            </>
                        )}
                    </div>

                    {/* Right Chart: Histórico de Ahorro */}
                    <div className="p-6">
                        <h3 className="text-sm font-semibold text-gray-700 text-center">Evolución de Ahorros por Año</h3>
                        <p className="text-[11px] text-gray-500 text-center mb-4">$ COP · por año de pago; el año en curso va hasta hoy</p>
                        {savingsData.length === 0 ? (
                            <div className="h-[260px] flex items-center justify-center text-gray-400 text-sm">Sin historial de ahorros</div>
                        ) : (
                            <div className="h-[260px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={savingsData} margin={{ top: 25, right: 10, left: 0, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="barGradBI" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="0%" stopColor="#10b981" />
                                                <stop offset="100%" stopColor="#059669" />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                                        <XAxis dataKey="etiqueta" axisLine={false} tickLine={false} tick={{ fill: '#6b7280', fontSize: 11, fontWeight: 600 }} dy={6} />
                                        <YAxis
                                            axisLine={false}
                                            tickLine={false}
                                            width={48}
                                            domain={[0, ticksAhorro.tope]}
                                            ticks={ticksAhorro.ticks}
                                            tick={{ fill: '#9ca3af', fontSize: 11 }}
                                            tickFormatter={(v) => v === 0 ? '$0' : v >= 1000000 ? `$${+(v / 1000000).toFixed(1)}M`.replace('.', ',') : `$${Math.round(v / 1000)}k`}
                                        />
                                        <Tooltip content={<CustomBarTooltip />} cursor={{ fill: 'rgba(16, 185, 129, 0.05)' }} />
                                        <Bar dataKey="ahorros" fill="url(#barGradBI)" radius={[6, 6, 0, 0]} maxBarSize={45} animationDuration={1500} animationEasing="ease-out">
                                            <LabelList dataKey="ahorros" position="top" style={{ fill: '#374151', fontSize: 10, fontWeight: 700 }} formatter={(v) => `$${Number(v).toLocaleString('es-CO')}`} offset={8} />
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
};

const UserDashboardHome = () => {
    const { toast } = useUi();
    const [profile, setProfile] = useState(null);
    const [balance, setBalance] = useState({ balance: 0, debt: 0, totalSavings: 0 });
    const [savingsData, setSavingsData] = useState([]);
    const [detailedSavings, setDetailedSavings] = useState({ mensuales: 0, aportes: 0 });
    const [tendencia, setTendencia] = useState(null);
    const [acumulado, setAcumulado] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchData = async () => {
            try {
                const [profileRes, balanceRes, savingsRes, initContribRes] = await Promise.all([
                    api.get('/admin/my/profile'),
                    api.get('/admin/my/balance'),
                    api.get('/admin/my/savings'),
                    api.get('/admin/my/initial-contributions')
                ]);
                setProfile(profileRes.data);
                setBalance(balanceRes.data);

                const savingsArr = savingsRes.data?.data || [];
                const contribArr = initContribRes.data?.data || [];
                
                const mensuales = savingsArr.reduce((sum, item) => sum + parseFloat(item.amount || 0), 0);
                const aportes = contribArr.reduce((sum, item) => sum + parseFloat(item.amount || 0), 0);
                setDetailedSavings({ mensuales, aportes });

                const allSavings = [...savingsArr, ...contribArr];
                
                const savingsByYear = allSavings.reduce((acc, curr) => {
                    const year = curr.date ? new Date(curr.date).getFullYear() : 'Desconocido';
                    if (!acc[year]) acc[year] = 0;
                    acc[year] += parseFloat(curr.amount || 0);
                    return acc;
                }, {});

                const chartData = Object.keys(savingsByYear)
                    .filter(year => year !== 'Desconocido' && !isNaN(year))
                    .sort()
                    .map(year => ({
                        year: year.toString(),
                        ahorros: savingsByYear[year]
                    }));
                
                setSavingsData(chartData);
                // Solo el ahorro mensual: el aporte inicial se paga una vez y haría saltar la comparación.
                // Línea de ahorro acumulado: TODAS las filas del socio (aportes iniciales incluidos), la misma base del «Total Ahorrado».
                setAcumulado(acumuladoMensual(allSavings.map((r) => ({ date: r.date, amount: r.amount })), hoyISO()));
                setTendencia(tendenciaMismoCorte(savingsArr.map((r) => ({ date: r.date, amount: r.amount })), hoyISO()));

            } catch (err) {
                console.error('Error fetching dashboard data:', err);
                toast.error('Error al cargar la información del panel.');
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, [toast]);

    if (loading) {
        return (
            <div className="space-y-6">
                <div className="h-8 w-64 bg-gray-200 rounded animate-pulse mb-2" />
                <div className="grid gap-4 md:grid-cols-3">
                    {[1, 2, 3].map(i => <div key={i} className="h-32 bg-gray-100 rounded-xl animate-pulse" />)}
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-3xl font-bold text-gray-900">Bienvenido, {profile?.name}</h1>
                <p className="text-gray-500 mt-1">Aquí puedes consultar el estado de tus cuentas e historial.</p>
            </div>

            <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
                <StatCard
                    title="Ahorro Mensual"
                    value={`$${Number(detailedSavings.mensuales).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
                    description="Suma ahorros regulares"
                    icon={PiggyBank}
                    color="text-emerald-500"
                />
                <StatCard
                    title="Aportes Totales"
                    value={`$${Number(detailedSavings.aportes).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
                    description="Suma aportes iniciales"
                    icon={Wallet}
                    color="text-amber-500"
                />
                <StatCard
                    title="Ahorro Total"
                    value={`$${Number(balance.totalSavings || 0).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
                    description="Ahorro + Aportes"
                    icon={DollarSign}
                    color="text-brand-primary"
                />
                <StatCard
                    title="Cartera Activa"
                    value={`$${Number(balance.debt || 0).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
                    description="Suma cuotas pendientes"
                    icon={CreditCard}
                    color="text-blue-600"
                />
                <StatCard
                    title="Estado Cuenta"
                    value={profile?.estatus || 'Activo'}
                    description={`Desde ${profile?.fechaIngreso || 'N/A'}`}
                    icon={Activity}
                    color="text-purple-500"
                />
            </div>

            <Card className="mt-8">
                <CardHeader>
                    <CardTitle className="text-xl flex items-center gap-2">
                        <User className="h-5 w-5 text-brand-primary" />
                        Detalle de Perfil
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-3">
                            <div>
                                <p className="text-sm text-gray-500">Nombre Completo</p>
                                <p className="font-medium text-gray-900">{profile?.name} {profile?.surname1} {profile?.surname2}</p>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500">Cédula</p>
                                <p className="font-medium text-gray-900">{profile?.cedula}</p>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500">Correo Electrónico</p>
                                <p className="font-medium text-gray-900">{profile?.email}</p>
                            </div>
                        </div>
                        <div className="space-y-3">
                            <div>
                                <p className="text-sm text-gray-500">Código de Socio</p>
                                <p className="font-medium text-gray-900">{profile?.customerId}</p>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500">País / Ciudad</p>
                                <p className="font-medium text-gray-900">{profile?.pais} - {profile?.ciudad}</p>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500">Tipo Cliente</p>
                                <p className="font-medium text-gray-900">{profile?.tipoCliente}</p>
                            </div>
                        </div>
                    </div>
                </CardContent>
            </Card>

            <AhorroAcumulado acumulado={acumulado} />

            <BusinessIntelligenceDashboard balance={balance} savingsData={savingsData} tendencia={tendencia} />
        </div>
    );
};

export default UserDashboardHome;
