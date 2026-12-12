
import React, { useState, useEffect, useCallback, useRef } from 'react';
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
import { PICKUP_DATES, getInitialPickupDate, saveSelectedPickupDate } from './constants';
import { LogOut, AlertTriangle, Lock, WifiOff, Menu, Calendar } from 'lucide-react';

const App: React.FC = () => {
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState('carga');
  const [globalDate, setGlobalDate] = useState<string>(() => getInitialPickupDate());
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [configError, setConfigError] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const refreshOrders = useCallback(async (dateOverride?: string) => {
    if (!isSupabaseConfigured()) {
      setConfigError(true);
      return;
    }
    setLoading(true);
    try {
      // Pedimos al servidor solo los pedidos de la fecha seleccionada
      // Esto soluciona el límite de 1000 registros y acelera la app
      const data = await getOrders(dateOverride || globalDate);
      setOrders(data);
    } catch (error) {
      console.error("Failed to fetch orders", error);
    } finally {
      setLoading(false);
    }
  }, [globalDate]);

  const handleDateChange = (newDate: string) => {
    setGlobalDate(newDate);
    saveSelectedPickupDate(newDate);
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
            <h1 className="font-black text-sm sm:text-lg tracking-tight leading-none">SÁNDWICH PRO</h1>
            <p className="text-[10px] text-orange-400 font-bold uppercase tracking-widest">
              {session.role} • {session.role === UserRole.SUPERUSER ? 'Todas las Fábricas' : `Fábrica ${session.currentProductionBranch}`}
            </p>
          </div>
        </div>

        {/* Selector de Fecha Global - Maestro */}
        <div className="flex items-center bg-slate-800 rounded-xl px-3 py-1.5 border border-slate-700">
          <Calendar size={14} className="text-orange-500 mr-2" />
          <select 
            value={globalDate} 
            onChange={(e) => handleDateChange(e.target.value)}
            className="bg-transparent text-[11px] font-black uppercase outline-none text-white cursor-pointer"
          >
            {PICKUP_DATES.map(d => <option key={d} value={d} className="bg-slate-800">{d}</option>)}
          </select>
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
              orders={orders}
            />
          )}
          {activeTab === 'ubicar' && canAccessTab(session.role, 'ubicar') && (
            <LocateTab session={session} orders={orders} refreshData={refreshOrders} selectedDate={globalDate} onSelectDate={handleDateChange} />
          )}
          {activeTab === 'entregar' && canAccessTab(session.role, 'entregar') && (
            <DeliverTab session={session} orders={orders} refreshData={refreshOrders} selectedDate={globalDate} onSelectDate={handleDateChange} />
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
    await supabase.auth.signOut();
    clearSession();
    setSession(null);
  }
};

export default App;
