
import React, { useState, useMemo, useEffect } from 'react';
import { Order, OrderStatus, ProductionBranch, UserRole, UserSession } from '../types';
import { updateOrderLocation, searchOrders } from '../services/storageService';
import { matchesOrderSearch, isExactOrderIdMatch } from '../services/searchUtils';
import { PRODUCTION_BRANCHES, is2025Date } from '../constants';
import { MapPin, Search, Loader2, Package, Edit3, ArrowLeft, RefreshCw, Factory, Filter, Keyboard, Calendar, Lock } from 'lucide-react';

interface LocateTabProps {
  session: UserSession;
  orders: Order[];
  refreshData: () => void;
  selectedDate: string;
  onSelectDate?: (date: string) => void;
  include2025?: boolean;
}

export const LocateTab: React.FC<LocateTabProps> = ({
  session,
  orders,
  refreshData,
  selectedDate,
  onSelectDate,
  include2025 = false,
}) => {
  const isSuperuser = session.role === UserRole.SUPERUSER;
  const [mode, setMode] = useState<'locate' | 'edit'>('locate');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterFactory, setFilterFactory] = useState<string>('ALL');
  const effectiveFactory = isSuperuser ? filterFactory : session.currentProductionBranch;
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [locationInputs, setLocationInputs] = useState<Record<string, string>>({});
  const [packageInputs, setPackageInputs] = useState<Record<string, string>>({});
  const [crossDateResults, setCrossDateResults] = useState<Order[] | null>(null);
  const [isSearchingOtherDates, setIsSearchingOtherDates] = useState(false);

  useEffect(() => {
    setCrossDateResults(null);
  }, [searchTerm, selectedDate]);

  useEffect(() => {
    if (!include2025) {
      setCrossDateResults(prev => (prev ? prev.filter(o => !is2025Date(o.pickupDate)) : null));
    }
  }, [include2025]);

  const handleSearchOtherDates = async () => {
    if (!searchTerm.trim()) return;
    setIsSearchingOtherDates(true);
    try {
      const found = await searchOrders(searchTerm, selectedDate, orders, { include2025 });
      setCrossDateResults(
        found.filter(
          o =>
            o.pickupDate !== selectedDate &&
            (isSuperuser || o.originBranch === session.currentProductionBranch)
        )
      );
    } catch {
      setCrossDateResults([]);
    } finally {
      setIsSearchingOtherDates(false);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await refreshData();
    setTimeout(() => setIsRefreshing(false), 800);
  };

  const toggleMode = () => {
    setMode(prev => prev === 'locate' ? 'edit' : 'locate');
    setSearchTerm(''); 
  };

  const pendingCount = useMemo(() => {
    return orders.filter(o => {
      if (o.pickupDate !== selectedDate) return false;
      if (o.status === 'Entregado') return false;
      if (effectiveFactory !== 'ALL' && o.originBranch !== effectiveFactory) return false;
      return !(o.location && o.location.trim() !== '');
    }).length;
  }, [orders, selectedDate, effectiveFactory]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim();

    // Si no hay búsqueda, no mostramos nada por defecto (filtro pedido por el usuario)
    if (!q) return [];

    return orders
      .filter(o => {
        if (o.pickupDate !== selectedDate) return false;
        if (o.status === OrderStatus.DELIVERED) return false;
        if (effectiveFactory !== 'ALL' && o.originBranch !== effectiveFactory) return false;

        const hasLoc = !!(o.location && o.location.trim() !== '');
        if (mode === 'locate' && hasLoc) return false;
        if (mode === 'edit' && !hasLoc) return false;

        return matchesOrderSearch(o, q, { includePhone: true });
      })
      .sort((a, b) => {
        const aExact = isExactOrderIdMatch(a.id, q) ? 1 : 0;
        const bExact = isExactOrderIdMatch(b.id, q) ? 1 : 0;
        return bExact - aExact;
      });
  }, [orders, searchTerm, mode, effectiveFactory, selectedDate]);

  const hiddenDiagnostics = useMemo(() => {
    const q = searchTerm.trim();
    if (!q || filteredOrders.length > 0) return null;

    const sameDateMatches = orders.filter(
      o => o.pickupDate === selectedDate && matchesOrderSearch(o, q, { includePhone: true })
    );

    const alreadyLocated = sameDateMatches.filter(
      o => o.status !== OrderStatus.DELIVERED && !!(o.location && o.location.trim() !== '') && (effectiveFactory === 'ALL' || o.originBranch === effectiveFactory)
    );
    const unlocatedInEdit = sameDateMatches.filter(
      o => o.status !== OrderStatus.DELIVERED && !(o.location && o.location.trim() !== '') && (effectiveFactory === 'ALL' || o.originBranch === effectiveFactory)
    );
    const inOtherFactory = sameDateMatches.filter(
      o => effectiveFactory !== 'ALL' && o.originBranch !== effectiveFactory && o.status !== OrderStatus.DELIVERED
    );
    const alreadyDelivered = sameDateMatches.filter(
      o => o.status === OrderStatus.DELIVERED && (effectiveFactory === 'ALL' || o.originBranch === effectiveFactory)
    );

    return { alreadyLocated, unlocatedInEdit, inOtherFactory, alreadyDelivered };
  }, [orders, searchTerm, filteredOrders.length, selectedDate, effectiveFactory]);

  const handleSaveLocation = async (id: string) => {
    const order = orders.find(o => o.id === id);
    if (!order) return;

    const rawLoc = locationInputs[id] ?? order.location ?? '';
    const rawPkg = packageInputs[id] ?? (order.packageCount ? order.packageCount.toString() : '');
    const parsedPkg = parseInt(rawPkg, 10);
    const packageCount = Number.isFinite(parsedPkg) && parsedPkg > 0 ? parsedPkg : 1;

    if (rawLoc && rawLoc.trim() !== '') {
      setLoadingId(id);
      try {
        const allowOverwrite = mode === 'edit';
        await updateOrderLocation(id, rawLoc.toUpperCase(), packageCount, allowOverwrite);
        
        const newLocInputs = { ...locationInputs };
        delete newLocInputs[id];
        setLocationInputs(newLocInputs);
        
        const newPkgInputs = { ...packageInputs };
        delete newPkgInputs[id];
        setPackageInputs(newPkgInputs);
        
        setSearchTerm('');
        refreshData();
      } catch (e: any) {
        alert(e.message || "Error al guardar ubicación");
        refreshData();
      } finally {
        setLoadingId(null);
      }
    }
  };

  const renderCard = (order: Order) => {
      const currentValueLoc = locationInputs[order.id] ?? order.location ?? '';
      const rawPkgVal = packageInputs[order.id] ?? (order.packageCount ? order.packageCount.toString() : '');
      const currentValuePkg = rawPkgVal === '0' ? '' : rawPkgVal;

      const factoryBadgeStyle =
        order.originBranch === ProductionBranch.CENTRAL
          ? 'bg-sky-100 text-sky-800 border-sky-200'
          : order.originBranch === ProductionBranch.SIN_GLUTEN
            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
            : 'bg-purple-100 text-purple-800 border-purple-200';

      return (
        <div key={order.id} className={`bg-white p-4 rounded-xl shadow-sm border-l-4 flex flex-col gap-3 animate-fade-in ${mode === 'edit' ? 'border-blue-500' : 'border-orange-500'}`}>
            <div className="flex justify-between items-start">
                <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="bg-slate-100 text-slate-700 font-mono font-bold px-2 py-0.5 rounded text-sm">#{order.id}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded border font-bold flex items-center gap-1 uppercase ${factoryBadgeStyle}`}>
                             <Factory size={10} /> {order.originBranch}
                        </span>
                        <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-1.5 rounded">{order.pickupTime}</span>
                    </div>
                    <h3 className="font-bold text-slate-800 leading-tight truncate uppercase">{order.customerName}</h3>
                    {/* Dirección agregada según pedido del usuario */}
                    <div className="flex items-center gap-1 mt-0.5">
                        <MapPin size={10} className="text-slate-400 shrink-0" />
                        <p className="text-[10px] font-bold text-slate-500 uppercase truncate">{order.address || 'SIN DIRECCIÓN'}</p>
                    </div>
                </div>
                <div className="text-right text-xs font-bold text-slate-500 bg-slate-50 px-2 py-1 rounded shrink-0">
                    {order.qtyTriples} T | {order.qtySimples} S
                </div>
            </div>

            <div className="flex gap-2 items-end mt-1">
                <div className="flex-1">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1 text-center">Ubicación</label>
                    <input
                        type="text"
                        placeholder="H1"
                        className="border-2 border-slate-200 rounded-lg p-2 w-full text-center uppercase font-black text-xl outline-none focus:border-orange-500 transition-colors"
                        value={currentValueLoc}
                        onChange={(e) => setLocationInputs({...locationInputs, [order.id]: e.target.value})}
                        disabled={loadingId === order.id}
                        onKeyDown={(e) => { if (e.key === 'Enter') document.getElementById(`pkg-${order.id}`)?.focus(); }}
                    />
                </div>
                <div className="w-20">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1 text-center">Bultos</label>
                    <input
                        id={`pkg-${order.id}`}
                        type="number"
                        min="1"
                        placeholder="1"
                        className="border-2 border-slate-200 rounded-lg p-2 w-full text-center font-bold text-xl outline-none focus:border-orange-500 transition-colors"
                        value={currentValuePkg}
                        onChange={(e) => setPackageInputs({...packageInputs, [order.id]: e.target.value})}
                        disabled={loadingId === order.id}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSaveLocation(order.id); }}
                        onWheel={(e) => e.currentTarget.blur()}
                    />
                </div>
                <button
                    onClick={() => handleSaveLocation(order.id)}
                    disabled={loadingId === order.id}
                    className={`h-[50px] px-4 rounded-lg text-white font-bold shadow-md transition-all active:scale-95 flex items-center justify-center ${mode === 'edit' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-slate-800 hover:bg-slate-900'}`}
                >
                    {loadingId === order.id ? <Loader2 className="animate-spin" size={24} /> : <MapPin size={24} />}
                </button>
            </div>
        </div>
      );
  };

  return (
    <div className="max-w-3xl mx-auto p-4 pb-24">
      <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold flex items-center gap-2">
                  {mode === 'locate' ? <><Package className="text-orange-600" /> Ubicar Pendientes</> : <><Edit3 className="text-blue-600" /> Corregir Ubicación</>}
              </h2>
              <span className="bg-orange-100 text-orange-700 border border-orange-200 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase">
                  Faltan: {pendingCount}
              </span>
          </div>
          <div className="flex gap-2">
            <button 
                onClick={handleManualRefresh} 
                title="Sincronizar Datos"
                className={`p-2.5 rounded-full bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 shadow-sm transition-all active:rotate-180 ${isRefreshing ? 'animate-spin text-orange-600 border-orange-200' : ''}`}
            >
                <RefreshCw size={20} />
            </button>
            <button 
                onClick={toggleMode} 
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold shadow-sm border transition-all ${mode === 'locate' ? 'bg-white text-blue-600 border-blue-200 hover:bg-blue-50' : 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'}`}
            >
               {mode === 'locate' ? <><Edit3 size={16} /> Ver Ubicados</> : <><ArrowLeft size={16} /> Volver</>}
            </button>
          </div>
      </div>

      <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 mb-6 space-y-4">
          <div className="grid grid-cols-1 gap-3">
              {isSuperuser ? (
                <div className="relative">
                    <Filter className="absolute left-3.5 top-1/2 transform -translate-y-1/2 text-slate-400 pointer-events-none z-10" size={16} />
                    <select 
                      className="w-full pl-12 p-3 rounded-xl border border-slate-200 bg-slate-50 outline-none font-bold text-sm text-slate-700 appearance-none shadow-sm"
                      value={filterFactory}
                      onChange={e => setFilterFactory(e.target.value)}
                    >
                        <option value="ALL">Fábrica: Todas</option>
                        {PRODUCTION_BRANCHES.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
                    </select>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-black uppercase text-slate-600">
                    <Lock size={14} className="text-orange-600 shrink-0" />
                    Fábrica Asignada: <span className="text-orange-600">{session.currentProductionBranch}</span>
                </div>
              )}
          </div>
          <div className="relative">
              <Search className="absolute left-3.5 top-1/2 transform -translate-y-1/2 text-slate-400" size={20} />
              <input 
                type="text"
                className="w-full pl-11 p-3 rounded-xl border border-slate-200 outline-none focus:ring-2 focus:ring-orange-500 transition-all text-sm shadow-inner font-bold"
                placeholder="Escriba comanda o nombre para buscar..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
          </div>
      </div>

      <div className="space-y-4">
          {!searchTerm.trim() ? (
             <div className="text-center py-20 bg-slate-50/50 rounded-3xl border border-dashed border-slate-200 text-slate-400 flex flex-col items-center gap-4">
                 <div className="bg-white p-4 rounded-full shadow-sm border border-slate-100">
                    <Keyboard size={40} className="text-slate-300" />
                 </div>
                 <div className="max-w-xs">
                     <p className="font-black text-slate-500 uppercase text-xs tracking-widest">Ingrese una comanda</p>
                     <p className="text-[10px] mt-1 text-slate-400 font-bold uppercase">Escriba en el buscador para ver los resultados de {selectedDate}.</p>
                 </div>
             </div>
          ) : filteredOrders.length === 0 ? (
             <div className="text-center py-12 px-4 bg-white rounded-2xl border border-slate-200 text-slate-500 flex flex-col items-center gap-3 shadow-sm">
                 <Package size={44} className="opacity-15" />
                 <p className="font-bold text-slate-600 uppercase text-xs tracking-tighter">
                   No hay coincidencias en {mode === 'locate' ? 'Pendientes' : 'Ubicados'} ({selectedDate})
                 </p>

                 {hiddenDiagnostics && (
                   <div className="flex flex-col items-center gap-2 w-full max-w-md">
                     {mode === 'locate' && hiddenDiagnostics.alreadyLocated.length > 0 && (
                       <button
                         type="button"
                         onClick={() => setMode('edit')}
                         className="bg-blue-50 text-blue-700 border border-blue-200 px-4 py-2 rounded-xl text-xs font-black uppercase hover:bg-blue-100 transition-all"
                       >
                         Ya ubicado ({hiddenDiagnostics.alreadyLocated.map(o => `#${o.id} → ${o.location}`).slice(0, 3).join(', ')}) • Ver Ubicados
                       </button>
                     )}
                     {mode === 'edit' && hiddenDiagnostics.unlocatedInEdit.length > 0 && (
                       <button
                         type="button"
                         onClick={() => setMode('locate')}
                         className="bg-orange-50 text-orange-700 border border-orange-200 px-4 py-2 rounded-xl text-xs font-black uppercase hover:bg-orange-100 transition-all"
                       >
                         Encontrado sin ubicar ({hiddenDiagnostics.unlocatedInEdit.length}) • Ir a Ubicar Pendientes
                       </button>
                     )}
                     {hiddenDiagnostics.inOtherFactory.length > 0 && (
                       isSuperuser ? (
                         <button
                           type="button"
                           onClick={() => setFilterFactory('ALL')}
                           className="bg-purple-50 text-purple-700 border border-purple-200 px-4 py-2 rounded-xl text-xs font-black uppercase hover:bg-purple-100 transition-all"
                         >
                           Hay {hiddenDiagnostics.inOtherFactory.length} pedido(s) en otra fábrica • Mostrar Todas
                         </button>
                       ) : (
                         <div className="bg-amber-50 text-amber-800 border border-amber-200 px-4 py-2 rounded-xl text-xs font-black uppercase">
                           Pedido de otra fábrica ({hiddenDiagnostics.inOtherFactory.map(o => `#${o.id} → Fábrica ${o.originBranch}`).slice(0, 2).join(', ')})
                         </div>
                       )
                     )}
                     {hiddenDiagnostics.alreadyDelivered.length > 0 && (
                       <div className="bg-teal-50 text-teal-700 border border-teal-200 px-4 py-2 rounded-xl text-xs font-black uppercase">
                         Ya entregado: {hiddenDiagnostics.alreadyDelivered.map(o => `#${o.id} (${o.customerName})`).slice(0, 2).join(', ')}
                       </div>
                     )}
                   </div>
                 )}

                 <button
                   type="button"
                   onClick={handleSearchOtherDates}
                   disabled={isSearchingOtherDates}
                   className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black uppercase transition-all"
                 >
                   {isSearchingOtherDates ? <Loader2 size={14} className="animate-spin" /> : <Calendar size={14} />}
                   Buscar "{searchTerm.trim()}" en otras fechas
                 </button>

                 {crossDateResults !== null && (
                   <div className="w-full max-w-md mt-1 space-y-1.5 text-left">
                     {crossDateResults.length === 0 ? (
                       <p className="text-center text-[11px] font-bold text-slate-400 uppercase">
                         Tampoco figura cargado en otras fechas.
                       </p>
                     ) : (
                       crossDateResults.slice(0, 5).map(other => (
                         <div key={other.id} className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                           <div className="min-w-0">
                             <p className="text-xs font-black text-amber-900 truncate">
                               #{other.id} • {other.customerName}
                             </p>
                             <p className="text-[10px] font-bold text-amber-700 uppercase">
                               Cargado en fecha: {other.pickupDate} ({other.status})
                             </p>
                           </div>
                           {onSelectDate && (
                             <button
                               type="button"
                               onClick={() => onSelectDate(other.pickupDate)}
                               className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg text-[10px] font-black uppercase"
                             >
                               Ir a {other.pickupDate}
                             </button>
                           )}
                         </div>
                       ))
                     )}
                   </div>
                 )}
             </div>
          ) : (
             filteredOrders.map(order => renderCard(order))
          )}
      </div>
    </div>
  );
};
