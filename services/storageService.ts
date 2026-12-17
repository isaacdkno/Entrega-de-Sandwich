
import { Order, OrderStatus, UserSession, UserRole, AppUser, PaymentStatus, ProductionBranch } from '../types';
import { STORAGE_KEY_SESSION, is2025Date } from '../constants';
import { supabase, isSupabaseConfigured } from './client';
import {
  normalizeSearchText,
  stripLeadingZeros,
  isExactOrderIdMatch,
  matchesOrderId,
  matchesOrderSearch,
} from './searchUtils';

// --- Session (Keeps using LocalStorage for simplicity) ---
export const getSession = (): UserSession | null => {
  const stored = localStorage.getItem(STORAGE_KEY_SESSION);
  if (!stored) return null;
  try {
    return JSON.parse(stored);
  } catch {
    localStorage.removeItem(STORAGE_KEY_SESSION);
    return null;
  }
};

export const saveSession = (session: UserSession) => {
  localStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
};

export const clearSession = () => {
  localStorage.removeItem(STORAGE_KEY_SESSION);
};

// --- Auth & Users ---

export const updateUserActivity = async (email: string): Promise<void> => {
  if (!isSupabaseConfigured() || !email) return;
  try {
    await supabase.from('app_users')
      .update({ last_active: new Date().toISOString() })
      .ilike('email', email.trim().toLowerCase());
  } catch (e) {
    console.error("Error updating activity:", e);
  }
};

const BOOTSTRAP_SUPERUSER_EMAIL = 'isaacgomez78@gmail.com';
const ROLE_BRANCH_SEPARATOR = '::';

const isValidUserRole = (val?: string | null): val is UserRole =>
  Boolean(val && (Object.values(UserRole) as string[]).includes(val));

export const isValidProductionBranch = (val?: string | null): val is ProductionBranch =>
  Boolean(val && (Object.values(ProductionBranch) as string[]).includes(val));

const formatRoleWithBranch = (
  role: UserRole,
  branch: ProductionBranch = ProductionBranch.CENTRAL
): string => `${role}${ROLE_BRANCH_SEPARATOR}${branch}`;

const parseUserRoleAndBranch = (
  rawRole?: string | null,
  rawBranch?: string | null,
  email?: string
): { role: UserRole; productionBranch: ProductionBranch; needsBootstrapUpgrade: boolean } => {
  const cleanEmail = (email || '').trim().toLowerCase();
  const [rolePart, branchPart] = (rawRole || '').split(ROLE_BRANCH_SEPARATOR);

  const resolvedBranch: ProductionBranch = isValidProductionBranch(rawBranch)
    ? rawBranch
    : isValidProductionBranch(branchPart)
      ? branchPart
      : ProductionBranch.CENTRAL;

  if (cleanEmail === BOOTSTRAP_SUPERUSER_EMAIL && rawRole === UserRole.ADMIN) {
    return {
      role: UserRole.SUPERUSER,
      productionBranch: resolvedBranch,
      needsBootstrapUpgrade: true,
    };
  }

  return {
    role: isValidUserRole(rolePart) ? rolePart : UserRole.PENDING,
    productionBranch: resolvedBranch,
    needsBootstrapUpgrade: false,
  };
};

export const getUserAccessProfile = async (
  email: string
): Promise<{ role: UserRole; productionBranch: ProductionBranch } | null> => {
  if (!isSupabaseConfigured()) {
    console.warn("Supabase not configured.");
    return null;
  }

  try {
    const cleanEmail = email.trim().toLowerCase();
    const { data, error } = await supabase
      .from('app_users')
      .select('*')
      .ilike('email', cleanEmail)
      .single();

    if (error || !data) return null;

    const parsed = parseUserRoleAndBranch(data.role, data.production_branch, cleanEmail);

    if (parsed.needsBootstrapUpgrade) {
      try {
        await supabase
          .from('app_users')
          .update({ role: formatRoleWithBranch(UserRole.SUPERUSER, parsed.productionBranch) })
          .ilike('email', cleanEmail);
      } catch {
        // Non-blocking upgrade
      }
    }

    await updateUserActivity(cleanEmail);
    return { role: parsed.role, productionBranch: parsed.productionBranch };
  } catch (e) {
    return null;
  }
};

