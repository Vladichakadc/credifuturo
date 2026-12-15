import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../config/api';
import { REGLAS_CLAVE, validarClave } from '../utils/politicaClave';
import logo from '../assets/logo.jpg';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '../components/ui/Card';
import { Input, Label } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Lock, Fingerprint, AlertCircle, X, Eye, EyeOff, ShieldCheck, PiggyBank, HandCoins, ScrollText, Mail, KeyRound } from 'lucide-react';

const VALUE_PROPS = [
    { icon: PiggyBank, text: 'Ahorro mensual con rendimiento real, no solo dinero guardado' },
    { icon: HandCoins, text: 'Préstamos entre socios a tasas justas, decididas en comité' },
    { icon: ScrollText, text: 'Estatutos, resoluciones y tu estado de cuenta, siempre a la vista' },
];

const Login = ({ setUser }) => {
    const [cedula, setCedula] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const navigate = useNavigate();

    // Recuperar la clave: 'cedula' → se pide el código · 'codigo' → código + clave nueva ·
    // 'admin' → la solicitud quedó con el administrador (sin correo o el código no llegó).
    const [showForgot, setShowForgot] = useState(false);
    const [forgotStep, setForgotStep] = useState('cedula');
    const [forgotCedula, setForgotCedula] = useState('');
    const [forgotCode, setForgotCode] = useState('');
    const [forgotPwd, setForgotPwd] = useState('');
    const [forgotPwd2, setForgotPwd2] = useState('');
    const [showForgotPwd, setShowForgotPwd] = useState(false);
    const [forgotLoading, setForgotLoading] = useState(false);
    const [forgotMsg, setForgotMsg] = useState('');
    const [forgotError, setForgotError] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);
        try {
            const res = await api.post('/auth/login', { cedula: cedula.trim(), password });
            localStorage.setItem('token', res.data.token);
            localStorage.setItem('user', JSON.stringify(res.data.user));
            setUser(res.data.user);
            if (res.data.mustChangePassword) {
                navigate('/change-password');
            } else if (res.data.role === 'admin') {
                navigate('/admin');
            } else {
                navigate('/dashboard');
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Credenciales invalidas. Verifique su cedula y contrasena.');
        } finally {
            setIsLoading(false);
        }
    };

    const entrar = (data) => {
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        setUser(data.user);
        navigate(data.role === 'admin' ? '/admin' : '/dashboard');
    };

    const openForgot = () => {
        setForgotCedula(cedula.trim());
        setShowForgot(true);
    };

    const pedirCodigo = async (e) => {
        if (e) e.preventDefault();
        setForgotError('');
        if (!forgotCedula.trim()) { setForgotError('Ingrese su cédula.'); return; }
        setForgotLoading(true);
        try {
            const res = await api.post('/auth/forgot/start', { cedula: forgotCedula.trim() });
            setForgotMsg(res.data.message || 'Si la cédula está registrada, le enviamos un código a su correo.');
            setForgotCode('');
            setForgotStep('codigo');
        } catch (err) {
            setForgotError(err.response?.data?.message || 'No se pudo enviar el código. Intente de nuevo.');
        } finally {
            setForgotLoading(false);
        }
    };

    const cambiarConCodigo = async (e) => {
        e.preventDefault();
        setForgotError('');
        const codigo = forgotCode.replace(/\D/g, '');
        if (codigo.length !== 6) { setForgotError('El código tiene 6 números.'); return; }
        const errorClave = validarClave(forgotPwd);
        if (errorClave) { setForgotError(errorClave); return; }
        if (forgotPwd !== forgotPwd2) { setForgotError('Las dos claves no coinciden.'); return; }
        setForgotLoading(true);
        try {
            const res = await api.post('/auth/forgot/verify', { cedula: forgotCedula.trim(), code: codigo, newPassword: forgotPwd });
            entrar(res.data);
        } catch (err) {
            setForgotError(err.response?.data?.message || 'No se pudo cambiar la clave. Intente de nuevo.');
        } finally {
            setForgotLoading(false);
        }
    };

    const avisarAdmin = async () => {
        setForgotError('');
        if (!forgotCedula.trim()) { setForgotError('Ingrese su cédula.'); return; }
        setForgotLoading(true);
        try {
            const res = await api.post('/auth/request-reset', { cedula: forgotCedula.trim() });
            setForgotMsg(res.data.message || 'Solicitud enviada al administrador.');
            setForgotStep('admin');
        } catch (err) {
            setForgotError(err.response?.data?.message || 'Error al enviar la solicitud.');
        } finally {
            setForgotLoading(false);
        }
    };

    const closeForgot = () => {
        setShowForgot(false);
        setForgotStep('cedula');
        setForgotCode(''); setForgotPwd(''); setForgotPwd2('');
        setForgotMsg(''); setForgotError('');
    };

    const campo = 'w-full border border-gray-300 rounded-lg px-3.5 py-3 text-sm h-12 focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary transition-all';
    const botonPrincipal = 'w-full bg-brand-primary hover:bg-brand-dark disabled:opacity-60 text-white text-sm font-semibold h-12 rounded-lg transition-colors';
    const enlace = 'text-xs text-brand-primary hover:text-brand-dark underline underline-offset-2 font-medium disabled:opacity-60';

    return (
        <div className="min-h-[100dvh] lg:grid lg:grid-cols-2 bg-white">

            {/* ── Panel izquierdo: identidad del fondo (oculto en mobile) ── */}
            <div
                className="hidden lg:flex lg:flex-col relative overflow-hidden px-14 py-14"
                style={{ background: 'linear-gradient(160deg, #052e16 0%, #166534 58%, #14532d 100%)' }}
            >
                {/* Decorativo: blobs + grid, igual identidad visual del resto de la app */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                    <div
                        className="absolute -top-40 -right-24 w-[520px] h-[520px] rounded-full"
                        style={{ background: 'radial-gradient(circle, rgb(251 191 36 / 0.10), transparent 65%)' }}
                    />
                    <div
                        className="absolute -bottom-40 -left-24 w-[460px] h-[460px] rounded-full"
                        style={{ background: 'radial-gradient(circle, rgb(132 204 22 / 0.08), transparent 65%)' }}
                    />
                    <div
                        className="absolute inset-0 opacity-[0.04]"
                        style={{
                            backgroundImage: 'linear-gradient(rgb(255 255 255) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255) 1px, transparent 1px)',
                            backgroundSize: '48px 48px'
                        }}
                    />
                </div>

                {/* Bloque de contenido centrado como un conjunto en la mitad vertical del panel */}
                <div className="relative z-10 flex-1 flex flex-col justify-center">
                    <div className="flex flex-col items-center text-center">
                        <div className="w-56 h-56 bg-white rounded-3xl shadow-lg overflow-hidden flex-shrink-0">
                            <img
                                src={logo}
                                alt="Credifuturo"
                                className="w-full h-full object-contain"
                            />
                        </div>
                        <p className="text-white text-lg font-bold uppercase tracking-widest mt-4">Fondo Familiar</p>
                    </div>

                    <div className="max-w-md mx-auto mt-10 text-center">
                        <h1 className="text-white text-[34px] font-extrabold leading-[1.15] tracking-tight text-balance">
                            Fondo de ahorro y crédito familiar.
                        </h1>
                        <p className="text-white/60 text-[15px] mt-3 leading-relaxed">
                            Un solo lugar para ver tu ahorro, tus préstamos y las decisiones del fondo, con las cuentas siempre claras.
                        </p>

                        <ul className="mt-8 space-y-4 text-left">
                            {VALUE_PROPS.map(({ icon: Icon, text }) => (
                                <li key={text} className="flex items-start gap-3">
                                    <span className="mt-0.5 flex-shrink-0 w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
                                        <Icon className="h-4 w-4 text-brand-gold" />
                                    </span>
                                    <span className="text-white/75 text-sm leading-snug pt-1">{text}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                <p className="relative z-10 text-white/35 text-xs tracking-wide text-center">
                    Fondo Familiar Credifuturo &copy; {new Date().getFullYear()} &middot; constituido en 2024
                </p>
                <p className="relative z-10 text-white/25 text-[10px] tracking-wide text-center mt-1.5">
                    Hecho con IA: Claude y Antigravity
                </p>
            </div>

            {/* ── Panel derecho: formulario ── */}
            <div className="flex items-center justify-center px-4 py-10 sm:py-14 relative">
                {/* Fondo con leve textura de marca en mobile, donde no hay panel izquierdo */}
                <div className="lg:hidden absolute inset-0 pointer-events-none overflow-hidden">
                    <div
                        className="absolute -top-24 -right-24 w-72 h-72 rounded-full"
                        style={{ background: 'radial-gradient(circle, rgb(22 101 52 / 0.06), transparent 70%)' }}
                    />
                </div>

                <div className="w-full max-w-sm relative animate-scale-in">
                    {/* Encabezado de marca — solo visible en mobile, donde no hay panel izquierdo */}
                    <div className="lg:hidden flex flex-col items-center text-center mb-6">
                        <div className="w-40 h-40 bg-white rounded-3xl shadow-card ring-1 ring-gray-100 overflow-hidden mb-3">
                            <img
                                src={logo}
                                alt="Credifuturo"
                                className="w-full h-full object-contain"
                            />
                        </div>
                        <p className="text-gray-400 text-xs font-semibold uppercase tracking-widest">Fondo Familiar</p>
                    </div>

                    <Card className="border-0 shadow-2xl lg:shadow-card ring-1 ring-gray-900/5 overflow-hidden">
                        <div className="h-1 w-full hidden lg:block" style={{ background: 'linear-gradient(90deg, #052e16, #166534, #fbbf24)' }} />

                        <CardHeader className="items-start text-left pb-1 pt-7 px-7 space-y-1">
                            <CardTitle className="text-[22px] font-extrabold tracking-tight text-gray-900">
                                Bienvenido de nuevo
                            </CardTitle>
                            <p className="text-sm text-gray-500 font-normal">
                                Ingresa con tu cédula para ver tu cuenta.
                            </p>
                        </CardHeader>

                        <CardContent className="px-7 pt-6 pb-2">
                            <form onSubmit={handleSubmit} className="space-y-4">
                                {error && (
                                    <div className="flex items-start gap-2.5 p-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg">
                                        <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                                        <span>{error}</span>
                                    </div>
                                )}

                                <div className="space-y-1.5">
                                    <Label htmlFor="cedula">Cédula de identidad</Label>
                                    <div className="relative">
                                        <Fingerprint className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                                        <Input
                                            id="cedula"
                                            type="text"
                                            inputMode="numeric"
                                            autoComplete="username"
                                            placeholder="Ej: 12345678"
                                            className="pl-10 h-12 text-base"
                                            required
                                            value={cedula}
                                            onChange={(e) => setCedula(e.target.value)}
                                            disabled={isLoading}
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <Label htmlFor="password">Contraseña</Label>
                                    <div className="relative">
                                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                                        <Input
                                            id="password"
                                            type={showPassword ? 'text' : 'password'}
                                            placeholder="Ingresa tu contraseña"
                                            className="pl-10 pr-12 h-12 text-base"
                                            required
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            disabled={isLoading}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword((v) => !v)}
                                            disabled={isLoading}
                                            tabIndex={-1}
                                            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-600 rounded-md transition-colors disabled:opacity-50"
                                        >
                                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    </div>
                                </div>

                                <Button
                                    type="submit"
                                    className="w-full h-12 text-[15px] font-semibold mt-1 tracking-wide"
                                    size="lg"
                                    isLoading={isLoading}
                                >
                                    Iniciar sesión
                                </Button>
                            </form>
                        </CardContent>

                        <CardFooter className="flex flex-col items-center gap-3 border-t border-gray-100 pt-5 pb-7">
                            <div className="flex items-center gap-1.5 text-xs text-gray-400">
                                <ShieldCheck className="h-3.5 w-3.5 text-brand-primary/60" />
                                <span>Conexión segura y cifrada</span>
                            </div>
                            <p className="text-xs text-center text-gray-500">
                                ¿Olvidaste tu contraseña?{' '}
                                <button
                                    type="button"
                                    onClick={openForgot}
                                    className="text-brand-primary hover:text-brand-dark underline underline-offset-2 font-medium transition-colors"
                                >
                                    Recuperar mi clave
                                </button>
                            </p>
                        </CardFooter>
                    </Card>

                    <p className="lg:hidden text-center text-gray-300 text-[11px] mt-5 tracking-wide">
                        Fondo Familiar Credifuturo &copy; {new Date().getFullYear()}
                    </p>
                    <p className="lg:hidden text-center text-gray-300 text-[10px] mt-1 tracking-wide">
                        Hecho con IA: Claude y Antigravity
                    </p>
                </div>
            </div>

            {/* Modal recuperacion de contrasena */}
            {showForgot && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in"
                     style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[92dvh] overflow-y-auto p-6 relative animate-scale-in ring-1 ring-gray-900/5">
                        <button
                            onClick={closeForgot}
                            className="absolute top-4 right-4 p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>

                        <div className="flex flex-col items-center mb-5">
                            <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-100 flex items-center justify-center mb-3">
                                {forgotStep === 'codigo' ? <Mail className="w-5 h-5 text-amber-600" /> : <Lock className="w-5 h-5 text-amber-600" />}
                            </div>
                            <h2 className="text-base font-bold text-gray-900">Recuperar acceso</h2>
                            {forgotStep === 'cedula' && (
                                <p className="text-xs text-gray-500 text-center mt-1.5 leading-relaxed">
                                    Le enviamos un código a su correo para que cree una clave nueva, sin esperar al administrador.
                                </p>
                            )}
                        </div>

                        {forgotStep === 'admin' && (
                            <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-sm text-green-700 text-center">
                                <ShieldCheck className="h-6 w-6 text-green-500 mx-auto mb-2" />
                                {forgotMsg}
                                <button onClick={closeForgot} className="block text-xs text-green-800 underline mt-3 mx-auto hover:no-underline">
                                    Cerrar
                                </button>
                            </div>
                        )}

                        {forgotStep === 'cedula' && (
                            <form onSubmit={pedirCodigo} className="space-y-3">
                                <div>
                                    <label htmlFor="forgot-cedula" className="block text-sm font-medium text-gray-700 mb-1.5">
                                        Cédula
                                    </label>
                                    <input
                                        id="forgot-cedula"
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="username"
                                        value={forgotCedula}
                                        onChange={(e) => setForgotCedula(e.target.value)}
                                        placeholder="Ej: 12345678"
                                        className={campo}
                                        autoFocus
                                    />
                                </div>

                                {forgotError && <p className="text-xs text-red-600">{forgotError}</p>}

                                <button type="submit" disabled={forgotLoading} className={botonPrincipal}>
                                    {forgotLoading ? 'Enviando...' : 'Enviarme un código'}
                                </button>

                                <p className="text-xs text-gray-400 text-center pt-1 leading-relaxed">
                                    ¿No tiene correo registrado?{' '}
                                    <button type="button" onClick={avisarAdmin} disabled={forgotLoading} className={enlace}>
                                        Pedirle al administrador
                                    </button>
                                </p>
                            </form>
                        )}

                        {forgotStep === 'codigo' && (
                            <form onSubmit={cambiarConCodigo} className="space-y-3">
                                <p className="text-xs text-gray-600 bg-gray-50 border border-gray-100 rounded-lg p-3 leading-relaxed">
                                    {forgotMsg}
                                </p>
                                <div>
                                    <label htmlFor="forgot-code" className="block text-sm font-medium text-gray-700 mb-1.5">
                                        Código del correo
                                    </label>
                                    <input
                                        id="forgot-code"
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="one-time-code"
                                        maxLength={7}
                                        value={forgotCode}
                                        onChange={(e) => setForgotCode(e.target.value)}
                                        placeholder="6 números"
                                        className={`${campo} text-center tracking-[0.4em] font-semibold`}
                                        autoFocus
                                    />
                                </div>
                                <div>
                                    <label htmlFor="forgot-pwd" className="block text-sm font-medium text-gray-700 mb-1.5">
                                        Clave nueva
                                    </label>
                                    <div className="relative">
                                        <input
                                            id="forgot-pwd"
                                            type={showForgotPwd ? 'text' : 'password'}
                                            autoComplete="new-password"
                                            value={forgotPwd}
                                            onChange={(e) => setForgotPwd(e.target.value)}
                                            className={`${campo} pr-11`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowForgotPwd((v) => !v)}
                                            tabIndex={-1}
                                            aria-label={showForgotPwd ? 'Ocultar clave' : 'Mostrar clave'}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-gray-400 hover:text-gray-600 rounded-md"
                                        >
                                            {showForgotPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    </div>
                                    <ul className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-gray-500">
                                        {REGLAS_CLAVE.map((r) => (
                                            <li key={r.id} className={r.cumple(forgotPwd) ? 'text-green-600' : ''}>
                                                {r.cumple(forgotPwd) ? '✓' : '·'} {r.texto}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                <div>
                                    <label htmlFor="forgot-pwd2" className="block text-sm font-medium text-gray-700 mb-1.5">
                                        Repita la clave nueva
                                    </label>
                                    <input
                                        id="forgot-pwd2"
                                        type={showForgotPwd ? 'text' : 'password'}
                                        autoComplete="new-password"
                                        value={forgotPwd2}
                                        onChange={(e) => setForgotPwd2(e.target.value)}
                                        className={campo}
                                    />
                                </div>

                                {forgotError && <p className="text-xs text-red-600">{forgotError}</p>}

                                <button type="submit" disabled={forgotLoading} className={`${botonPrincipal} flex items-center justify-center gap-2`}>
                                    <KeyRound className="h-4 w-4" />
                                    {forgotLoading ? 'Guardando...' : 'Cambiar clave y entrar'}
                                </button>

                                <div className="flex flex-col items-center gap-2 pt-1">
                                    <button type="button" onClick={() => pedirCodigo()} disabled={forgotLoading} className={enlace}>
                                        Enviarme otro código
                                    </button>
                                    <button type="button" onClick={avisarAdmin} disabled={forgotLoading} className={enlace}>
                                        No me llegó el correo: pedirle al administrador
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default Login;
