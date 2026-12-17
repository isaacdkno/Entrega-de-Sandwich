
import React, { useState, useMemo, useEffect } from 'react';
import { Order, OrderStatus, PaymentStatus, PickupBranch, ProductionBranch, UserRole, UserSession } from '../types';
import { markOrderDelivered, markOrderInSearch, searchOrders } from '../services/storageService';
import { matchesOrderSearch, isExactOrderIdMatch } from '../services/searchUtils';
import { generateTicketPDF } from '../services/pdfService';
import { PRODUCTION_BRANCHES, PICKUP_BRANCHES, is2025Date } from '../constants';
import { Search, Printer, Filter, Loader2, PackageCheck, MapPin, Package, Factory, RefreshCw, Phone, SearchCode, Clock, Calendar, Store, Truck, Lock } from 'lucide-react';

interface DeliverTabProps {
  session: UserSession;
  orders: Order[];
  refreshData: () => void;
  selectedDate: string;
  onSelectDate?: (date: string) => void;
  include2025?: boolean;
}

export const DeliverTab: React.FC<DeliverTabProps> = ({
  session,
  orders,
  refreshData,
  selectedDate,
  onSelectDate,
  include2025 = false,
}) => {
  const isSuperuser = session.role === UserRole.SUPERUSER;
  const [searchTerm, setSearchTerm] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [filterFactory, setFilterFactory] = useState<string>('ALL');
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  const [processingId, setProcessingId] = useState<string | null>(null);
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
      setCrossDateResults(found.filter(o => o.pickupDate !== selectedDate));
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

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim();

    // Si no hay búsqueda, no mostramos nada (filtro pedido por el usuario)
    if (!q) return [];

    let result = orders.filter(o => o.pickupDate === selectedDate);

    if (filterBranch) {
      result = result.filter(o => o.pickupBranch === filterBranch);
    }

    if (filterFactory !== 'ALL') {
      result = result.filter(o => o.originBranch === filterFactory);
    }

    result = result.filter(o => matchesOrderSearch(o, q, { includePhone: true }));

    return result.sort((a, b) => {
        const aExact = isExactOrderIdMatch(a.id, q) ? 1 : 0;
        const bExact = isExactOrderIdMatch(b.id, q) ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;

        if (a.status === OrderStatus.DELIVERED && b.status !== OrderStatus.DELIVERED) return 1;
        if (a.status !== OrderStatus.DELIVERED && b.status === OrderStatus.DELIVERED) return -1;
        return (a.pickupTime || '').localeCompare(b.pickupTime || '');
    });
  }, [orders, searchTerm, filterBranch, filterFactory, selectedDate]);

  const hiddenByFiltersCount = useMemo(() => {
    const q = searchTerm.trim();
    if (!q || filteredOrders.length > 0 || (!filterBranch && filterFactory === 'ALL')) return 0;
    return orders.filter(
      o => o.pickupDate === selectedDate && matchesOrderSearch(o, q, { includePhone: true })
    ).length;
  }, [orders, searchTerm, filteredOrders.length, filterBranch, filterFactory, selectedDate]);

  const handlePrint = async (order: Order) => {
    if (!isSuperuser && order.originBranch !== session.currentProductionBranch) return;
    generateTicketPDF(order);
    if (order.location && order.status === OrderStatus.READY_FOR_PICKUP) {
      try {
        await markOrderInSearch(order.id);
        refreshData();
      } catch (e) {
        console.error('Error marking order in search:', e);
      }
    }
  };

  const executeDeliver = async (id: string) => {
    const targetOrder = orders.find(o => o.id === id);
    if (!targetOrder || (!isSuperuser && targetOrder.originBranch !== session.currentProductionBranch)) {
      return;
    }
    setProcessingId(id);
    try {
      await markOrderDelivered(id);
      setSearchTerm('');
      refreshData();
    } catch (e) {
      alert("Error al marcar la entrega. Verifique su internet.");
    } finally {
      setProcessingId(null);
    }
  };

  const getStatusHeader = (order: Order) => {
      if (order.status === OrderStatus.DELIVERED) return { color: 'bg-teal-700', text: 'ENTREGADO' };
      if (order.status === OrderStatus.IN_SEARCH) return { color: 'bg-amber-600', text: `EN BÚSQUEDA (TICKET IMPRESO) • ${order.location || ''}` };
      if (order.location) return { color: 'bg-green-600', text: `UBICACIÓN: ${order.location}` };
      return { color: 'bg-red-500', text: 'SIN UBICACIÓN' };
  };

  const getPickupBranchBadge = (branch: PickupBranch | string) => {
      switch (branch) {
        case PickupBranch.CENTRAL:
          return { className: 'bg-blue-100 text-blue-900 border-blue-300', isDelivery: false };
        case PickupBranch.BUENOS_AIRES:
          return { className: 'bg-teal-100 text-teal-900 border-teal-300', isDelivery: false };
        case PickupBranch.ACONQUIJA:
          return { className: 'bg-amber-100 text-amber-950 border-amber-400', isDelivery: false };
        case PickupBranch.OPEN_PLAZA:
          return { className: 'bg-violet-100 text-violet-900 border-violet-300', isDelivery: false };
        case PickupBranch.REPARTO:
          return { className: 'bg-rose-100 text-rose-900 border-rose-300', isDelivery: true };
        default:
          return { className: 'bg-slate-200 text-slate-800 border-slate-300', isDelivery: false };
      }
  };

  const formatDeliveryTime = (isoString: string | null) => {
    if (!isoString) return '';
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch (e) {
      return '';
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-2 sm:p-4 pb-24">
       {/* Header de Filtros */}
       <div className="bg-orange-600 p-4 sm:p-6 rounded-2xl shadow-lg mb-4 text-white border-b-4 border-orange-700">
         <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl sm:text-2xl font-black flex items-center gap-2 tracking-tighter uppercase">
                <PackageCheck size={24} className="sm:w-7 sm:h-7" /> Entregas ({selectedDate})
            </h2>
            <button 
                onClick={handleManualRefresh} 
                className={`p-2 bg-white/20 rounded-full hover:bg-white/30 transition-all active:scale-90 ${isRefreshing ? 'animate-spin' : ''}`}
            >
                <RefreshCw size={20} className="sm:w-6 sm:h-6" />
            </button>
         </div>
         
         <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
           <div className="sm:col-span-2 relative">
              <Search className="absolute left-3.5 top-1/2 transform -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text"
                className="w-full pl-11 p-3 rounded-xl text-slate-900 outline-none shadow-inner font-bold text-sm"
                placeholder="Escriba comanda para entregar..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
           </div>
           
           <div className="relative">
              <Filter className="absolute left-3.5 top-1/2 transform -translate-y-1/2 text-slate-500 pointer-events-none z-10" size={16} />
              <select
                className="w-full pl-12 p-3 rounded-xl text-slate-900 outline-none font-bold text-sm appearance-none bg-white cursor-pointer shadow-sm"
                value={filterFactory}
                onChange={e => setFilterFactory(e.target.value)}
              >
                <option value="ALL">Fábrica: Todas</option>
                {PRODUCTION_BRANCHES.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
              </select>
           </div>

           <div className="relative">
              <Filter className="absolute left-3.5 top-1/2 transform -translate-y-1/2 text-slate-500 pointer-events-none z-10" size={16} />
              <select
                className="w-full pl-12 p-3 rounded-xl text-slate-900 outline-none font-bold text-sm appearance-none bg-white cursor-pointer shadow-sm"
                value={filterBranch}
                onChange={e => setFilterBranch(e.target.value)}
              >
                <option value="">Retiro: Todos</option>
                {PICKUP_BRANCHES.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
              </select>
           </div>
         </div>
       </div>

       <div className="space-y-4">
          {!searchTerm.trim() ? (
             <div className="text-center py-20 bg-white rounded-3xl border border-slate-200 text-slate-400 flex flex-col items-center gap-4 shadow-sm">
               <div className="bg-orange-50 p-6 rounded-full">
                  <SearchCode size={48} className="text-orange-200" />
               </div>
               <div className="max-w-xs">
                  <p className="font-black text-slate-700 uppercase text-xs tracking-widest">Listo para entregar</p>
                  <p className="font-bold text-slate-400 text-[10px] uppercase mt-1 leading-relaxed">Escriba el número de comanda o nombre del cliente para buscar en el listado de {selectedDate}.</p>
               </div>
             </div>
          ) : filteredOrders.length === 0 ? (
             <div className="text-center py-12 px-4 bg-white rounded-2xl border border-slate-200 text-slate-400 flex flex-col items-center gap-3">
               <PackageCheck size={32} className="opacity-15" />
               <p className="font-bold text-slate-600 uppercase text-[11px] tracking-widest">
                 No se encontraron resultados para "{searchTerm}" en {selectedDate}
               </p>

               {hiddenByFiltersCount > 0 && (
                 <button
                   type="button"
                   onClick={() => { setFilterBranch(''); setFilterFactory('ALL'); }}
                   className="bg-orange-50 text-orange-700 border border-orange-200 px-4 py-2 rounded-xl text-xs font-black uppercase hover:bg-orange-100 transition-all"
                 >
                   Hay {hiddenByFiltersCount} pedido(s) oculto(s) por filtros de Fábrica/Retiro • Mostrar Todos
                 </button>
               )}

               <button
                 type="button"
                 onClick={handleSearchOtherDates}
                 disabled={isSearchingOtherDates}
                 className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black uppercase transition-all"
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
                             Cargado en fecha: {other.pickupDate} • Fábrica: {other.originBranch} • Retiro: {other.pickupBranch}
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
            filteredOrders.map(order => {
              const statusStyle = getStatusHeader(order);
              const isDelivered = order.status === OrderStatus.DELIVERED;
              const isOtherFactory = !isSuperuser && order.originBranch !== session.currentProductionBranch;
              const factoryBadgeStyle =
                order.originBranch === ProductionBranch.CENTRAL
                  ? 'bg-sky-50 text-sky-700 border-sky-100'
                  : order.originBranch === ProductionBranch.SIN_GLUTEN
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-purple-50 text-purple-700 border-purple-100';
              const pickupBadge = getPickupBranchBadge(order.pickupBranch);
              const deliveryTime = formatDeliveryTime(order.deliveredAt);
              
              return (
              <div key={order.id} className={`bg-white rounded-2xl shadow-md overflow-hidden border transition-all ${isDelivered ? 'border-teal-100 opacity-60' : 'border-slate-200'}`}>
                 {!isDelivered && order.location ? (
                   <div className={`px-4 py-3 sm:px-6 sm:py-3.5 text-white flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 ${statusStyle.color}`}>
                     <span className="font-black text-xs sm:text-base tracking-[0.18em] uppercase opacity-95">
                       UBICACIÓN:
                     </span>
                     <span className="bg-white text-slate-900 font-mono font-black text-3xl sm:text-5xl leading-none px-4 sm:px-6 py-1.5 sm:py-2 rounded-xl shadow-md tracking-wider uppercase break-words text-center">
                       {order.location}
                     </span>
                     {order.status === OrderStatus.IN_SEARCH && (
                       <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider bg-black/25 px-2.5 py-1 rounded-lg">
                         En búsqueda • Ticket impreso
                       </span>
                     )}
                   </div>
                 ) : (
                   <div className={`px-4 py-2.5 sm:py-3 text-center text-white font-black text-xs sm:text-base tracking-[0.2em] uppercase ${statusStyle.color}`}>
                     {isDelivered && order.location ? `ENTREGADO • UBICACIÓN: ${order.location}` : statusStyle.text}
                   </div>
                 )}
                 
                 <div className="p-4 sm:p-5">
                   <div className="flex justify-between items-start mb-3 sm:mb-4">
                      <div className="max-w-[70%]">
                        <h3 className="text-lg sm:text-2xl font-black text-slate-900 leading-tight uppercase tracking-tighter truncate">{order.customerName}</h3>
                        <div className="flex flex-wrap items-center gap-2 mt-1 sm:mt-2">
                            <span className="text-2xl sm:text-4xl font-mono font-black text-slate-900 tracking-tighter">#{order.id}</span>
                            <span className={`text-[8px] sm:text-[9px] px-1.5 sm:px-2 py-0.5 rounded-full font-black border uppercase flex items-center gap-1 ${factoryBadgeStyle}`}>
                                  <Factory size={8} className="sm:w-2.5 sm:h-2.5" /> {order.originBranch.replace('Fabrica ', '')}
                            </span>
                        </div>
                      </div>
                      <div className="text-right">
                         <p className="text-2xl sm:text-3xl font-black text-orange-600 leading-none">{order.qtyTriples + order.qtySimples}</p>
                         <p className="text-[8px] sm:text-[9px] font-black text-slate-400 mb-1 uppercase tracking-widest">Unidades</p>
                         <span className="text-xs sm:text-sm bg-blue-600 text-white px-2 sm:px-3 py-1 rounded-lg font-black shadow-sm uppercase">{order.pickupTime}</span>
                      </div>
                   </div>

                   <div className="bg-slate-50 p-3 sm:p-4 rounded-xl mb-3 sm:mb-4 space-y-2 sm:space-y-3 border border-slate-100">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                          <div className="flex items-center gap-2">
                              <span className="text-slate-500 font-black text-[10px] sm:text-xs uppercase tracking-wider">RETIRO:</span>
                              <span className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-lg text-xs sm:text-sm font-black uppercase tracking-wide border shadow-sm ${pickupBadge.className}`}>
                                  {pickupBadge.isDelivery ? (
                                    <Truck size={14} className="shrink-0" />
                                  ) : (
                                    <Store size={14} className="shrink-0" />
                                  )}
                                  {order.pickupBranch}
                              </span>
                          </div>
                          <div className="flex gap-2 sm:gap-4">
                               <span className="font-black text-blue-600 text-sm sm:text-lg">{order.qtyTriples}T</span>
                               <span className="font-black text-orange-600 text-sm sm:text-lg">{order.qtySimples}S</span>
                          </div>
                      </div>
                      
                      <div className="space-y-1.5 sm:space-y-2">
                          <div className="flex items-start gap-2 sm:gap-3 text-slate-800">
                              <MapPin size={16} className="mt-1 flex-shrink-0 text-orange-600 sm:w-5 sm:h-5" /> 
                              <span className="font-black text-sm sm:text-xl leading-tight uppercase line-clamp-2">{order.address || 'SIN DIRECCIÓN'}</span>
                          </div>
                          <div className="flex items-center gap-2 sm:gap-3 text-slate-900">
                              <Phone size={16} className="flex-shrink-0 text-green-600 sm:w-5 sm:h-5" /> 
                              <span className="font-black text-lg sm:text-2xl tracking-tighter">{order.phone || 'SIN TELÉFONO'}</span>
                          </div>
                      </div>

                      <div className="flex justify-between items-center pt-2 sm:pt-3 border-t border-slate-200">
                          <span className={`text-[9px] sm:text-[11px] font-black px-2 sm:px-3 py-0.5 sm:py-1 rounded-full uppercase border ${order.paymentStatus === PaymentStatus.PAID ? 'bg-green-100 text-green-700 border-green-200' : 'bg-red-50 text-red-600 border-red-100'}`}>{order.paymentStatus}</span>
                          <div className="flex flex-col items-end gap-1">
                              <div className="flex items-center gap-1 font-black text-xs sm:text-sm text-slate-700">
                                  <Package size={12} className="text-slate-400 sm:w-3.5 sm:h-3.5" /> {order.packageCount} bultos
                              </div>
                              {isDelivered && deliveryTime && (
                                <div className="flex items-center gap-1 font-black text-[9px] sm:text-[10px] text-teal-600 bg-teal-50 px-1.5 rounded-md border border-teal-100">
                                  <Clock size={10} /> Entregado: {deliveryTime}
                                </div>
                              )}
                          </div>
                      </div>
                   </div>

                   <div className="flex gap-2 sm:gap-3">
                      <button 
                          onClick={() => handlePrint(order)}
                          disabled={isOtherFactory}
                          title={isOtherFactory ? `Pedido de Fábrica ${order.originBranch}` : 'Imprimir ticket'}
                          className={`px-4 sm:px-6 py-3 sm:py-4 rounded-xl transition-all border flex items-center justify-center shadow-sm ${isOtherFactory ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'}`} 
                      >
                          <Printer size={24} className="sm:w-8 sm:h-8" />
                      </button>
                      {isDelivered ? (
                           <button disabled className="flex-1 bg-teal-600 text-white rounded-xl font-black flex justify-center items-center gap-2 uppercase tracking-widest text-[10px] sm:text-sm">ENTREGADO OK</button>
                      ) : isOtherFactory ? (
                           <button
                             disabled
                             className="flex-1 bg-slate-100 text-slate-400 py-3 sm:py-4 px-3 rounded-xl font-black border border-slate-200 cursor-not-allowed flex items-center justify-center gap-2 uppercase tracking-widest text-[10px] sm:text-xs text-center"
                           >
                             <Lock size={15} className="shrink-0" />
                             Entrega bloqueada
                           </button>
                      ) : order.location ? (
                          <button 
                              onClick={() => executeDeliver(order.id)} 
                              disabled={processingId === order.id}
                              className="flex-1 py-3 sm:py-4 rounded-xl font-black text-white transition-all shadow-md active:scale-[0.98] bg-green-600 hover:bg-green-700 flex items-center justify-center gap-2 uppercase tracking-widest text-xs sm:text-base"
                          >
                            {processingId === order.id ? <Loader2 className="animate-spin" size={20} /> : <><PackageCheck size={20} className="sm:w-7 sm:h-7" /> ENTREGAR</>}
                          </button>
                      ) : (
                          <button disabled className="flex-1 bg-slate-100 text-slate-300 py-3 sm:py-4 rounded-xl font-black border border-slate-200 cursor-not-allowed uppercase text-[8px] sm:text-[10px] tracking-widest leading-tight">Esperando ubicación...</button>
                      )}
                   </div>
                 </div>
              </div>
              );
            })
          )}
       </div>
    </div>
  );
};
