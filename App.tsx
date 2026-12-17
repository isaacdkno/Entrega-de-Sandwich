
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { UserSession, Order, UserRole, ProductionBranch } from './types';
import { AuthScreen } from './components/AuthScreen';
import { Tabs } from './components/Tabs';
import { LoadTab } from './components/LoadTab';
import { LocateTab } from './components/LocateTab';
import { DeliverTab } from './components/DeliverTab';
import { StatsTab } from './components/StatsTab';
import { UserManagementTab } from './components/UserManagementTab';
import { getSession, saveSession, clearSession, getOrders, updateUserActivity, getUserAccessProfile } from './services/storageService';
import { supabase, isSupabaseConfigured } from './services/client';
import {
  ACTIVE_PICKUP_DATES,
  ARCHIVED_2025_PICKUP_DATES,
  ARCHIVE_2025_PASSWORD,
  getAvailablePickupDates,
  getInitialPickupDate,
  is2025Date,
  saveSelectedPickupDate,
} from './constants';
import { LogOut, AlertTriangle, Lock, Unlock, WifiOff, Menu, Calendar, X } from 'lucide-react';

const App: React.FC = () => {
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState('carga');
  const [is2025Enabled, setIs2025Enabled] = useState(false);
  const [globalDate, setGlobalDate] = useState<string>(() => getInitialPickupDate(false));
  const [lastActiveDate, setLastActiveDate] = useState<string>(() => getInitialPickupDate(false));
  const [showUnlock2025Modal, setShowUnlock2025Modal] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [configError, setConfigError] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const availableDates = useMemo(
    () => getAvailablePickupDates(is2025Enabled),
    [is2025Enabled]
  );

  const refreshOrders = useCallback(async (dateOverride?: string) => {
    if (!isSupabaseConfigured()) {
      setConfigError(true);
      return;
    }
    const targetDate = dateOverride || globalDate;
    if (!is2025Enabled && is2025Date(targetDate)) {
      setOrders([]);
      return;
    }
    setLoading(true);
    try {
      // Pedimos al servidor solo los pedidos de la fecha seleccionada
      // Esto soluciona el límite de 1000 registros y acelera la app
      const data = await getOrders(targetDate, { include2025: is2025Enabled });
      setOrders(data);
    } catch (error) {
      console.error("Failed to fetch orders", error);
    } finally {
      setLoading(false);
    }
  }, [globalDate, is2025Enabled]);

  const openUnlock2025Modal = () => {
    setUnlockPassword('');
    setUnlockError(null);
    setShowUnlock2025Modal(true);
  };

  const closeUnlock2025Modal = () => {
    setShowUnlock2025Modal(false);
    setUnlockPassword('');
    setUnlockError(null);
  };

  const handleUnlock2025Submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockPassword.trim() === ARCHIVE_2025_PASSWORD) {
      setIs2025Enabled(true);
      closeUnlock2025Modal();
    } else {
      setUnlockError('Contraseña incorrecta.');
      setUnlockPassword('');
    }
  };

  const handleDisable2025 = () => {
    const fallbackDate = !is2025Date(lastActiveDate)
      ? lastActiveDate
      : getInitialPickupDate(false);
    setIs2025Enabled(false);
    if (is2025Date(globalDate)) {
      setGlobalDate(fallbackDate);
      saveSelectedPickupDate(fallbackDate);
    }
  };

  const handleDateChange = (newDate: string) => {
    if (newDate === '__UNLOCK_2025__') {
      openUnlock2025Modal();
      return;
    }
    if (newDate === '__LOCK_2025__') {
      handleDisable2025();
      return;
    }
    if (!is2025Enabled && is2025Date(newDate)) {
      openUnlock2025Modal();
      return;
    }
    setGlobalDate(newDate);
    if (!is2025Date(newDate)) {
      setLastActiveDate(newDate);
      saveSelectedPickupDate(newDate);
    }
  };

  const canAccessTab = (role: UserRole, tabId: string) => {
     if (role === UserRole.SUPERUSER) return true;
     if (tabId === 'usuarios') return false;
     if (role === UserRole.ADMIN) return true;
     if (role === UserRole.OPERATOR && ['carga', 'ubicar', 'entregar'].includes(tabId)) return true;
     if (role === UserRole.CARGADOR && tabId === 'carga') return true;
     if (role === UserRole.UBICADOR && tabId === 'ubicar') return true;
     if (role === UserRole.ENTREGADOR && tabId === 'entregar') return true;
     if (role === UserRole.LOCATOR_DELIVERER && ['ubicar', 'entregar'].includes(tabId)) return true;
     return false;
  };

  const getDefaultTabForRole = (role: UserRole) => {
      switch(role) {
          case UserRole.UBICADOR: return 'ubicar';
          case UserRole.ENTREGADOR: return 'entregar';
          case UserRole.LOCATOR_DELIVERER: return 'ubicar';
          default: return 'carga';
      }
  };

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (session?.email) {
      updateUserActivity(session.email);
      const interval = setInterval(async () => {
        const profile = await getUserAccessProfile(session.email);
        if (profile && profile.role !== UserRole.PENDING) {
          setSession(prev => {
            if (!prev) return prev;
            const nextBranch =
              profile.role === UserRole.SUPERUSER
                ? prev.currentProductionBranch
                : profile.productionBranch;
            if (prev.role === profile.role && prev.currentProductionBranch === nextBranch) {
              return prev;
            }
            const updated: UserSession = {
              ...prev,
              role: profile.role,
              currentProductionBranch: nextBranch,
            };
            saveSession(updated);
            return updated;
          });
        }
      }, 300000); 
      return () => clearInterval(interval);
    }
  }, [session?.email]);

  const refreshOrdersRef = useRef(refreshOrders);
  useEffect(() => {
    refreshOrdersRef.current = refreshOrders;
  }, [refreshOrders]);

  useEffect(() => {
    if (session) {
      refreshOrders();
    } else {
      setOrders([]);
    }
  }, [refreshOrders, session]);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setConfigError(true);
      return;
    }

    let isMounted = true;
    const restoreAuthSession = async () => {
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const authEmail = authSession?.user?.email?.toLowerCase();
      if (!authEmail) {
        clearSession();
        if (isMounted) setSession(null);
        return;
      }

      const profile = await getUserAccessProfile(authEmail);
      if (!profile || profile.role === UserRole.PENDING) {
        await supabase.auth.signOut();
        clearSession();
        if (isMounted) setSession(null);
        return;
      }

      const storedSession = getSession();
      const restoredSession: UserSession = {
        email: authEmail,
        role: profile.role,
        currentProductionBranch:
          profile.role === UserRole.SUPERUSER
            ? (storedSession?.currentProductionBranch || profile.productionBranch || ProductionBranch.CENTRAL)
            : profile.productionBranch,
      };
      saveSession(restoredSession);
      if (isMounted) {
        setSession(restoredSession);
        setActiveTab(getDefaultTabForRole(profile.role));
      }
    };

    restoreAuthSession();

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        clearSession();
        setSession(null);
      }
    });

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session || !isSupabaseConfigured()) return;
    const channel = supabase
      .channel('public:orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => refreshOrdersRef.current())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [Boolean(session)]);

  if (configError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-8 text-center bg-slate-50">
        <AlertTriangle size={48} className="text-red-500 mb-4" />
        <h1 className="text-2xl font-bold text-slate-800">Configuración Faltante</h1>
        <p className="text-slate-600 mt-2 max-w-md">No se detectó la conexión a Supabase.</p>
      </div>
    );
  }

  if (!session) {
    return (
      <AuthScreen
        onLogin={(newSession) => {
          setSession(newSession);
          setActiveTab(getDefaultTabForRole(newSession.role));
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {!isOnline && (
        <div className="bg-red-600 text-white p-2 text-center text-xs font-bold flex items-center justify-center gap-2 sticky top-0 z-[60] shadow-md">
            <WifiOff size={16} /> SIN CONEXIÓN - Los cambios podrían no guardarse.
        </div>
      )}

      <header className="bg-slate-900 text-white px-4 py-3 flex justify-between items-center shadow-md sticky top-0 z-[55] sm:relative">
        <div className="flex items-center gap-3">
          <div className="bg-orange-600 p-1.5 rounded-lg">
             <Menu size={20} className="text-white" />
          </div>
          <div>
            <h1 className="font-black text-xs sm:text-base md:text-lg tracking-tight leading-tight uppercase">Sistema de Gestión de Entregas</h1>
            <p className="text-[10px] text-orange-400 font-bold uppercase tracking-widest">
              {session.role} • {session.role === UserRole.SUPERUSER ? 'Todas las Fábricas' : `Fábrica ${session.currentProductionBranch}`}
            </p>
          </div>
        </div>

        {/* Selector de Fecha Global - Maestro */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className={`flex items-center rounded-xl px-2.5 sm:px-3 py-1.5 border transition-colors ${is2025Date(globalDate) ? 'bg-amber-950/80 border-amber-500' : 'bg-slate-800 border-slate-700'}`}>
            <Calendar size={14} className={`${is2025Date(globalDate) ? 'text-amber-400' : 'text-orange-500'} mr-1.5 sm:mr-2 shrink-0`} />
            <select 
              value={globalDate} 
              onChange={(e) => handleDateChange(e.target.value)}
              className={`bg-transparent text-[11px] font-black uppercase outline-none cursor-pointer ${is2025Date(globalDate) ? 'text-amber-300' : 'text-white'}`}
            >
              {is2025Enabled ? (
                <>
                  <optgroup label="2026" className="bg-slate-800 text-white">
                    {ACTIVE_PICKUP_DATES.map(d => (
                      <option key={d} value={d} className="bg-slate-800 text-white">{d}</option>
                    ))}
                  </optgroup>
                  <optgroup label="Archivo 2025" className="bg-slate-800 text-amber-300">
                    {ARCHIVED_2025_PICKUP_DATES.map(d => (
                      <option key={d} value={d} className="bg-slate-800 text-amber-300">{d}</option>
                    ))}
                  </optgroup>
                  <option value="__LOCK_2025__" className="bg-slate-900 text-rose-300">
                    🔒 Off 2025
                  </option>
                </>
              ) : (
                <>
                  {ACTIVE_PICKUP_DATES.map(d => (
                    <option key={d} value={d} className="bg-slate-800 text-white">{d}</option>
                  ))}
                  <option value="__UNLOCK_2025__" className="bg-slate-900 text-slate-400">
                    🔒 2025...
                  </option>
                </>
              )}
            </select>
          </div>

          {is2025Enabled ? (
            <button
              type="button"
              onClick={handleDisable2025}
              title="Apagar datos del 2025"
              className="flex items-center gap-1 bg-amber-500 hover:bg-amber-600 text-slate-950 px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-colors shadow-sm"
            >
              <Lock size={12} />
              <span className="hidden sm:inline">Apagar</span> 2025
            </button>
          ) : (
            <button
              type="button"
              onClick={openUnlock2025Modal}
              title="Datos 2025 apagados. Clic para activar con contraseña."
              className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 px-2.5 py-1.5 rounded-xl border border-slate-700 text-[10px] font-black uppercase tracking-wider transition-colors"
            >
              <Lock size={12} />
              <span className="hidden sm:inline">2025 Off</span>
              <span className="sm:hidden">2025</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-4">
            <div className="hidden md:block text-right">
                <p className="text-xs font-bold text-slate-300">{session.email}</p>
            </div>
            <button onClick={handleLogout} className="bg-slate-800 p-2 rounded-xl text-slate-400 hover:text-white transition-colors">
              <LogOut size={20} />
            </button>
        </div>
      </header>

      {is2025Enabled && (
        <div className={`px-4 py-2 border-b text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${is2025Date(globalDate) ? 'bg-amber-500 text-slate-950 border-amber-600' : 'bg-amber-50 text-amber-900 border-amber-200'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <Unlock size={15} className="shrink-0" />
            {is2025Date(globalDate) ? (
              <span className="font-black uppercase tracking-wide text-[11px]">
                ⚠️ Viendo datos históricos del 2025 ({globalDate}) — No cargar pedidos nuevos aquí
              </span>
            ) : (
              <span className="font-black uppercase tracking-wide text-[11px]">
                Archivo 2025 habilitado temporalmente:
              </span>
            )}
            <div className="flex items-center gap-1">
              {ARCHIVED_2025_PICKUP_DATES.map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDateChange(d)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border transition-all ${
                    globalDate === d
                      ? 'bg-slate-900 text-amber-300 border-slate-900'
                      : 'bg-white/80 hover:bg-white text-amber-900 border-amber-300'
                  }`}
                >
                  {d}
                </button>
              ))}
              {is2025Date(globalDate) && (
                <button
                  type="button"
                  onClick={() => handleDateChange(lastActiveDate)}
                  className="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase bg-slate-900/15 hover:bg-slate-900/25 text-slate-950 border border-slate-900/20 transition-all"
                >
                  Volver a {lastActiveDate}
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleDisable2025}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-black uppercase tracking-wider transition-all shrink-0"
          >
            <Lock size={12} /> Apagar 2025
          </button>
        </div>
      )}

      {showUnlock2025Modal && (
        <div
          className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeUnlock2025Modal}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeUnlock2025Modal();
          }}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="bg-amber-100 text-amber-700 p-2.5 rounded-2xl">
                  <Lock size={20} />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-sm uppercase tracking-tight">
                    Activar Datos 2025
                  </h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Archivo histórico protegido
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeUnlock2025Modal}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-600 font-medium leading-relaxed">
              Los datos del <strong>2025</strong> están apagados para evitar confusiones con las fechas actuales. Ingrese la contraseña para volver a activarlos.
            </p>

            <form onSubmit={handleUnlock2025Submit} className="space-y-3">
              <div>
                <input
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  placeholder="Contraseña"
                  value={unlockPassword}
                  onChange={(e) => {
                    setUnlockPassword(e.target.value);
                    if (unlockError) setUnlockError(null);
                  }}
                  className="w-full p-3 rounded-2xl border-2 border-slate-200 focus:border-orange-500 bg-slate-50 focus:bg-white text-center font-mono font-black text-xl tracking-[0.35em] outline-none transition-all"
                />
                {unlockError && (
                  <p className="text-center text-[11px] font-black text-rose-600 uppercase mt-2">
                    {unlockError}
                  </p>
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeUnlock2025Modal}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-black text-xs uppercase tracking-wider transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-black text-xs uppercase tracking-wider shadow-md transition-colors"
                >
                  Activar 2025
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col">
        <Tabs 
          activeTab={activeTab} 
          setActiveTab={setActiveTab} 
          userRole={session.role} 
          userEmail={session.email}
        />

        <main className="flex-1 overflow-x-hidden pt-4 pb-24 sm:pb-8 container mx-auto px-4 max-w-6xl">
          {activeTab === 'carga' && canAccessTab(session.role, 'carga') && (
            <LoadTab
              session={session}
              onSessionUpdate={(updated) => {
                setSession(updated);
                saveSession(updated);
              }}
              refreshData={refreshOrders}
              selectedDate={globalDate}
              availableDates={availableDates}
              include2025={is2025Enabled}
              orders={orders}
            />
          )}
          {activeTab === 'ubicar' && canAccessTab(session.role, 'ubicar') && (
            <LocateTab
              session={session}
              orders={orders}
              refreshData={refreshOrders}
              selectedDate={globalDate}
              onSelectDate={handleDateChange}
              include2025={is2025Enabled}
            />
          )}
          {activeTab === 'entregar' && canAccessTab(session.role, 'entregar') && (
            <DeliverTab
              session={session}
              orders={orders}
              refreshData={refreshOrders}
              selectedDate={globalDate}
              onSelectDate={handleDateChange}
              include2025={is2025Enabled}
            />
          )}
          {activeTab === 'estadisticas' && canAccessTab(session.role, 'estadisticas') && (
            <StatsTab session={session} orders={orders} selectedDate={globalDate} />
          )}
          {activeTab === 'usuarios' && canAccessTab(session.role, 'usuarios') && (
            <UserManagementTab currentUserSession={session} />
          )}

          {!canAccessTab(session.role, activeTab) && (
              <div className="flex flex-col items-center justify-center pt-20 text-slate-400">
                  <Lock size={64} className="mb-4 opacity-20" />
                  <h2 className="text-xl font-bold">Acceso Restringido</h2>
                  <p className="text-sm">Consulte con el administrador por permisos.</p>
              </div>
          )}
        </main>
      </div>
    </div>
  );

  async function handleLogout() {
    setIs2025Enabled(false);
    await supabase.auth.signOut();
    clearSession();
    setSession(null);
  }
};

export default App;
