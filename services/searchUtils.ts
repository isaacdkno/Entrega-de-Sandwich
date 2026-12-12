import { Order } from '../types';

/**
 * Normaliza texto para búsqueda: minúsculas, sin tildes/diacríticos y espacios simples.
 */
export const normalizeSearchText = (value: string | null | undefined): string => {
  if (!value) return '';
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Quita prefijos '#' y ceros a la izquierda de segmentos numéricos:
 * "#0542" -> "542", "007" -> "7", "0" -> "0", "A-05" -> "a-5", "105" -> "105"
 */
export const stripLeadingZeros = (value: string | null | undefined): string => {
  const clean = normalizeSearchText(value).replace(/^#+/, '').trim();
  if (!clean) return '';
  return clean.replace(/(^|\D)0+(?=\d)/g, '$1');
};

/**
 * Determina si el término buscado coincide exactamente con el ID de comanda
 * (ignorando '#', mayúsculas/minúsculas y ceros a la izquierda: "0542" === "542").
 */
export const isExactOrderIdMatch = (orderId: string, rawQuery: string): boolean => {
  const cleanQuery = normalizeSearchText(rawQuery).replace(/^#+/, '').trim();
  const cleanId = normalizeSearchText(orderId).replace(/^#+/, '').trim();
  if (!cleanQuery || !cleanId) return false;
  return cleanId === cleanQuery || stripLeadingZeros(cleanId) === stripLeadingZeros(cleanQuery);
};

/**
 * Determina si un ID de comanda coincide parcial o exactamente con el término buscado,
 * contemplando ceros a la izquierda ("0542" <-> "542").
 */
export const matchesOrderId = (orderId: string, rawQuery: string): boolean => {
  const cleanQuery = normalizeSearchText(rawQuery).replace(/^#+/, '').trim();
  const cleanId = normalizeSearchText(orderId).replace(/^#+/, '').trim();
  if (!cleanQuery || !cleanId) return false;

  if (cleanId.includes(cleanQuery)) return true;
  if (stripLeadingZeros(cleanId) === stripLeadingZeros(cleanQuery)) return true;

  return false;
};

/**
 * Búsqueda integral de pedidos insensible a tildes, mayúsculas, '#' y ceros a la izquierda.
 * Soporta múltiples palabras (ej: "juan gomez" encuentra "JUAN CARLOS GÓMEZ").
 */
export const matchesOrderSearch = (
  order: Order,
  rawQuery: string,
  options: { includePhone?: boolean } = { includePhone: true }
): boolean => {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return false;

  if (matchesOrderId(order.id, rawQuery)) {
    return true;
  }

  const queryWithoutHash = normQuery.replace(/^#+/, '').trim();
  if (!queryWithoutHash) return false;

  const tokens = queryWithoutHash.split(' ').filter(Boolean);
  if (tokens.length === 0) return false;

  const searchableParts = [
    normalizeSearchText(order.id),
    stripLeadingZeros(order.id),
    normalizeSearchText(order.customerName),
    normalizeSearchText(order.address),
  ];

  if (options.includePhone !== false && order.phone) {
    const cleanPhone = normalizeSearchText(order.phone);
    searchableParts.push(cleanPhone, cleanPhone.replace(/\D/g, ''));
  }

  const haystack = searchableParts.join(' ');
  return tokens.every((token) => haystack.includes(token));
};