export const verifyUserRole = async (email: string): Promise<UserRole | null> => {
  const profile = await getUserAccessProfile(email);
  return profile ? profile.role : null;
};

export const getAppUsers = async (): Promise<AppUser[]> => {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabase
    .from('app_users')
    .select('*')
    .order('last_active', { ascending: false, nullsFirst: false });
    
  if (error) return [];
  return (data || []).map((d: any) => {
    const parsed = parseUserRoleAndBranch(d.role, d.production_branch, d.email);
    return {
      email: d.email,
      name: d.name,
      role: parsed.role,
      productionBranch: parsed.productionBranch,
      lastActive: d.last_active
    };
  });
};

export const saveAppUser = async (user: AppUser): Promise<void> => {
  if (!isSupabaseConfigured()) throw new Error("No hay conexión con la base de datos.");
  const branch = isValidProductionBranch(user.productionBranch)
    ? user.productionBranch
    : ProductionBranch.CENTRAL;
  
  const { error } = await supabase.from('app_users').upsert({
    email: user.email.trim().toLowerCase(),
    name: user.name,
    role: formatRoleWithBranch(user.role, branch)
  }, { 
    onConflict: 'email' 
  });

  if (error) throw new Error(error.message);
};

export const registerPendingUser = async (
  email: string,
  name: string,
  productionBranch: ProductionBranch = ProductionBranch.CENTRAL
): Promise<void> => {
  if (!isSupabaseConfigured()) throw new Error("No hay conexión con la base de datos.");
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = (name || cleanEmail.split('@')[0]).trim().toUpperCase();
  const branch = isValidProductionBranch(productionBranch)
    ? productionBranch
    : ProductionBranch.CENTRAL;

  const { error } = await supabase.from('app_users').upsert({
    email: cleanEmail,
    name: cleanName,
    role: formatRoleWithBranch(UserRole.PENDING, branch)
  }, {
    onConflict: 'email',
    ignoreDuplicates: true
  });

  if (error) throw new Error(error.message);
};

export const deleteAppUser = async (email: string): Promise<void> => {
  if (!isSupabaseConfigured()) throw new Error("No DB connection");
  const { error } = await supabase.from('app_users').delete().eq('email', email);
  if (error) throw error;
};

// --- Orders ---

const mapFromDb = (row: any): Order => ({
    id: row.id,
    pickupDate: row.pickup_date,
    pickupTime: row.pickup_time || '',
    customerName: row.customer_name,
    address: row.address || '',
    phone: row.phone || '',
    pickupBranch: row.pickup_branch,
    qtyTriples: row.qty_triples,
    qtySimples: row.qty_simples,
    notes: row.notes || '',
    deposit: Number(row.deposit),
    paymentStatus: row.payment_status || PaymentStatus.UNPAID,
    originBranch: row.origin_branch,
    location: row.location,
    packageCount: row.package_count || 0,
    status: row.status as OrderStatus,
    deliveredAt: row.delivered_at,
    createdBy: row.created_by
});

const mapToDb = (order: Order) => ({
    id: order.id,
    pickup_date: order.pickupDate,
    pickup_time: order.pickupTime,
    customer_name: order.customerName,
    address: order.address,
    phone: order.phone,
    pickup_branch: order.pickupBranch,
    qty_triples: order.qtyTriples,
    qty_simples: order.qtySimples,
    notes: order.notes,
    deposit: order.deposit,
    payment_status: order.paymentStatus,
    origin_branch: order.originBranch,
    location: order.location,
    package_count: order.packageCount,
    status: order.status,
    delivered_at: order.deliveredAt,
    created_by: order.createdBy
});

/**
 * Trae todos los pedidos de una fecha.
 * Implementa paginación automática para superar el límite de 1000 registros.
 */
