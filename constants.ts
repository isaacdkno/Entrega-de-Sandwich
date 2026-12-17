
import { PickupBranch, ProductionBranch, PaymentStatus } from './types';

export const ACTIVE_PICKUP_DATES = ['24/12/2026', '31/12/2026'];
export const ARCHIVED_2025_PICKUP_DATES = ['31/12/2025', '24/12/2025'];
export const PICKUP_DATES = [...ACTIVE_PICKUP_DATES, ...ARCHIVED_2025_PICKUP_DATES];

export const ARCHIVE_2025_PASSWORD = '0808';

export const is2025Date = (dateStr?: string | null): boolean =>
  Boolean(dateStr && dateStr.trim().endsWith('/2025'));

export const getAvailablePickupDates = (include2025: boolean = false): string[] =>
  include2025 ? PICKUP_DATES : ACTIVE_PICKUP_DATES;

export const STORAGE_KEY_SELECTED_DATE = 'sandwich_selected_date_v1';

const getTodayKey = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export const getSmartDefaultPickupDate = (
  now: Date = new Date(),
  include2025: boolean = false
): string => {
  const candidateDates = getAvailablePickupDates(include2025);
  const parsed = candidateDates.map((dateStr) => {
    const [d, m, y] = dateStr.split('/').map(Number);
    // Margen hasta las 06:00 AM del día siguiente para entregas nocturnas
    const graceCutoff = new Date(y, m - 1, d + 1, 6, 0, 0).getTime();
    const timestamp = new Date(y, m - 1, d).getTime();
    return { dateStr, timestamp, graceCutoff };
  });

  const upcoming = parsed
    .filter((item) => item.graceCutoff >= now.getTime())
    .sort((a, b) => a.timestamp - b.timestamp);

  if (upcoming.length > 0) {
    return upcoming[0].dateStr;
  }

  const mostRecent = [...parsed].sort((a, b) => b.timestamp - a.timestamp);
  return mostRecent[0]?.dateStr || ACTIVE_PICKUP_DATES[0];
};

export const getInitialPickupDate = (include2025: boolean = false): string => {
  const availableDates = getAvailablePickupDates(include2025);
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SELECTED_DATE);
    if (raw) {
      const parsed = JSON.parse(raw) as { date?: string; savedDay?: string };
      if (
        parsed.date &&
        availableDates.includes(parsed.date) &&
        parsed.savedDay === getTodayKey()
      ) {
        return parsed.date;
      }
    }
  } catch {
    // Fallback a fecha inteligente
  }
  return getSmartDefaultPickupDate(new Date(), include2025);
};

export const saveSelectedPickupDate = (date: string): void => {
  if (is2025Date(date)) return;
  try {
    localStorage.setItem(
      STORAGE_KEY_SELECTED_DATE,
      JSON.stringify({ date, savedDay: getTodayKey() })
    );
  } catch {
    // Ignorar errores de almacenamiento del navegador
  }
};

export const PICKUP_BRANCHES = [
  { value: PickupBranch.CENTRAL, label: 'Central' },
  { value: PickupBranch.BUENOS_AIRES, label: 'Buenos Aires' },
  { value: PickupBranch.ACONQUIJA, label: 'Aconquija' },
  { value: PickupBranch.OPEN_PLAZA, label: 'Open Plaza' },
  { value: PickupBranch.REPARTO, label: 'Reparto' },
];

export const PRODUCTION_BRANCHES = [
  { value: ProductionBranch.CENTRAL, label: 'Fabrica Central' },
  { value: ProductionBranch.ACONQUIJA, label: 'Fabrica Aconquija' },
  { value: ProductionBranch.SIN_GLUTEN, label: 'Fabrica Sin Gluten' },
];

export const PAYMENT_STATUS_OPTIONS = [
  { value: PaymentStatus.UNPAID, label: '🔴 Falta Abonar' },
  { value: PaymentStatus.PARTIAL, label: '🟡 Con Seña' },
  { value: PaymentStatus.PAID, label: '🟢 Pagado Total' },
];

export const STORAGE_KEY_ORDERS = 'sandwich_orders_v1';
export const STORAGE_KEY_SESSION = 'sandwich_session_v1';