export const getOrders = async (
  dateFilter?: string,
  options?: { include2025?: boolean }
): Promise<Order[]> => {
  if (!isSupabaseConfigured()) return [];
  const include2025 = options?.include2025 ?? false;

  if (!include2025 && dateFilter && is2025Date(dateFilter)) {
    return [];
  }
  
  let allOrders: any[] = [];
  let from = 0;
  const pageSize = 1000;
  let hasMore = true;

  while (hasMore) {
    let query = supabase.from('orders').select('*');
    
    if (dateFilter) {
      query = query.eq('pickup_date', dateFilter);
    } else if (!include2025) {
      query = query.not('pickup_date', 'like', '%/2025');
    }
    
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    
    if (error) throw error;
    
    if (data && data.length > 0) {
      allOrders = [...allOrders, ...data];
      from += pageSize;
      // Si trajo menos de lo que pedimos, es que ya no hay más
      if (data.length < pageSize) {
        hasMore = false;
      }
    } else {
      hasMore = false;
    }
  }
  
  const mapped = allOrders.map(mapFromDb);
  return include2025 ? mapped : mapped.filter(o => !is2025Date(o.pickupDate));
};

export const searchOrders = async (
  term: string,
  preferredDate?: string,
  localOrders: Order[] = [],
  options?: { include2025?: boolean }
): Promise<Order[]> => {
  if (!isSupabaseConfigured()) return [];
  const include2025 = options?.include2025 ?? false;
  const safeTerm = term.replace(/[,()*\\"]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanNoHash = safeTerm.replace(/^#+/, '').trim();
  if (!cleanNoHash) return [];

  const strippedZeroTerm = stripLeadingZeros(cleanNoHash);
  const normAlphaTerm = normalizeSearchText(cleanNoHash);

  // 1. Consulta prioritaria por ID de comanda (evita que teléfonos con 381... desplacen a la comanda)
  const idFilters = new Set<string>([
    `id.eq.${cleanNoHash}`,
    `id.ilike.%${cleanNoHash}%`,
  ]);
  if (strippedZeroTerm && strippedZeroTerm !== cleanNoHash) {
    idFilters.add(`id.eq.${strippedZeroTerm}`);
    idFilters.add(`id.ilike.%${strippedZeroTerm}%`);
  }

  // 2. Consulta general por cliente, dirección y teléfono
  const textTerms = Array.from(new Set([cleanNoHash, normAlphaTerm].filter(Boolean)));
  const textFilters: string[] = [];
  for (const t of textTerms) {
    textFilters.push(
      `customer_name.ilike.%${t}%`,
      `address.ilike.%${t}%`,
      `phone.ilike.%${t}%`
    );
  }

  let idQuery = supabase
    .from('orders')
    .select('*')
    .or(Array.from(idFilters).join(','));

  let textQuery = supabase
    .from('orders')
    .select('*')
    .or(textFilters.join(','));

  if (!include2025) {
    idQuery = idQuery.not('pickup_date', 'like', '%/2025');
    textQuery = textQuery.not('pickup_date', 'like', '%/2025');
  }

  const [idRes, textRes] = await Promise.all([
    idQuery
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(50),
    textQuery
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(100),
  ]);

  if (idRes.error) throw idRes.error;
  if (textRes.error) throw textRes.error;

  const mergedMap = new Map<string, Order>();

  // Incluir coincidencias en memoria (soporta tildes en BD: GÓMEZ <-> GOMEZ)
  for (const localOrder of localOrders) {
    if (!include2025 && is2025Date(localOrder.pickupDate)) continue;
    if (matchesOrderSearch(localOrder, cleanNoHash, { includePhone: true })) {
      mergedMap.set(localOrder.id, localOrder);
    }
  }

  for (const row of idRes.data || []) {
    const mapped = mapFromDb(row);
    if (!include2025 && is2025Date(mapped.pickupDate)) continue;
    mergedMap.set(mapped.id, mapped);
  }

  for (const row of textRes.data || []) {
    const mapped = mapFromDb(row);
    if (!include2025 && is2025Date(mapped.pickupDate)) continue;
    if (!mergedMap.has(mapped.id)) {
      mergedMap.set(mapped.id, mapped);
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => {
    const aExact = isExactOrderIdMatch(a.id, cleanNoHash) ? 1 : 0;
    const bExact = isExactOrderIdMatch(b.id, cleanNoHash) ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    if (preferredDate) {
      const aPref = a.pickupDate === preferredDate ? 1 : 0;
      const bPref = b.pickupDate === preferredDate ? 1 : 0;
      if (aPref !== bPref) return bPref - aPref;
    }

    const aIdMatch = matchesOrderId(a.id, cleanNoHash) ? 1 : 0;
    const bIdMatch = matchesOrderId(b.id, cleanNoHash) ? 1 : 0;
    if (aIdMatch !== bIdMatch) return bIdMatch - aIdMatch;

    return 0;
  });
};

export const saveOrder = async (
  order: Order,
  isUpdate: boolean = false,
  oldId?: string,
  options?: { include2025?: boolean }
): Promise<void> => {
  if (!isSupabaseConfigured()) throw new Error("Base de datos no conectada");
  const include2025 = options?.include2025 ?? false;
  if (!include2025 && is2025Date(order.pickupDate)) {
    throw new Error("Los datos del 2025 están apagados. Actívelos con contraseña para operar en fechas 2025.");
  }
  const normalizedOrder: Order = {
    ...order,
    id: order.id.trim(),
    customerName: order.customerName.trim(),
  };
  const dbData = mapToDb(normalizedOrder);

  try {
    if (isUpdate && oldId) {
      const cleanOldId = oldId.trim();
      if (cleanOldId !== normalizedOrder.id) {
        const { data: collision, error: checkError } = await supabase
          .from('orders')
          .select('id, pickup_date')
          .eq('id', normalizedOrder.id)
          .maybeSingle();
        if (checkError) throw checkError;
        if (collision) {
          const dateHint = collision.pickup_date ? ` (fecha ${collision.pickup_date})` : '';
          throw new Error(`El ID #${normalizedOrder.id} ya existe${dateHint}.`);
        }
      }

      // Actualizar solo campos administrativos para no borrar ubicación/estado cargados en fábrica
      const { location: _loc, package_count: _pkg, status: _st, delivered_at: _del, ...editableFields } = dbData;
      const { error } = await supabase.from('orders').update(editableFields).eq('id', cleanOldId);
      if (error) throw error;
      return;
    }

    if (!isUpdate) {
      const { data: existing, error: existingError } = await supabase
        .from('orders')
        .select('id, pickup_date')
        .eq('id', normalizedOrder.id)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existing) {
        const dateHint = existing.pickup_date ? ` (cargada en fecha ${existing.pickup_date})` : '';
        throw new Error(`La comanda #${normalizedOrder.id} YA EXISTE${dateHint}.`);
      }
    }

    const result = await supabase.from('orders').upsert(dbData);
    if (result.error) throw result.error;
  } catch (error: any) {
    console.error('Save Error:', error);
    throw error;
  }
};

export const updateOrderLocation = async (id: string, location: string, packageCount: number, allowOverwrite: boolean = true): Promise<void> => {
  if (!isSupabaseConfigured()) return;
  if (!allowOverwrite) {
     const { data: current } = await supabase.from('orders').select('location').eq('id', id).single();
     if (current?.location) throw new Error(`⛔ EL PEDIDO YA FUE UBICADO EN: ${current.location}`);
  }

  const { error } = await supabase.from('orders').update({ 
    location: location, 
    package_count: packageCount,
    status: OrderStatus.READY_FOR_PICKUP 
  }).eq('id', id);

  if (error) throw error;
};

export const markOrderInSearch = async (id: string): Promise<void> => {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('orders').update({
    status: OrderStatus.IN_SEARCH
  }).eq('id', id);
  if (error) throw error;
};

export const markOrderDelivered = async (id: string): Promise<void> => {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabase.from('orders').update({ 
    status: OrderStatus.DELIVERED,
    delivered_at: new Date().toISOString()
  }).eq('id', id);
  if (error) throw error;
};

export const deleteOrder = async (id: string): Promise<void> => {
    if (!isSupabaseConfigured()) return;
    const { error } = await supabase.from('orders').delete().eq('id', id.trim());
    if (error) throw error;
};

export const deleteAllOrders = async (): Promise<void> => {
    if (!isSupabaseConfigured()) return;
    await supabase.from('orders').delete().neq('id', '0');
};
